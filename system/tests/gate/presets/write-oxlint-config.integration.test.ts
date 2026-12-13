import { readOxlintConfigFile } from '#system/config/verify-config-files/verify-config-files.ts';
import { existsSync } from 'node:fs';
import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { expect, test } from 'bun:test';

import { packagedAssetsDirectory } from '#system/config/packaged-assets/packaged-assets.ts';
import { writeOxlintConfigForProject } from '#system/presets/write-oxlint-config.ts';
import { readTextFile } from '#system/process/files/files.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.integration.ts';

useIsolatedAgentQualityGateHome();
const { makeTempDirectory } = useTrackedTempDirectories();

test('does not load JS plugins when all their configured rules are off', async () => {
  const projectRoot = await makeTempDirectory('oxlint-plugin-rules-');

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

  const config = readOxlintConfigFile(configPath);
  const pluginNames = config.jsPlugins?.map((plugin) => plugin.name);
  expect(pluginNames).not.toContain('disabled');
  expect(pluginNames).toContain('enabled');
  expect(pluginNames).toContain('overridden');
});

test('refreshes changed preset rules and keeps auto-fix overrides out of verify', async () => {
  const projectRoot = await makeTempDirectory('oxlint-config-');
  const write = async (severity: 'off' | 'error', fixPath?: string) =>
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
