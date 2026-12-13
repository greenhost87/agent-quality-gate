import { rejects } from 'node:assert/strict';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { chmod, mkdir, symlink, unlink } from 'node:fs/promises';
import {
  installBundledPackage,
  installPackageArchive,
} from '#system/scripts/install-local/install-package.js';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';
import { readTextFile, writeJsonFile, writeTextFile } from '#system/process/files/files.js';
import packageJson from '#package' with { type: 'json' };
import { releasePlatform } from '#system/distribution/platform.js';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.integration.js';
const { makeTempDirectory } = useTrackedTempDirectories();

async function makePreviousInstall(root: string) {
  await writeJsonFile(join(root, 'standalone.json'), {
    version: packageJson.version,
    presets: ['baseline'],
    platform: releasePlatform(),
  });
  await writeJsonFile(join(root, 'package.json'), {
    name: 'agent-quality-gate',
    version: packageJson.version,
  });
  await writeTextFile(join(root, 'aqg'), 'executable');
  await chmod(join(root, 'aqg'), 0o755);
  for (const entry of [
    'dist/extensions/pi.js',
    'dist/extensions/verify.js',
    'dist/extensions/shared-verify.js',
    'dist/cursor/mcp-server.js',
    'dist/cursor/stop-hook.js',
    'dist/claude/mcp-server.js',
    'dist/claude/stop-hook.js',
    'dist/codex/mcp-server.js',
    'dist/codex/stop-hook.js',
    'dist/install-cli.js',
    'dist/configs/global-config.yaml',
    'dist/presets/baseline/manifest.json',
    'node_modules/oxlint-plugin-eslint/package.json',
  ]) {
    await writeTextFile(join(root, entry), '{}');
  }
}

test('install accepts an empty directory and a current installation but protects other files and links', async () => {
  const root = await makeTempDirectory('aqg-replace-');
  const source = join(root, 'source');
  const prefix = join(root, 'prefix');
  const link = join(root, 'link');
  await makePreviousInstall(source);
  await mkdir(prefix);
  await installBundledPackage(prefix, source);
  await symlink(prefix, link);
  await rejects(installBundledPackage(link, source), /symlink/);
  await writeTextFile(join(source, 'README.md'), 'updated');
  await installBundledPackage(prefix, source);
  expect(await readTextFile(join(prefix, 'README.md'))).toBe('updated');
  await writeTextFile(join(prefix, 'notes.txt'), 'keep');
  await rejects(installBundledPackage(prefix, source), /notes\.txt/);
  expect(await readTextFile(join(prefix, 'notes.txt'))).toBe('keep');
});

test('install refuses both v2 layouts before replacing files', async () => {
  const root = await makeTempDirectory('aqg-incompatible-');
  const source = join(root, 'source');
  await makePreviousInstall(source);
  for (const layout of ['js', 'standalone']) {
    const prefix = join(root, layout);
    if (layout === 'standalone') await makePreviousInstall(prefix);
    else await writeTextFile(join(prefix, 'bun.lock'), '{}');
    await writeJsonFile(join(prefix, 'package.json'), {
      name: 'agent-quality-gate',
      version: '2.0.0',
    });
    await rejects(installBundledPackage(prefix, source), /Incompatible AQG version 2\.0\.0/);
    expect(await readTextFile(join(prefix, 'package.json'))).toContain('2.0.0');
  }
});

test('missing integration files cannot replace a working installation', async () => {
  const root = await makeTempDirectory('aqg-incomplete-');
  const prefix = join(root, 'existing');
  const source = join(root, 'source');
  await makePreviousInstall(prefix);
  await makePreviousInstall(source);
  const entry = 'dist/extensions/pi.js';
  await unlink(join(source, entry));
  await rejects(installBundledPackage(prefix, source), /pi\.js/);
  expect(await readTextFile(join(prefix, entry))).toBe('{}');
});

test('a wrong-platform archive cannot delete the existing installation', async () => {
  const root = await makeTempDirectory('aqg-wrong-platform-');
  const source = join(root, 'package');
  const prefix = join(root, 'existing');
  await mkdir(source);
  await writeJsonFile(join(source, 'standalone.json'), {
    version: packageJson.version,
    presets: ['baseline'],
    platform: releasePlatform() === 'linux-x64' ? 'darwin-arm64' : 'linux-x64',
  });
  await writeJsonFile(join(source, 'package.json'), {
    name: 'agent-quality-gate',
    version: packageJson.version,
  });
  await makePreviousInstall(prefix);
  await writeTextFile(join(prefix, 'dist/keep.txt'), 'previous install');
  const archive = join(root, 'wrong.tar.gz');
  const packed = await runCapturedProcess({
    command: 'tar',
    args: ['-czf', archive, '-C', root, 'package'],
  });
  expect(packed.exitCode).toBe(0);
  await rejects(installPackageArchive(prefix, archive), /incompatible AQG distribution/);
  expect(await readTextFile(join(prefix, 'dist/keep.txt'))).toBe('previous install');
});
