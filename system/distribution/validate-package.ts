import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import * as v from 'valibot';
import { readJsonFile } from '../process/files/files.js';
import { assertReleaseMajor, releasePlatform, RELEASE_PLATFORMS } from './platform.js';

const DistributionSchema = v.object({
  version: v.string(),
  platform: v.picklist(RELEASE_PLATFORMS),
  presets: v.pipe(v.array(v.string()), v.includes('baseline')),
});
const PackageSchema = v.object({ name: v.literal('agent-quality-gate'), version: v.string() });

async function assertPackageVersion(root: string): Promise<string> {
  const { version } = await readJsonFile(join(root, 'package.json'), PackageSchema);
  assertReleaseMajor(version);
  return version;
}

const integrationFiles = [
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
];

/** Validate before replacing an installed tree; a package for another target is unusable. */
export async function validateStandalonePackage(root: string): Promise<void> {
  await validateStandaloneResources(root);
  await access(join(root, 'aqg'), constants.X_OK);
  for (const entry of integrationFiles) await access(join(root, entry), constants.R_OK);
}

export async function validateStandaloneResources(root: string): Promise<void> {
  const version = await assertPackageVersion(root);
  const distribution = await readJsonFile(join(root, 'standalone.json'), DistributionSchema);
  if (distribution.platform !== releasePlatform() || distribution.version !== version) {
    throw new Error(
      `incompatible AQG distribution: ${distribution.platform} ${distribution.version}`,
    );
  }
  for (const path of [
    'node_modules/oxlint-plugin-eslint/package.json',
    'dist/configs/global-config.yaml',
    'dist/presets/baseline/manifest.json',
  ]) {
    await access(join(root, path), constants.R_OK);
  }
}
