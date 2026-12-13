import type {
  FallowDuplicatesPolicy,
  FallowPolicy,
} from '#system/config/project-policy/project-policy.js';
import {
  ANALYZERS,
  analyzerExecutable,
  analyzerPackages,
  canRunAnalyzer,
  managedTools,
} from '#system/native-tools/analyzers.js';
import { createRequire } from 'node:module';
import { standalonePackageRoot } from '#system/distribution/standalone-runtime.js';
import { dirname, join } from 'node:path';
import * as v from 'valibot';

import type { FallowConfig } from '#system/config/verify-config-files/verify-config-files.js';
import { writeCachedConfig } from '#system/config/verify-config-files/config-cache.ts';
import { writeTextIfChanged } from '#system/process/files/files.js';
import { getOptionalEnv } from '../read-env/read-env.js';
import { checkResultFromDiagnostics, failedCheckResult, type CheckResult } from './check-result.js';
import {
  diagnosticsFromOxlintJson,
  parseOxlintJsonOutput,
  withTsconfigHint,
} from './oxlint/json.js';
import { filterIgnoredOxlintDiagnostics } from './oxlint/diagnostics.js';
import type { ToolRunResult } from './execute-verify.js';

const standaloneRoot = standalonePackageRoot();
const require = createRequire(
  standaloneRoot === undefined ? import.meta.url : join(standaloneRoot, 'package.json'),
);

export function packageRoot(packageName: string): string {
  return dirname(require.resolve(`${packageName}/package.json`));
}

export function fallowExecutablePath(): string {
  if (managedTools) return analyzerExecutable('fallow');
  const [nativePackage] = analyzerPackages('fallow');
  const fallowRequire = createRequire(require.resolve('fallow/package.json'));
  return join(dirname(fallowRequire.resolve(`${nativePackage}/package.json`)), 'fallow');
}

export function lintToolPath(name: 'oxlint' | 'tsrs'): string {
  return managedTools ? analyzerExecutable(name) : join(packageRoot(name), 'bin', name);
}

export function missingAnalyzer(): string | undefined {
  if (!managedTools) return undefined;
  return ANALYZERS.find((name) => {
    const path = analyzerExecutable(name);
    return (
      !canRunAnalyzer(path, name !== 'oxlint') ||
      (name === 'tsrs' && !canRunAnalyzer(path + '-lint'))
    );
  });
}

export function oxlintToolRun(
  configPath: string,
  ignorePatterns: readonly string[] = [],
  fix = false,
  targets: readonly string[] = ['.'],
): { args: string[]; environment: Record<string, string> } {
  const eslintPluginRoot = dirname(packageRoot('oxlint-plugin-eslint'));
  const nodePath = [eslintPluginRoot, getOptionalEnv('NODE_PATH')]
    .filter((value) => value !== undefined)
    .join(':');
  return {
    environment: {
      NODE_PATH: nodePath,
      // Oxlint uses this setting for both backends. Pin tsrs even if the project installs tsgolint.
      OXLINT_TSGOLINT_PATH: lintToolPath('tsrs') + '-lint',
    },
    args: [
      lintToolPath('oxlint'),
      '--format',
      'json',
      '--deny-warnings',
      ...(fix ? ['--fix'] : []),
      '--config',
      configPath,
      ...ignorePatterns.flatMap((pattern) => ['--ignore-pattern', pattern]),
      ...targets,
    ],
  };
}

export type FallowConfigInputs = {
  packaged: FallowConfig;
  entries: readonly string[];
  ignorePatterns: readonly string[];
  fallowIgnoreDependencies: readonly string[];
  policy?: FallowPolicy;
  testDirectories?: readonly string[];
  extraRules?: Readonly<Record<string, string>>;
  duplicatesOnly?: boolean;
  duplicateIgnores?: readonly string[];
};

export function buildFallowConfig(inputs: FallowConfigInputs): FallowConfig {
  const {
    packaged,
    entries,
    ignorePatterns,
    fallowIgnoreDependencies,
    policy,
    duplicatesOnly,
    extraRules,
  } = inputs;
  const { production, duplicates, ignoreDependencies, rules, ...common } = policy ?? {};
  const productionIgnores = [
    ...(production?.ignore ?? []),
    ...(inputs.testDirectories ?? []).map((directory) => directory + '/**'),
  ];
  return {
    ...packaged,
    ...common,
    rules: { ...packaged.rules, ...extraRules, ...rules },
    entry: [...entries],
    ignorePatterns: [...ignorePatterns],
    ignoreDependencies: [
      ...(packaged.ignoreDependencies ?? []),
      ...(ignoreDependencies ?? []),
      ...fallowIgnoreDependencies,
    ],
    duplicates: duplicateOptions(
      packaged.duplicates,
      duplicates,
      duplicatesOnly ? inputs.duplicateIgnores : undefined,
    ),
    ...(duplicatesOnly
      ? { production: false }
      : { production: { deadCode: true, health: true, dupes: false, ignore: productionIgnores } }),
  };
}

export async function writeFallowConfig(
  configPath: string,
  inputs: FallowConfigInputs,
  temporary = false,
): Promise<string> {
  const render = () => JSON.stringify(buildFallowConfig(inputs), null, 2) + '\n';
  if (!temporary) return writeCachedConfig(configPath, inputs, render);
  await writeTextIfChanged(configPath, render());
  return configPath;
}

function duplicateOptions(
  raw: object | undefined,
  settings?: FallowDuplicatesPolicy,
  extra: readonly string[] = [],
) {
  const parsed = v.parse(v.looseObject({ ignore: v.optional(v.array(v.string()), []) }), raw ?? {});
  return {
    ignoreDefaults: false,
    ...parsed,
    ...settings,
    ignore: [...parsed.ignore, ...(settings?.ignore ?? []), ...extra],
  };
}

/**
 * Parse oxlint JSON stdout into structured diagnostics and drop ignored rule ids.
 * Invalid JSON or config/launch failures stay as execution failures — never as a clean pass.
 * Ignore filtering cannot suppress an accompanying tool/execution failure.
 */
export function checkResultFromOxlintToolRun(
  oxlintRaw: ToolRunResult,
  ignoreRuleIds: ReadonlySet<string>,
): CheckResult {
  const parsed = parseOxlintJsonOutput(oxlintRaw.stdout);
  if (!parsed.ok) {
    return oxlintParseFailureResult(oxlintRaw, parsed.reason);
  }

  const allDiagnostics = diagnosticsFromOxlintJson(parsed.output);
  const executionFailure = oxlintExecutionFailureBeforeIgnore(oxlintRaw, allDiagnostics.length);
  const filtered = filterIgnoredOxlintDiagnostics(allDiagnostics, ignoreRuleIds);
  if (filtered.hasRemainingIssues) {
    return checkResultFromDiagnostics(filtered.diagnostics, {
      exitCode: Math.max(oxlintRaw.exitCode, executionFailure?.exitCode ?? 0, 1),
      ...(executionFailure === undefined
        ? {}
        : {
            failures: executionFailure.failures,
            ...(executionFailure.opaqueText === undefined
              ? {}
              : { opaqueText: executionFailure.opaqueText }),
          }),
    });
  }
  if (executionFailure !== undefined) {
    return executionFailure;
  }
  return checkResultFromDiagnostics([]);
}

/** Only a normal lint exit with findings can be cleared by ignore filtering. */
function oxlintExecutionFailureBeforeIgnore(
  oxlintRaw: ToolRunResult,
  findingCount: number,
): CheckResult | undefined {
  if (
    (oxlintRaw.exitCode === 0 || (oxlintRaw.exitCode === 1 && findingCount > 0)) &&
    oxlintRaw.stderr.trim().length === 0
  ) {
    return undefined;
  }
  const detail = firstNonEmptyTrimmed(
    oxlintRaw.stderr,
    `oxlint returned an unexpected process result (exit ${String(oxlintRaw.exitCode)}, ${String(findingCount)} findings)`,
  );
  return failedCheckResult(Math.max(1, oxlintRaw.exitCode), withTsconfigHint(detail), {
    stdout: oxlintRaw.stdout,
    stderr: oxlintRaw.stderr,
  });
}

function oxlintParseFailureResult(oxlintRaw: ToolRunResult, parseReason: string): CheckResult {
  const detail = `${parseReason} (exit ${String(oxlintRaw.exitCode)}, stdout ${String(Buffer.byteLength(oxlintRaw.stdout))} bytes)`;
  return failedCheckResult(
    oxlintRaw.exitCode === 0 ? 1 : oxlintRaw.exitCode,
    withTsconfigHint([oxlintRaw.stderr.trimEnd(), detail].filter(Boolean).join('\n')),
    {
      stdout: oxlintRaw.stdout,
      stderr: oxlintRaw.stderr,
    },
  );
}

function firstNonEmptyTrimmed(...parts: readonly string[]): string {
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.length > 0) {
      return part.trimEnd();
    }
  }
  return '';
}
