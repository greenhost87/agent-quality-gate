import { beforeAll, expect, test } from 'bun:test';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';

import { SHIPPED_PRESET_NAMES } from '#system/presets/preset-catalog.ts';
import { contentHash } from '#system/presets/parse-preset-manifest.ts';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { collectStandalonePresets } from '#system/scripts/build-release/standalone-presets.ts';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.ts';
import { useIsolatedAgentQualityGateHome } from '../support/isolated-home.ts';
import { writePresetManifest } from '../support/preset-fixtures.ts';
import { useTrackedTempDirectories } from '../support/tracked-temp-directories.ts';

const { makeTempDirectory } = useTrackedTempDirectories();

useIsolatedAgentQualityGateHome();
let packageRoot: string;
beforeAll(async () => {
  packageRoot = join(agentQualityGateHome(), 'package');
  for (const name of SHIPPED_PRESET_NAMES) {
    await writePresetManifest(join(packageRoot, 'dist', 'presets', name), name);
  }
});

async function extra(name: string, requires: string[] = []): Promise<string> {
  const root = await makeTempDirectory('aqg-extra-');
  await writeTextFile(
    join(root, 'manifest.json'),
    JSON.stringify({ name, requires, files: [], dependencies: [] }),
  );
  return root;
}

test('standalone embeds packaged plugin names, payload hashes and compiled preset entry points', async () => {
  const source = await makeTempDirectory('aqg-extra-');
  await writeTextFile(join(source, 'sample.txt'), 'example');
  await cp(
    join(import.meta.dir, '.quality-fixtures/install-preset/plugin.js'),
    join(source, 'plugin.js'),
  );
  await writeTextFile(join(source, 'check.js'), 'export const check = () => [];');
  await writeTextFile(
    join(source, 'manifest.json'),
    JSON.stringify({
      name: 'custom',
      requires: ['other'],
      files: [{ source: 'sample.txt', destination: 'example.txt' }],
      dependencies: [],
      oxlint: { plugins: [{ name: 'custom', specifier: 'plugin.js' }], rules: {} },
    }),
  );
  const catalog = await collectStandalonePresets(packageRoot, [
    source,
    await extra('other', ['baseline']),
  ]);
  const packaged = join(packageRoot, 'dist', 'presets', 'custom');
  expect(catalog.get('custom')).toMatchObject({
    files: [{ contentHash: contentHash(new TextEncoder().encode('example')) }],
    oxlint: { plugins: [{ name: 'custom', specifier: 'plugin.js' }] },
  });
  expect(await readTextFile(join(packaged, 'plugin.js'))).toContain("name: 'demo'");
  expect(await readTextFile(join(packaged, 'check.js'))).toContain('export const check');
  expect(await readTextFile(join(packaged, 'sample.txt'))).toBe('example');
});

test('standalone rejects ambiguous or invalid preset names before writing the preset', async () => {
  await expect(collectStandalonePresets(packageRoot, [await extra('baseline')])).rejects.toThrow(
    'duplicate embedded preset',
  );
  await expect(collectStandalonePresets(packageRoot, [await extra('../escape')])).rejects.toThrow(
    'invalid preset name',
  );
  const same = await extra('same');
  await expect(collectStandalonePresets(packageRoot, [same, same])).rejects.toThrow(
    'duplicate embedded preset',
  );
});

test('standalone requires a complete, acyclic set of embedded presets', async () => {
  await expect(
    collectStandalonePresets(packageRoot, [await extra('orphan', ['second'])]),
  ).rejects.toThrow('missing preset "second"');
  await expect(
    collectStandalonePresets(packageRoot, [
      await extra('first', ['second']),
      await extra('second', ['first']),
    ]),
  ).rejects.toThrow('cyclic preset dependency');
});
