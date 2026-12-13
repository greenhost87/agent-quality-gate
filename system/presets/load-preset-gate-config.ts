import { resolvePresetContract, type BaselinePreset } from './preset-catalog.js';
import { DatabaseConfigError } from './database/database-selection.js';
import { presetModuleLoader } from './modules/load-preset-module.js';
import * as v from 'valibot';

import type { CheckHint } from '../gate/run/check-hints.js';
import type { Diagnostic } from '../gate/run/check-result.js';
import { attachHintOwners } from '../gate/run/check-hints.js';
import type {
  ActivatedPreset,
  PresetOxlintOverride,
  ResolvedManagedFile,
  ResolvedPresetContract,
} from './preset-contract.types.js';

import type { OxlintRuleSetting } from './write-oxlint-config.js';

export const PlainObjectSchema = v.looseObject({});
export type PlainObject = v.InferOutput<typeof PlainObjectSchema>;
export const PresetConfigBagSchema = v.record(v.string(), PlainObjectSchema);
export type PresetConfigBag = v.InferOutput<typeof PresetConfigBagSchema>;

export type PresetGateConfigModule = {
  boundaryRules?: readonly string[];
  validatePresetConfig?: (raw: PlainObject) => string | undefined;
  parsePresetConfig: (raw: PlainObject | undefined) => PlainObject | undefined;
  applyConfiguredRules: (rules: Record<string, OxlintRuleSetting>, config: PlainObject) => void;
  applyConfiguredOverrides?: (overrides: PresetOxlintOverride[], config: PlainObject) => void;
  /** Hints for this preset's selected Oxlint findings. */
  hintsForDiagnostics?: (diagnostics: readonly Diagnostic[]) => readonly CheckHint[];
  /** Optional: relocate this preset's managed files using validated preset config. */
  resolveManagedFileDestination?: (destination: string, config: PlainObject) => string;
};

function isPresetGateConfigModule(loaded: object): loaded is PresetGateConfigModule {
  if (!('parsePresetConfig' in loaded) || !('applyConfiguredRules' in loaded)) {
    return false;
  }
  const applyOverridesOk =
    !('applyConfiguredOverrides' in loaded) ||
    typeof loaded.applyConfiguredOverrides === 'function';
  const hintsForDiagnosticsOk =
    !('hintsForDiagnostics' in loaded) || typeof loaded.hintsForDiagnostics === 'function';
  const resolveManagedFileDestinationOk =
    !('resolveManagedFileDestination' in loaded) ||
    typeof loaded.resolveManagedFileDestination === 'function';
  return (
    (!('validatePresetConfig' in loaded) || typeof loaded.validatePresetConfig === 'function') &&
    typeof loaded.parsePresetConfig === 'function' &&
    typeof loaded.applyConfiguredRules === 'function' &&
    applyOverridesOk &&
    hintsForDiagnosticsOk &&
    resolveManagedFileDestinationOk
  );
}

export const loadPresetGateConfigModule = presetModuleLoader(
  'gate-config',
  isPresetGateConfigModule,
  'parsePresetConfig and applyConfiguredRules',
);

export async function collectPresetDiagnosticHints(
  activated: readonly ActivatedPreset[],
  diagnostics: readonly Diagnostic[],
): Promise<CheckHint[]> {
  const hints = await Promise.all(
    activated.map(async (preset) => {
      const gateConfig = await loadPresetGateConfigModule(preset);
      return attachHintOwners(gateConfig?.hintsForDiagnostics?.(diagnostics), preset.name) ?? [];
    }),
  );
  return hints.flat();
}

export function toPresetConfigBag(presetConfig: Readonly<Record<string, object>>): PresetConfigBag {
  const parsed = v.safeParse(PresetConfigBagSchema, presetConfig);
  if (!parsed.success) return {};
  const bag = parsed.output;
  if (bag.database?.engine === 'sqlite' && !bag['database-sqlite']) {
    bag['database-sqlite'] = bag.database;
  }
  return bag;
}

export async function loadParsedPresetConfig(
  preset: ActivatedPreset,
  bag: PresetConfigBag,
): Promise<{ gateConfig: PresetGateConfigModule; parsed: PlainObject } | undefined> {
  try {
    const gateConfig = await loadPresetGateConfigModule(preset);
    if (gateConfig === undefined) {
      return undefined;
    }
    const parsed = gateConfig.parsePresetConfig(bag[preset.name]);
    return parsed === undefined ? undefined : { gateConfig, parsed };
  } catch {
    return undefined;
  }
}

export async function resolveConfiguredPresetContract(
  names: readonly string[],
  baseline: BaselinePreset | undefined,
  config: Readonly<Record<string, object>>,
): Promise<
  | { contract: ResolvedPresetContract; configError: undefined }
  | { contract?: ResolvedPresetContract; configError: string }
> {
  try {
    const contract = await resolvePresetContract(names, baseline, config);
    const configError = await validatePresetOptions(contract.activated, config);
    if (configError !== undefined) return { contract, configError };
    return { contract, configError: undefined };
  } catch (error) {
    if (error instanceof DatabaseConfigError) return { configError: error.message };
    throw error;
  }
}

async function validatePresetOptions(
  activated: readonly ActivatedPreset[],
  presetConfig: Readonly<Record<string, object>>,
): Promise<string | undefined> {
  const bag = toPresetConfigBag(presetConfig);
  for (const preset of activated) {
    const raw = bag[preset.name];
    if (!raw) continue;
    const module = await loadPresetGateConfigModule(preset);
    const error = module?.validatePresetConfig?.(raw);
    if (error) return 'Invalid presets.' + preset.name + '.' + error;
  }
  return undefined;
}

export async function applyPresetGateConfig(
  rules: Record<string, OxlintRuleSetting>,
  activated: readonly ActivatedPreset[],
  presetConfig: Readonly<Record<string, object>>,
  overrides?: PresetOxlintOverride[],
): Promise<void> {
  const bag = toPresetConfigBag(presetConfig);
  for (const preset of activated) {
    if (!bag[preset.name]) continue;
    const configured = await loadParsedPresetConfig(preset, bag);
    if (configured === undefined) {
      continue;
    }
    configured.gateConfig.applyConfiguredRules(rules, configured.parsed);
    if (overrides !== undefined) {
      configured.gateConfig.applyConfiguredOverrides?.(overrides, configured.parsed);
    }
  }
}

export async function applyPresetManagedFileConfig(
  files: readonly ResolvedManagedFile[],
  activated: readonly ActivatedPreset[],
  presetConfig: Readonly<Record<string, object>>,
): Promise<ResolvedManagedFile[]> {
  const bag = toPresetConfigBag(presetConfig);
  let configuredFiles = [...files];
  for (const preset of activated) {
    const configured = await loadParsedPresetConfig(preset, bag);
    const resolver = configured?.gateConfig.resolveManagedFileDestination;
    if (configured === undefined || resolver === undefined) {
      continue;
    }
    configuredFiles = configuredFiles.map((file) =>
      file.presetName === preset.name
        ? { ...file, destination: resolver(file.destination, configured.parsed) }
        : file,
    );
  }
  return configuredFiles;
}
