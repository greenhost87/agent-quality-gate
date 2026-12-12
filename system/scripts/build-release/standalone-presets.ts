import { existsSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { isPresetName } from '#system/config/project-policy/project-policy.js';
import { parsePresetManifest } from '#system/presets/parse-preset-manifest.js';
import { SHIPPED_PRESET_NAMES } from '#system/presets/preset-catalog.js';
import type { PresetManifest } from '#system/presets/preset-contract.types.js';
import { packagePresetRoot } from '../package-preset-root/package-preset-root.js';

function validateDependencies(manifests: ReadonlyMap<string, PresetManifest>): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(name: string): void {
    if (visited.has(name)) return;
    if (visiting.has(name)) throw new Error(`cyclic preset dependency on "${name}"`);
    const manifest = manifests.get(name);
    if (!manifest) throw new Error(`missing preset "${name}", include it with --embed-preset`);
    visiting.add(name);
    for (const required of manifest.requires) visit(required);
    visiting.delete(name);
    visited.add(name);
  }
  for (const name of manifests.keys()) visit(name);
}

async function packageExtraPreset(sourceRoot: string, destinationRoot: string): Promise<void> {
  await packagePresetRoot({ sourceRoot, destinationRoot });
  // An installed preset can already contain compiled entry points.
  for (const entry of ['check.js', 'gate-config.js']) {
    const source = join(sourceRoot, entry);
    const destination = join(destinationRoot, entry);
    if (existsSync(source) && !existsSync(destination)) await cp(source, destination);
  }
}

/** Read the final plugin paths and payload hashes from the same tree as the runtime archive. */
export async function collectStandalonePresets(
  packageRoot: string,
  extras: readonly string[],
): Promise<Map<string, PresetManifest>> {
  const presetsRoot = join(packageRoot, 'dist', 'presets');
  const manifests = new Map<string, PresetManifest>();
  const add = async (name: string) => {
    const path = join(presetsRoot, name, 'manifest.json');
    const manifest = await parsePresetManifest(path);
    if (manifest.name !== name) throw new Error(`preset manifest ${path} name mismatch`);
    manifests.set(name, manifest);
  };
  for (const name of SHIPPED_PRESET_NAMES) await add(name);
  for (const input of extras) {
    const sourceRoot = isPresetName(input)
      ? resolve(import.meta.dir, '../../../presets', input)
      : resolve(input);
    const { name } = await parsePresetManifest(join(sourceRoot, 'manifest.json'));
    if (!isPresetName(name)) throw new Error(`invalid preset name "${name}"`);
    const destination = join(presetsRoot, name);
    if (manifests.has(name) || existsSync(destination)) {
      throw new Error(`duplicate embedded preset "${name}"`);
    }
    await packageExtraPreset(sourceRoot, destination);
    await add(name);
  }
  validateDependencies(manifests);
  return manifests;
}

// Compile only shipped modules. Extra presets can resolve files relative to their installed path.
export function standalonePresetImports(packageRoot: string): string {
  const entries = SHIPPED_PRESET_NAMES.map((name) => {
    const loaders: string[] = [];
    for (const kind of ['check', 'gate-config']) {
      const path = join(packageRoot, 'dist', 'presets', name, kind + '.js');
      if (existsSync(path)) {
        loaders.push(JSON.stringify(kind) + ': () => import(' + JSON.stringify(path) + ')');
      }
    }
    return '[' + JSON.stringify(name) + ', {' + loaders.join(',') + '}]';
  });
  return 'export const embeddedPresetModules = new Map([' + entries.join(',') + ']);';
}
