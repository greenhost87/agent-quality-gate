import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'bun:test';

import {
  agentQualityGateHome,
  homeInstalledPresetRoot,
} from '#system/config/agent-quality-gate-home.ts';
import { managedSyntaxHash } from '#system/presets/managed-code/managed-code.ts';
import { contentHash, parsePresetManifest } from '#system/presets/parse-preset-manifest.ts';
import { resolvePresetContract } from '#system/presets/preset-catalog.ts';
import { readBytesFileSync, readTextFile } from '#system/process/files/files.ts';
import { installPresetFromSource } from '#system/scripts/install-preset/install-preset.ts';
import { ensureGateInstallNodeModules } from '../support/gate-install.integration.ts';
import { useIsolatedAgentQualityGateHome } from '../support/isolated-home.ts';

useIsolatedAgentQualityGateHome();
const fixture = join(import.meta.dir, '.quality-fixtures/install-preset');
let destination: string;
let installModules: string;

beforeAll(async () => {
  installModules = await ensureGateInstallNodeModules();
  const source = join(agentQualityGateHome(), 'source');
  await cp(fixture, source, { recursive: true });
  destination = await installPresetFromSource(source);
});

it('bundles the TypeScript plugin and rewrites its entry in the installed manifest', async () => {
  const manifest = await parsePresetManifest(join(destination, 'manifest.json'));
  expect(manifest.oxlint.plugins).toEqual([{ name: 'demo-oxlint', specifier: 'plugin.js' }]);
  expect(await readTextFile(join(destination, 'plugin.js'))).toContain('demo-oxlint');
  expect(existsSync(join(destination, 'plugin.ts'))).toBe(false);
});

it('bundles the check module with its local dependency', async () => {
  expect(await readTextFile(join(destination, 'check.js'))).toContain('from-helper');
  expect(existsSync(join(destination, 'check.ts'))).toBe(false);
});

it('packages byte and syntax hashes of the managed TypeScript source', async () => {
  const manifest = await parsePresetManifest(join(destination, 'manifest.json'));
  const bytes = readBytesFileSync(join(fixture, 'helper.ts'));
  const syntaxHash = managedSyntaxHash('helper.ts', bytes);
  expect(syntaxHash).toBeDefined();
  expect(manifest.files).toMatchObject([{ contentHash: contentHash(bytes), syntaxHash }]);
});

it('installs a selectable preset linked to the shared dependencies', async () => {
  expect(destination).toBe(homeInstalledPresetRoot('demo-oxlint'));
  expect(lstatSync(join(destination, 'node_modules')).isSymbolicLink()).toBe(true);
  expect(realpathSync(join(destination, 'node_modules'))).toBe(realpathSync(installModules));
  const contract = await resolvePresetContract(['demo-oxlint']);
  expect(contract.names).toEqual(['baseline', 'demo-oxlint']);
  expect(contract.plugins.some((plugin) => plugin.name === 'demo-oxlint')).toBe(true);
  const replacement = await resolvePresetContract(['baseline', 'demo-oxlint'], 'demo-oxlint');
  expect(replacement.names).toEqual(['demo-oxlint']);
  expect(replacement.plugins.map((plugin) => plugin.name)).toEqual(['demo-oxlint']);
});
