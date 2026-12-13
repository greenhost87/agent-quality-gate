import { DatabaseConfigError, databaseSelection } from './database/database-selection.js';
import * as v from 'valibot';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { embeddedPresets } from '../distribution/embedded-presets.js';
import { standalonePackageRoot } from '../distribution/standalone-runtime.js';

import { homeInstalledPresetRoot } from '../config/agent-quality-gate-home.js';
import { isPresetName } from '../config/project-policy/project-policy.js';
import type {
  ActivatedPreset,
  PresetManifest,
  PresetOxlintOverride,
  PresetProjectDependency,
  ResolvedManagedFile,
  ResolvedOxlintPlugin,
  ResolvedPresetContract,
} from './preset-contract.types.js';
import { parsePresetManifest } from './parse-preset-manifest.js';
import type { OxlintRuleSetting } from './write-oxlint-config.js';

// In source this module lives under system/presets; in the release
// bundle import.meta.url points to dist/extensions/public-verify.js.
const parentRoot = standalonePackageRoot() ?? fileURLToPath(new URL('../..', import.meta.url));
const PACKAGE_ROOT = realpathSync(
  existsSync(join(parentRoot, 'package.json')) ? parentRoot : join(parentRoot, '..'),
);
const BASELINE_PRESET_NAME = 'baseline';

export type BaselinePreset = string | false;
const defaultPresetNames = [
  'baseline',
  'bun-parse',
  'config',
  'database',
  'database-sqlite',
  'jest',
  'layout',
  'n8n-lints',
  'nextjs',
  'playwright',
  'playwright-scenarios',
  'test-quality',
] as const;

function shippedPresetNames(): readonly string[] {
  if (embeddedPresets.size > 0) return [...embeddedPresets.keys()];
  // The JS clients in an extracted distribution share the binary's build-time catalog.
  const path = join(PACKAGE_ROOT, 'standalone.json');
  if (!existsSync(path)) return defaultPresetNames;
  const schema = v.object({
    presets: v.array(v.pipe(v.string(), v.check(isPresetName))),
  });
  const metadata = v.parse(v.pipe(v.string(), v.parseJson(), schema), readFileSync(path, 'utf8'));
  return metadata.presets;
}

export const SHIPPED_PRESET_NAMES = shippedPresetNames();

function presetsRoot(): string {
  const releaseRoot = join(PACKAGE_ROOT, 'dist', 'presets');
  if (existsSync(join(releaseRoot, BASELINE_PRESET_NAME, 'manifest.json'))) {
    return releaseRoot;
  }
  return join(PACKAGE_ROOT, 'presets');
}

export function isKnownPresetName(name: string): boolean {
  return embeddedPresets.size > 0 ? embeddedPresets.has(name) : SHIPPED_PRESET_NAMES.includes(name);
}

function isHomeInstalledPresetName(name: string): boolean {
  if (isKnownPresetName(name)) {
    return false;
  }
  return existsSync(join(homeInstalledPresetRoot(name), 'manifest.json'));
}

export function isResolvablePresetName(name: string): boolean {
  return isKnownPresetName(name) || isHomeInstalledPresetName(name);
}

function shippedPresetRoot(name: string): string {
  return join(presetsRoot(), name);
}

type LoadedPreset = { name: string; root: string; manifest: PresetManifest };

export async function resolvePresetReference(name: string): Promise<LoadedPreset> {
  const embedded = embeddedPresets.get(name);
  if (embedded !== undefined) {
    return { name, root: join(PACKAGE_ROOT, 'dist', 'presets', name), manifest: embedded };
  }
  const shipped = isKnownPresetName(name);
  if (!shipped && !isHomeInstalledPresetName(name)) {
    throw new Error(`unknown preset "${name}"`);
  }
  const root = shipped ? shippedPresetRoot(name) : homeInstalledPresetRoot(name);
  const path = join(root, 'manifest.json');
  if (!existsSync(path)) {
    throw new Error(`preset "${name}" is not packaged`);
  }
  const manifest = await parsePresetManifest(path);
  if (manifest.name !== name) {
    throw new Error(`preset manifest ${path} name mismatch`);
  }
  return { name, root, manifest };
}

function dedupeByKey<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }
  return result;
}

async function activatePresets(
  requested: readonly LoadedPreset[],
  baselinePreset: BaselinePreset,
): Promise<LoadedPreset[]> {
  // Keep one snapshot per resolution. Installed manifests can change between runs.
  const loaded = new Map(requested.map((preset) => [preset.name, preset]));
  const activated = new Map<string, LoadedPreset>();
  const visiting = new Set<string>();
  const visit = async (preset: LoadedPreset): Promise<void> => {
    if (activated.has(preset.name)) return;
    if (visiting.has(preset.name)) {
      throw new Error(`cyclic preset dependency on "${preset.name}"`);
    }
    visiting.add(preset.name);
    for (const required of preset.manifest.requires) {
      if (required === BASELINE_PRESET_NAME && baselinePreset !== BASELINE_PRESET_NAME) {
        throw new Error(
          `preset "${preset.name}" requires "baseline", but the shipped baseline is not selected`,
        );
      }
      let dependency = loaded.get(required);
      if (dependency === undefined) {
        if (!isResolvablePresetName(required)) {
          throw new Error(`unknown required preset "${required}"`);
        }
        dependency = await resolvePresetReference(required);
        loaded.set(required, dependency);
      }
      await visit(dependency);
    }
    visiting.delete(preset.name);
    activated.set(preset.name, preset);
  };
  for (const preset of requested) {
    await visit(preset);
  }
  return [...activated.values()];
}

function assertCompatibleDatabaseDrivers(activated: readonly ActivatedPreset[]): void {
  const activatedNames = new Set(activated.map((preset) => preset.name));
  if (activatedNames.has('database') && activatedNames.has('database-sqlite')) {
    throw new DatabaseConfigError(
      'presets "database" and "database-sqlite" are mutually exclusive database drivers',
    );
  }
}

function mergeFallowContributions(
  target: { rules: Record<string, string>; checkKeys: string[] },
  manifest: PresetManifest,
): void {
  Object.assign(target.rules, manifest.fallow?.rules ?? {});
  for (const key of manifest.fallow?.checkKeys ?? []) {
    if (!target.checkKeys.includes(key)) target.checkKeys.push(key);
  }
}

function collectPresetContributions(activated: readonly LoadedPreset[]): ResolvedPresetContract {
  const files: ResolvedManagedFile[] = [];
  const dependencies: PresetProjectDependency[] = [];
  const ignoreScripts: string[] = [];
  const nativePlugins: string[] = [];
  const plugins: ResolvedOxlintPlugin[] = [];
  const rules: Record<string, OxlintRuleSetting> = {};
  const overrides: PresetOxlintOverride[] = [];
  const fallow: { rules: Record<string, string>; checkKeys: string[] } = {
    rules: {},
    checkKeys: [],
  };

  for (const preset of activated) {
    const { manifest } = preset;
    for (const file of manifest.files) {
      files.push({
        destination: file.destination,
        absoluteSource: resolve(preset.root, file.source),
        presetName: preset.name,
        contentHash: file.contentHash,
        syntaxHash: file.syntaxHash,
        exampleOnly: file.exampleOnly,
      });
    }
    dependencies.push(...manifest.dependencies);
    for (const packageName of manifest.ignoreScripts) {
      if (!ignoreScripts.includes(packageName)) {
        ignoreScripts.push(packageName);
      }
    }
    for (const plugin of manifest.oxlint.nativePlugins) {
      if (!nativePlugins.includes(plugin)) {
        nativePlugins.push(plugin);
      }
    }
    for (const plugin of manifest.oxlint.plugins) {
      plugins.push({
        name: plugin.name,
        absoluteSpecifier: resolve(preset.root, plugin.specifier),
      });
    }
    Object.assign(rules, manifest.oxlint.rules);
    overrides.push(...manifest.oxlint.overrides);
    mergeFallowContributions(fallow, manifest);
  }

  return {
    names: activated.map((preset) => preset.name),
    activated: activated.map(({ name, root }) => ({ name, root })),
    files: dedupeByKey(files, (file) => file.destination),
    dependencies: dedupeByKey(
      dependencies,
      (dependency) => `${dependency.section}:${dependency.name}`,
    ),
    ignoreScripts,
    nativePlugins,
    plugins: dedupeByKey(plugins, (plugin) => plugin.name),
    rules,
    overrides,
    fallowRules: fallow.rules,
    fallowCheckKeys: fallow.checkKeys,
  };
}

export async function resolvePresetContract(
  references: readonly string[],
  baselinePreset: BaselinePreset = BASELINE_PRESET_NAME,
  presetConfig: Readonly<Record<string, object>> = {},
): Promise<ResolvedPresetContract> {
  if (baselinePreset !== false && !isPresetName(baselinePreset)) {
    throw new Error('baselinePreset must be false or a preset name');
  }
  const names = new Set([
    ...(baselinePreset === false ? [] : [baselinePreset]),
    ...references.filter((name) => name !== BASELINE_PRESET_NAME),
  ]);
  const requested = await Promise.all([...names].map(resolvePresetReference));
  const activated = await activatePresets(requested, baselinePreset);
  assertCompatibleDatabaseDrivers(activated);
  const selected = await Promise.all(
    activated.map(async (preset) => {
      if (preset.name !== 'database' && preset.name !== 'database-sqlite') return preset;
      const selection = databaseSelection(preset.name, presetConfig);
      if (selection.preset !== preset.name) return resolvePresetReference(selection.preset);
      const matches = (entry: { drivers?: string[] }) =>
        entry.drivers === undefined || entry.drivers.includes(selection.driver);
      const { manifest } = preset;
      return {
        ...preset,
        manifest: {
          ...manifest,
          files: manifest.files.filter(matches),
          dependencies: manifest.dependencies.filter(matches),
        },
      };
    }),
  );
  return collectPresetContributions(selected);
}
