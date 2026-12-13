import { rejects } from 'node:assert/strict';
import { Archive, CryptoHasher } from 'bun';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { RELEASE_PLATFORMS, releasePlatform } from '#system/distribution/platform.js';
import {
  INVENTORY_SHA256,
  INVENTORY_VERSION,
  installedInventoryPath,
} from '#system/native-tools/ui-inventory.js';
import {
  analyzerDirectory,
  analyzerExecutable,
  analyzerPackages,
  analyzerVersion,
} from '#system/native-tools/analyzers.js';
import { pathExists, readTextFile, writeTextFile } from '#system/process/files/files.js';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';
import { analyzerIntegrity } from '#system/scripts/build-release/analyzer-integrity.js';
import {
  installAnalyzer,
  installInventory,
} from '#system/scripts/install-local/install-analyzers.js';
import { useTrackedTempDirectories } from '../support/tracked-temp-directories.integration.js';

const { makeTempDirectory } = useTrackedTempDirectories();

function recordDownloads(body: string | Uint8Array<ArrayBuffer>) {
  const calls: string[] = [];
  return {
    calls,
    download: async (url: string) => {
      calls.push(url);
      return Promise.resolve(new Response(body));
    },
  };
}

test('install selects the pinned inventory asset and repairs a modified cache before execution', async () => {
  for (const target of RELEASE_PLATFORMS) {
    expect(INVENTORY_SHA256[target]).toMatch(/^[a-f0-9]{64}$/u);
  }
  const home = await makeTempDirectory('aqg inventory ');
  const executable = installedInventoryPath(home);
  const script = (
    await readTextFile(join(import.meta.dir, '.quality-fixtures/analyzers/inventory.sh'))
  ).replace('VERSION', INVENTORY_VERSION);
  const checksum = new CryptoHasher('sha256').update(script).digest('hex');
  const { calls, download } = recordDownloads(script);
  await installInventory(home, download, checksum);
  await installInventory(home, download, checksum);
  expect(calls).toEqual([
    `https://github.com/greenhost87/agent-ui-inventory/releases/download/v${INVENTORY_VERSION}/agent-ui-inventory-${INVENTORY_VERSION}-${releasePlatform()}`,
  ]);
  const marker = join(home, 'executed');
  await writeTextFile(
    executable,
    (await readTextFile(join(import.meta.dir, '.quality-fixtures/analyzers/tampered.sh'))).replace(
      'MARKER',
      marker,
    ),
  );
  await installInventory(home, download, checksum);
  expect(calls).toHaveLength(2);
  expect(await pathExists(marker)).toBe(false);
  expect(await readTextFile(executable)).toBe(script);
});

test('inventory rejects a bad digest or version and preserves the previous file', async () => {
  const home = await makeTempDirectory('aqg inventory ');
  const executable = installedInventoryPath(home);
  await writeTextFile(executable, 'previous');
  const marker = join(home, 'executed');
  const script = (
    await readTextFile(join(import.meta.dir, '.quality-fixtures/analyzers/wrong-version.sh'))
  ).replace('MARKER', marker);
  const download = async () => Promise.resolve(new Response(script));
  await rejects(installInventory(home, download), /SHA-256 checksum mismatch/);
  expect(await pathExists(marker)).toBe(false);
  const checksum = new CryptoHasher('sha256').update(script).digest('hex');
  await rejects(installInventory(home, download, checksum), /Expected agent-ui-inventory/);
  expect(await readTextFile(executable)).toBe('previous');
});

test('the lock pins all four analyzer archives on each release platform', async () => {
  const lock = await readTextFile(join(import.meta.dir, '../../../bun.lock'));
  for (const target of RELEASE_PLATFORMS) {
    const native = target.startsWith('linux-') ? target + '-gnu' : target;
    expect(Object.keys(analyzerIntegrity(lock, target))).toEqual([
      '@fallow-cli/' + native,
      'oxlint',
      '@oxlint/binding-' + native,
      '@tsrs/' + native,
    ]);
  }
  expect(() => analyzerIntegrity('{"packages":{}}', 'linux-x64')).toThrow('bun.lock');
});

test('install reuses the native tsrs, repairs damaged files and rejects an untrusted replacement', async () => {
  const home = await makeTempDirectory('aqg tools ');
  const [pkg] = analyzerPackages('tsrs');
  const version = analyzerVersion('tsrs');
  const bytes = await new Archive(
    {
      'package/tsrs': (
        await readTextFile(join(import.meta.dir, '.quality-fixtures/analyzers/tsrs.sh'))
      ).replace('VERSION', version),
      'package/lib.d.ts': 'types',
    },
    { compress: 'gzip' },
  ).bytes();
  const integrity = {
    [pkg]: 'sha512-' + new CryptoHasher('sha512').update(bytes).digest('base64'),
  };
  const { calls, download } = recordDownloads(new Uint8Array(bytes));
  await installAnalyzer('tsrs', integrity, home, download);
  await installAnalyzer('tsrs', integrity, home, download);
  expect(calls).toEqual([
    'https://registry.npmjs.org/' +
      pkg +
      '/-/' +
      pkg.slice(pkg.indexOf('/') + 1) +
      '-' +
      version +
      '.tgz',
  ]);
  const root = analyzerDirectory('tsrs', home);
  const command = analyzerExecutable('tsrs', root) + '-lint';
  const launch = await runCapturedProcess({ command, args: ['headless', 'path with spaces'] });
  expect(launch.stdout.trim()).toBe(version + ' --lint headless path with spaces');
  const lib = join(root, 'node_modules', pkg, 'lib.d.ts');
  await writeTextFile(lib, 'changed');
  await installAnalyzer('tsrs', integrity, home, download);
  expect(calls.length).toBe(2);
  expect(await readTextFile(lib)).toBe('types');
  await rejects(
    installAnalyzer('tsrs', { [pkg]: 'sha512-wrong' }, home, download),
    /checksum mismatch/,
  );
  expect(await readTextFile(lib)).toBe('types');
  expect((await runCapturedProcess({ command, args: ['headless'] })).exitCode).toBe(0);
});
