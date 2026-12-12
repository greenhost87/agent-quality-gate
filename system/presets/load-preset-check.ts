import { presetModuleLoader } from './modules/load-preset-module.js';

import { opaqueCheckResult, type CheckResult } from '../gate/run/check-result.js';
import { attachHintOwners } from '../gate/run/check-hints.js';
import type { ActivatedPreset } from './preset-contract.types.js';
import type { PresetCheckModule, PresetVerifyContext } from './preset-contract.types.js';
import { loadPresetGateConfigModule, toPresetConfigBag } from './load-preset-gate-config.js';

function withAttachedHintOwners(result: CheckResult, owner: string): CheckResult {
  const hints = attachHintOwners(result.hints, owner);
  if (hints === undefined) {
    if (result.hints === undefined) {
      return result;
    }
    const { hints: _removed, ...rest } = result;
    return rest;
  }
  return { ...result, hints };
}

function isPresetCheckModule(loaded: object): loaded is PresetCheckModule {
  if (!('preflight' in loaded) && !('runToolChecks' in loaded)) {
    return false;
  }
  const preflight = 'preflight' in loaded ? loaded.preflight : undefined;
  const runToolChecks = 'runToolChecks' in loaded ? loaded.runToolChecks : undefined;
  const preflightOk = preflight === undefined || typeof preflight === 'function';
  const toolChecksOk = runToolChecks === undefined || typeof runToolChecks === 'function';
  if (!preflightOk || !toolChecksOk) {
    return false;
  }
  return preflight !== undefined || runToolChecks !== undefined;
}

const loadPresetCheckModule = presetModuleLoader(
  'check',
  isPresetCheckModule,
  'preflight and/or runToolChecks',
);

function failedCheckModuleResult(error: Error | string): CheckResult {
  const message = error instanceof Error ? error.message : error;
  return opaqueCheckResult(1, `${message}\n`);
}

async function loadModuleOrFail<T>(
  load: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; result: CheckResult }> {
  try {
    return { ok: true, value: await load() };
  } catch (error) {
    return {
      ok: false,
      result: failedCheckModuleResult(error instanceof Error ? error : String(error)),
    };
  }
}

async function resolvePresetCheckRawConfig(
  preset: ActivatedPreset,
  bag: ReturnType<typeof toPresetConfigBag>,
): Promise<
  | { ok: true; checkModule: PresetCheckModule | undefined; raw: object | undefined }
  | { ok: false; result: CheckResult }
> {
  const checkLoaded = await loadModuleOrFail(async () => loadPresetCheckModule(preset));
  if (!checkLoaded.ok) {
    return checkLoaded;
  }
  const gateLoaded = await loadModuleOrFail(async () => loadPresetGateConfigModule(preset));
  if (!gateLoaded.ok) {
    return gateLoaded;
  }
  return { ok: true, checkModule: checkLoaded.value, raw: bag[preset.name] };
}

export async function runActivePresetPreflights(
  projectRoot: string,
  activated: readonly ActivatedPreset[],
  presetConfig: Readonly<Record<string, object>> = {},
): Promise<CheckResult | undefined> {
  const bag = toPresetConfigBag(presetConfig);
  for (const preset of activated) {
    const loaded = await resolvePresetCheckRawConfig(preset, bag);
    if (!loaded.ok) {
      return loaded.result;
    }
    const result = await loaded.checkModule?.preflight?.(projectRoot, loaded.raw);
    if (result !== undefined && result.exitCode !== 0) {
      return withAttachedHintOwners(result, preset.name);
    }
  }
  return undefined;
}

async function runPresetToolChecks(
  preset: ActivatedPreset,
  context: PresetVerifyContext,
  bag: ReturnType<typeof toPresetConfigBag>,
): Promise<CheckResult[]> {
  const loaded = await resolvePresetCheckRawConfig(preset, bag);
  if (!loaded.ok) {
    return [loaded.result];
  }
  if (loaded.checkModule?.runToolChecks === undefined) {
    return [];
  }
  const results = await loaded.checkModule.runToolChecks(context, loaded.raw);
  return results.map((result) => withAttachedHintOwners(result, preset.name));
}

export async function runActivePresetToolChecks(
  context: PresetVerifyContext,
  activated: readonly ActivatedPreset[],
  presetConfig: Readonly<Record<string, object>> = {},
): Promise<CheckResult[]> {
  const bag = toPresetConfigBag(presetConfig);
  const perPreset = await Promise.allSettled(
    activated.map(async (preset) => runPresetToolChecks(preset, context, bag)),
  );
  const results: CheckResult[] = [];
  for (const settled of perPreset) {
    if (settled.status === 'rejected') {
      throw settled.reason;
    }
    results.push(...settled.value);
  }
  return results;
}
