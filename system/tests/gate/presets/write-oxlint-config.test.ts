import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, copyFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { expect, test } from 'bun:test';

import { packagedAssetsDirectory } from '#system/config/packaged-assets/packaged-assets.ts';
import { writeOxlintConfigForProject } from '#system/presets/write-oxlint-config.ts';
import { readTextFile } from '#system/process/files/files.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.ts';

useIsolatedAgentQualityGateHome();
const { tempDirectories } = useTrackedTempDirectories();

test('does not load JS plugins when all their configured rules are off', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'oxlint-plugin-rules-'));
  tempDirectories.push(projectRoot);

  const configPath = await writeOxlintConfigForProject(
    projectRoot,
    packagedAssetsDirectory(),
    [
      { name: 'disabled', absoluteSpecifier: '/unused/disabled.ts' },
      { name: 'enabled', absoluteSpecifier: '/unused/enabled.ts' },
      { name: 'overridden', absoluteSpecifier: '/unused/overridden.ts' },
    ],
    {
      'disabled/rule': 'off',
      'enabled/rule': 'error',
      'overridden/base-rule': 'off',
    },
    [],
    [
      {
        files: ['tests/**'],
        rules: { 'overridden/test-rule': 'warn' },
      },
    ],
  );

  const configText = await readTextFile(configPath);
  const config = JSON.parse(configText.replace(/^export default /u, '').replace(/;\s*$/u, ''));
  const pluginNames = config.jsPlugins.map((plugin: { name: string }) => plugin.name);

  expect(pluginNames).not.toContain('disabled');
  expect(pluginNames).toContain('enabled');
  expect(pluginNames).toContain('overridden');
});

test('refreshes changed preset rules and keeps auto-fix overrides out of verify', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'oxlint-config-'));
  tempDirectories.push(projectRoot);
  const write = (severity: 'off' | 'error', fixPath?: string) =>
    writeOxlintConfigForProject(
      projectRoot,
      packagedAssetsDirectory(),
      [{ name: 'custom', absoluteSpecifier: '/plugins/custom.ts' }],
      { 'custom/check': severity },
      [],
      [],
      fixPath,
    );
  const path = await write('off');
  const enabled = await write('error');
  expect(await readTextFile(path)).not.toContain('/plugins/custom.ts');
  const verified = await readTextFile(enabled);
  expect(verified).toContain('/plugins/custom.ts');
  const previous = join(projectRoot, '.aqg/cache/oxlint');
  await mkdir(previous, { recursive: true });
  const copy = join(previous, basename(enabled));
  const edited = join(previous, 'verify.config.ts');
  await copyFile(enabled, copy);
  await writeFile(edited, 'export default {};');
  const fixPath = join(projectRoot, 'fix.config.ts');
  await write('error', fixPath);
  expect(existsSync(copy)).toBe(false);
  expect(await readTextFile(edited)).toBe('export default {};');
  expect(await readTextFile(fixPath)).toContain('"typescript/consistent-type-imports":"off"');
  expect(await readTextFile(enabled)).toBe(verified);
});
