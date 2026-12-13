import {
  checkHasFindings,
  emptyCheckResult,
  failedCheckResult,
  mergeCheckResults,
  type CheckResult,
} from './check-result.js';
import { runLintGroupChecks } from './run-lint-group-checks.js';
import { lintGroupOrder } from './oxlint/virtual-groups.js';
import {
  oxlintConfigPathForProject,
  fallowCombinedCacheDirForProject,
  fallowConfigPathForProject,
  fallowDupesCacheDirForProject,
  verifyDupesFallowConfigPathForProject,
  verifyFallowConfigPathForProject,
} from '#system/config/project-artifacts.js';
import { removeEphemeralProjectConfigs } from './ephemeral-project-configs.js';
import type { EphemeralProjectConfigPaths } from './ephemeral-project-configs.js';
import {
  FALLOW_CONFIG_NAME,
  readFallowConfigFile,
} from '#system/config/verify-config-files/verify-config-files.js';
import { invalidProjectRelativeEntries } from '#system/config/entries/entries.js';

import { checkLowSignalTests } from './fallow/low-signal-tests.js';
import { fallowToolRun } from './fallow/tool-run.js';
import {
  checkResultFromFallowCombinedBoundariesToolRun,
  checkResultFromFallowCombinedComplexityToolRun,
  checkResultFromFallowCombinedCyclesToolRun,
  checkResultFromFallowCombinedHygieneToolRun,
  combinedCheckFromToolRun,
} from './fallow/json-diagnostics.js';
import { checkResultFromFallowDupesToolRun } from './fallow/split-diagnostics.js';
import { checkUiInventory } from './ui-inventory/check.js';
import {
  readStructuralSeverityRules,
  structuralCheckResultFromCombinedToolRun,
  structuralRulesAllOff,
} from './fallow/structural-findings.js';
import { packagedFallowConfigPath } from '#system/config/packaged-assets/packaged-assets.js';
import { runActivePresetToolChecks } from '#system/presets/load-preset-check.js';
import { mergeIgnorePatterns } from '#system/process/run-command/stream-utils.js';
import { timedCheck, withVerifyTiming } from './verify-timing.js';
import {
  checkResultFromOxlintToolRun,
  missingAnalyzer,
  oxlintToolRun,
  writeFallowConfig,
} from './verify-tool-run.js';
import { selectFirstNonEmptyOxlintDiagnosticGroup } from './oxlint/diagnostics.js';
import { runRequestedAutoFixes } from './run-requested-auto-fixes.js';
import { throwInternalVerifyFailure } from '../quality-gate-run/quality-gate-internal-error.js';
import { settleStage } from './settle-stage.js';
import { selectSettledParallelVerifyOutcome } from './select-settled-parallel-verify.js';
import { checkTestClones } from './test-production-copies.js';
import { prepareVerifySourceScope, scopeSourceFindings, type SourceScope } from './source-scope.js';

import {
  TYPE_AWARE_OXLINT_TIMEOUT_HINT,
  TYPE_AWARE_OXLINT_TIMEOUT_MS,
} from '#system/config/tuning/tuning.js';
import { DEFAULT_OXLINT_RULE_PHASE } from '#system/presets/write-oxlint-config.js';
import {
  collectPresetDiagnosticHints,
  loadParsedPresetConfig,
  toPresetConfigBag,
} from '#system/presets/load-preset-gate-config.js';
import type { ActivatedPreset } from '#system/presets/preset-contract.types.js';
import { groupOrderOptions, runPresetPreflight } from './preset-preflight.js';
import type {
  ExecuteVerifyOutcome,
  OxlintPhaseContext,
  PhaseTimings,
  ToolRunner,
  VerifyRequest,
  VerifyResult,
} from './execute-verify.js';

const PACKAGED_FALLOW_CONFIG_PATH = packagedFallowConfigPath();

export async function runExecuteVerify(
  request: VerifyRequest,
  run: ToolRunner,
  projectRoot: string,
): Promise<ExecuteVerifyOutcome> {
  const ephemeral: EphemeralProjectConfigPaths = {
    fallowConfigPaths: [],
    oxlintConfigPath: request.autoFix?.oxlint ? oxlintConfigPathForProject(projectRoot) : undefined,
  };
  try {
    const entriesError = invalidProjectRelativeEntries(request.entries);
    if (entriesError !== undefined) {
      return {
        result: failedCheckResult(2, `verify: ${entriesError}`),
      };
    }

    const preparedScope = await prepareVerifySourceScope(
      projectRoot,
      request.includePaths,
      request.autoFix?.fallow === true,
    );
    if ('result' in preparedScope) return preparedScope;
    return await runExecuteVerifyBody(request, run, projectRoot, ephemeral, preparedScope.scope);
  } finally {
    await removeEphemeralProjectConfigs(projectRoot, ephemeral);
  }
}

async function runOxlintVirtualPhases(
  run: ToolRunner,
  projectRoot: string,
  context: OxlintPhaseContext,
  activated: readonly ActivatedPreset[],
  collectAll = false,
): Promise<{ result?: VerifyResult; selectedGroupId?: string; ms: number }> {
  const oxlintTimeoutMs = context.typeAware ? TYPE_AWARE_OXLINT_TIMEOUT_MS : undefined;
  const oxlintTimed = await timedCheck(async () => {
    const raw = await run({
      name: 'oxlint',
      args: context.args,
      environment: context.environment,
      cwd: projectRoot,
      timeoutMs: oxlintTimeoutMs,
      timeoutMessage: oxlintTimeoutMs === undefined ? undefined : TYPE_AWARE_OXLINT_TIMEOUT_HINT,
      failurePrefix: 'verify: failed to start ',
    });
    return checkResultFromOxlintToolRun(raw, context.ignoreRuleIds);
  });
  if (oxlintTimed.result.exitCode === 0 && !checkHasFindings(oxlintTimed.result)) {
    return { ms: oxlintTimed.ms };
  }
  if ((oxlintTimed.result.failures?.length ?? 0) > 0 && !checkHasFindings(oxlintTimed.result)) {
    const message = (oxlintTimed.result.failures ?? [])
      .map((failure) => failure.message)
      .join('\n');
    return {
      result: {
        ...oxlintTimed.result,
        statusStderr: message.endsWith('\n') ? message : `${message}\n`,
      },
      ms: oxlintTimed.ms,
    };
  }

  if (collectAll) return oxlintTimed;
  return selectOxlintGroup(oxlintTimed, context, activated);
}
async function selectOxlintGroup(
  oxlintTimed: { ms: number; result: CheckResult },
  context: OxlintPhaseContext,
  activated: readonly ActivatedPreset[],
) {
  const selection = selectFirstNonEmptyOxlintDiagnosticGroup(
    oxlintTimed.result.diagnostics,
    context.lintGroups,
  );
  if (!selection.hasIssues) {
    return {
      result: { ...oxlintTimed.result },
      ms: oxlintTimed.ms,
    };
  }

  const hints = await collectPresetDiagnosticHints(activated, selection.diagnostics);
  return {
    result: {
      exitCode: oxlintTimed.result.exitCode,
      diagnostics: selection.diagnostics,
      ...(hints.length === 0 ? {} : { hints }),
      ...(oxlintTimed.result.hints === undefined ? {} : { hints: oxlintTimed.result.hints }),
      ...(oxlintTimed.result.failures === undefined
        ? {}
        : { failures: oxlintTimed.result.failures }),
      ...(oxlintTimed.result.opaqueText === undefined
        ? {}
        : { opaqueText: oxlintTimed.result.opaqueText }),
      deferredCount: selection.deferredCount,
    },
    selectedGroupId: context.lintGroups[selection.groupIndex ?? 0]?.id ?? DEFAULT_OXLINT_RULE_PHASE,
    ms: oxlintTimed.ms,
  };
}

async function stackedSecondFallowRun(
  run: ToolRunner,
  projectRoot: string,
  dupesConfigPath: string | undefined,
) {
  if (!dupesConfigPath) return undefined;
  return timedCheck(async () =>
    run(
      fallowToolRun(
        projectRoot,
        dupesConfigPath,
        ['--fail-on-issues', '--only', 'dupes'],
        'json',
        fallowDupesCacheDirForProject(projectRoot),
      ),
    ),
  );
}

function shouldCheckDuplicates(request: VerifyRequest, hygiene: CheckResult) {
  return request.collectAll === true || hygiene.exitCode === 0;
}
function stopAfterCycles(result: CheckResult, collectAll = false) {
  return result.exitCode !== 0 && (!collectAll || (result.failures?.length ?? 0) > 0);
}
async function runUiCheck(
  request: VerifyRequest,
  projectRoot: string,
  activated: readonly ActivatedPreset[],
  run: ToolRunner,
  scoped: (result: CheckResult) => CheckResult,
) {
  const scenarios = activated.find((preset) => preset.name === 'playwright-scenarios');
  if (!request.uiInventory && !scenarios) return undefined;
  const settings =
    scenarios &&
    (await loadParsedPresetConfig(scenarios, toPresetConfigBag(request.presetConfig ?? {})));
  if (scenarios && !settings)
    return scoped(failedCheckResult(2, 'Invalid playwright-scenarios configuration'));
  return scoped(await checkUiInventory(projectRoot, run, settings?.parsed));
}

async function runExecuteVerifyBody(
  request: VerifyRequest,
  run: ToolRunner,
  projectRoot: string,
  ephemeral: EphemeralProjectConfigPaths,
  sourceScope: SourceScope | undefined,
): Promise<ExecuteVerifyOutcome> {
  const scoped = (result: CheckResult): CheckResult => scopeSourceFindings(result, sourceScope);
  const preflight = await runPresetPreflight(
    projectRoot,
    request.presets ?? [],
    request.presetConfig ?? {},
    request.skipPresetProjectChecks === true,
    ephemeral,
    groupOrderOptions(request),
    request,
  );
  if ('exitCode' in preflight) {
    return { result: { ...preflight, preflightFailed: true } };
  }

  const missing = missingAnalyzer();
  if (missing) {
    return {
      result: failedCheckResult(
        3,
        'Missing ' + missing + '. Run `aqg install` to install analyzers.',
      ),
    };
  }

  const packagedFallow = await readFallowConfigFile(
    PACKAGED_FALLOW_CONFIG_PATH,
    FALLOW_CONFIG_NAME,
  );
  const ignorePatterns = mergeIgnorePatterns(
    packagedFallow.ignorePatterns ?? [],
    request.ignorePatterns ?? [],
  );

  const oxlintInvocation = oxlintToolRun(
    preflight.oxlintConfigPath,
    ignorePatterns,
    false,
    sourceScope?.targets,
  );
  const combinedCacheDir = fallowCombinedCacheDirForProject(projectRoot);
  const fallowInputs = {
    packaged: packagedFallow,
    entries: request.entries,
    ignorePatterns,
    fallowIgnoreDependencies: request.fallowIgnoreDependencies ?? [],
    policy: request.fallow,
    testDirectories: request.testDirectories,
  };
  const fixFailure = await runRequestedAutoFixes(
    request,
    run,
    projectRoot,
    ephemeral,
    preflight.typeAware,
    combinedCacheDir,
    fallowInputs,
    sourceScope?.targets,
  );
  if (fixFailure !== undefined) return { result: fixFailure };
  const fallowConfigPath = await writeFallowConfig(
    verifyFallowConfigPathForProject(projectRoot),
    fallowInputs,
  );
  let combinedConfigPath = fallowConfigPath;
  if (Object.keys(preflight.contract.fallowRules).length > 0) {
    combinedConfigPath = fallowConfigPathForProject(projectRoot);
    ephemeral.fallowConfigPaths.push(combinedConfigPath);
    await writeFallowConfig(
      combinedConfigPath,
      { ...fallowInputs, extraRules: preflight.contract.fallowRules },
      true,
    );
  }
  const phasesStartedAt = performance.now();
  // First launch: combined `check + health` only. Duplication search moved
  // to the second launch. Each phase
  // derives its exit code from its own section diagnostics.
  const combinedArgs = ['--fail-on-issues', '--skip', 'dupes'];
  const combinedRun = timedCheck(async () => {
    const tool = await run(
      fallowToolRun(projectRoot, combinedConfigPath, combinedArgs, 'json', combinedCacheDir),
    );
    return tool;
  });

  // Cycles gate (fail-fast): red cycles return before oxlint and presets
  // start, exactly as the former dedicated dead-code run did. The remaining
  // stages fan out below from the already-resolved shared run, so green
  // verifies still overlap oxlint with the in-process derivations.
  const { result: combinedTool, ms: combinedMs } = await combinedRun;
  const cyclesResult = scoped(checkResultFromFallowCombinedCyclesToolRun(combinedTool));
  const cyclesTimings: PhaseTimings = { cyclesMs: combinedMs };
  if (stopAfterCycles(cyclesResult, request.collectAll)) {
    return {
      result: withVerifyTiming(cyclesResult, cyclesTimings, phasesStartedAt),
      timings: cyclesTimings,
    };
  }
  const structuralCheck = async (): Promise<CheckResult> => {
    const rules = await readStructuralSeverityRules(fallowConfigPath);
    if (structuralRulesAllOff(rules)) {
      return emptyCheckResult();
    }
    const { result: tool } = await combinedRun;
    return scoped(structuralCheckResultFromCombinedToolRun(tool, rules));
  };
  const boundariesStage = settleStage(
    combinedRun.then(({ result: tool, ms }) => ({
      result: scoped(checkResultFromFallowCombinedBoundariesToolRun(tool)),
      ms,
    })),
  );
  const complexityStage = settleStage(
    combinedRun.then(({ result: tool, ms }) => ({
      result: scoped(checkResultFromFallowCombinedComplexityToolRun(tool)),
      ms,
    })),
  );
  const hygieneCheckHalf = scoped(
    checkResultFromFallowCombinedHygieneToolRun(combinedTool, preflight.contract.fallowCheckKeys),
  );
  const dupesConfigPath = shouldCheckDuplicates(request, hygieneCheckHalf)
    ? await writeFallowConfig(verifyDupesFallowConfigPathForProject(projectRoot), {
        ...fallowInputs,
        duplicatesOnly: true,
        duplicateIgnores: request.fallowDuplicateIgnores,
      })
    : undefined;
  const secondRun = stackedSecondFallowRun(run, projectRoot, dupesConfigPath);
  const uiRun = runUiCheck(request, projectRoot, preflight.activated, run, scoped);
  const hygieneStage = settleStage(
    (async () => {
      const secondTimed = await secondRun;
      if (secondTimed === undefined) {
        return { result: hygieneCheckHalf, ms: combinedMs };
      }
      const withDupes = mergeCheckResults(
        hygieneCheckHalf,
        scoped(checkResultFromFallowDupesToolRun(secondTimed.result, request.testDirectories)),
      );
      const tests = await timedCheck(async () =>
        checkTestClones(
          projectRoot,
          secondTimed.result,
          request.testDirectories,
          preflight.contract.names.includes('baseline')
            ? {
                run,
                ignorePatterns,
                duplicateIgnores: request.fallowDuplicateIgnores,
                duplicates: request.fallow?.duplicates,
              }
            : undefined,
        ),
      );
      return {
        result: mergeCheckResults(withDupes, scoped(tests.result)),
        ms: combinedMs + secondTimed.ms + tests.ms,
      };
    })(),
  );

  // O1: overlap hygiene/complexity with oxlint group. Settle wrappers keep every
  // launched stage finished before return/cleanup; rejections never become unhandled.
  const presetBoundaryContext = {
    projectRoot,
    entries: request.entries,
    ignorePatterns,
    fallowConfigPath,
    managedFilePaths: preflight.managedFilePaths,
  };
  const presetChecks = timedCheck(async () => {
    try {
      const ui = await uiRun;
      const checks = await runActivePresetToolChecks(
        {
          ...presetBoundaryContext,
          fallowCheckSection: combinedCheckFromToolRun(combinedTool),
        },
        preflight.activated,
        request.presetConfig ?? {},
      );
      if (preflight.contract.names.includes('test-quality')) {
        checks.push(
          scoped(
            await checkLowSignalTests(run, projectRoot, ignorePatterns, request.testDirectories),
          ),
        );
      }
      return ui === undefined ? checks : [...checks, ui];
    } catch (error) {
      return throwInternalVerifyFailure(error instanceof Error ? error : String(error));
    }
  });
  const [oxlintSettled, boundariesSettled, presetsSettled, hygieneSettled, complexitySettled] =
    await Promise.all([
      settleStage(
        runLintGroupChecks(
          runOxlintVirtualPhases(
            run,
            projectRoot,
            {
              args: oxlintInvocation.args,
              environment: oxlintInvocation.environment,
              typeAware: preflight.typeAware,
              ignoreRuleIds: new Set(request.ignoreOxlintRuleIds ?? []),
              lintGroups: preflight.lintGroups,
            },
            preflight.activated,
            request.collectAll,
          ),
          structuralCheck,
          lintGroupOrder(request.lintGroups),
          presetChecks,
          request.collectAll,
        ),
      ),
      boundariesStage,
      settleStage(
        presetChecks.then(({ result, ms }) => ({
          result: mergeCheckResults(...result.filter((check) => check.lintGroup === undefined)),
          ms,
        })),
      ),
      hygieneStage,
      complexityStage,
    ]);

  const lintTimings: PhaseTimings = {
    ...cyclesTimings,
    lintMs: oxlintSettled.ms,
    boundariesMs: boundariesSettled.ms,
    presetsMs: presetsSettled.ms,
    hygieneMs: hygieneSettled.ms,
    complexityMs: complexitySettled.ms,
  };

  return selectSettledParallelVerifyOutcome({
    auditCycles: request.collectAll ? cyclesResult : undefined,
    oxlintSettled,
    boundariesSettled,
    presetsSettled,
    hygieneSettled,
    complexitySettled,
    lintTimings,
    phasesStartedAt,
    defaultOxlintPhase: DEFAULT_OXLINT_RULE_PHASE,
  });
}
