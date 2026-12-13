import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.ts';
import { describe, expect, it } from 'bun:test';
import * as v from 'valibot';

import { packagedAssetsDirectory } from '#system/config/packaged-assets/packaged-assets.ts';
import { readOxlintConfig } from '#system/config/verify-config-files/verify-config-files.ts';
import { readJsonFile, readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { TYPE_AWARE_OXLINT_TIMEOUT_MS } from '#system/config/tuning/tuning.ts';
import { oxlintTypeAwareEnabled } from '#system/presets/write-oxlint-config.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import {
  EXECUTE_VERIFY_FIXTURE_ENTRIES,
  executeVerifyDatabasePreset,
  useExecuteVerifyProjects,
} from '#system/tests/support/execute-verify-fixture.ts';
import {
  configArgOf,
  emptyToolResult,
  fallowCombinedFailureResult,
  fallowConfigRules,
  fallowPhase,
  oxlintClassFoundDiagnostic,
  oxlintFailureResult,
  oxlintJsonDiagnostic,
  oxlintStderrResult,
  observingToolRun,
  onlyFallow,
  recordFallowPhase,
  selfLoopCombinedFailureResult,
  stubVerifyTools,
  type FallowRules,
} from './verify-phases-helpers.js';
import { expectVerifyFailureText } from '#system/tests/support/verify-assertions.ts';
import { verifyPresentedText } from '#system/tests/support/verify-result-text.ts';

useIsolatedAgentQualityGateHome();
const { createTypeScriptProject, sharedCleanProject, runVerifyWithLauncher } =
  useExecuteVerifyProjects();

describe('verify phases', () => {
  it('keeps both fixers off unless explicitly enabled', async () => {
    const cwd = await sharedCleanProject();
    const calls: string[][] = [];
    await executeVerify(
      { projectRoot: cwd, entries: EXECUTE_VERIFY_FIXTURE_ENTRIES, skipPresetProjectChecks: true },
      async (options) => {
        calls.push([...options.args]);
        return Promise.resolve(emptyToolResult(options.args, options.name));
      },
    );
    expect(calls.some((args) => args.includes('--fix') || args.includes('fix'))).toBe(false);
  });

  it('runs enabled fixers sequentially before read-only analysis', async () => {
    const cwd = await sharedCleanProject();
    const calls: string[] = [];
    const configs: string[] = [];
    const result = await executeVerify(
      {
        projectRoot: cwd,
        entries: EXECUTE_VERIFY_FIXTURE_ENTRIES,
        skipPresetProjectChecks: true,
        autoFix: { oxlint: true, fallow: true },
      },
      async (options) => {
        if (options.name === 'oxlint') configs.push(configArgOf(options) ?? '');
        calls.push(
          options.name === 'oxlint'
            ? options.args.includes('--fix')
              ? 'oxlint-fix'
              : 'oxlint-check'
            : options.args.includes('fix')
              ? 'fallow-fix'
              : 'fallow-check',
        );
        return Promise.resolve(emptyToolResult(options.args, options.name));
      },
    );
    expect(result.exitCode).toBe(0);
    expect(calls.slice(0, 3)).toEqual(['oxlint-fix', 'fallow-fix', 'fallow-check']);
    expect(calls).toContain('oxlint-check');
    expect(configs).toHaveLength(2);
    for (const path of configs)
      expect(path).toStartWith(join(agentQualityGateHome(), 'cache/oxlint/'));
    expect(configs.map((path) => existsSync(path))).toEqual([false, true]);
  });

  it('applies opt-in Fallow fixes with the real binary', async () => {
    const cwd = await createTypeScriptProject('fallow-fix/src/index.ts');
    const helper = `${cwd}/src/helper.ts`;
    await writeTextFile(
      helper,
      await readTextFile(
        join(import.meta.dir, '../.quality-fixtures/execute-verify/fallow-fix/src/helper.ts'),
      ),
    );
    const result = await executeVerify(
      {
        projectRoot: cwd,
        entries: EXECUTE_VERIFY_FIXTURE_ENTRIES,
        autoFix: { fallow: true },
      },
      onlyFallow,
    );
    expect(result.exitCode).toBe(0);
    expect(await readTextFile(helper)).not.toContain('export const unused');
  });

  it('stops verification when Fallow fix fails', async () => {
    const cwd = await sharedCleanProject();
    const calls: string[] = [];
    const result = await executeVerify(
      {
        projectRoot: cwd,
        entries: EXECUTE_VERIFY_FIXTURE_ENTRIES,
        skipPresetProjectChecks: true,
        autoFix: { fallow: true },
      },
      async (options) => {
        calls.push(options.name);
        return Promise.resolve(
          options.args.includes('fix')
            ? { exitCode: 2, stdout: '', stderr: 'cannot fix' }
            : emptyToolResult(options.args, options.name),
        );
      },
    );
    expect(result.exitCode).toBe(2);
    expect(verifyPresentedText(result)).toContain('cannot fix');
    expect(calls).toEqual(['fallow']);
  });
  it('refreshes both Fallow configs when project ignores change', async () => {
    const projectRoot = await sharedCleanProject();
    const configs: string[] = [];
    for (const dir of ['old-output', 'new-output']) {
      await executeVerify(
        {
          projectRoot,
          entries: EXECUTE_VERIFY_FIXTURE_ENTRIES,
          skipPresetProjectChecks: true,
          ignorePatterns: [dir + '/**'],
          fallowDuplicateIgnores: [dir + '-copies/**'],
        },
        stubVerifyTools({
          fallow: observingToolRun((options) => {
            configs.push(configArgOf(options) ?? '');
          }),
        }),
      );
    }
    const [oldCombined, oldDupes, combined, duplicates] = await Promise.all(
      configs.map(async (path) => readTextFile(path)),
    );
    expect(oldCombined).toContain('old-output/**');
    expect(oldDupes).toContain('old-output-copies/**');
    for (const config of [combined, duplicates]) {
      expect(config).toContain('new-output/**');
      expect(config).not.toContain('old-output');
    }
    expect(combined).not.toContain('new-output-copies/**');
    expect(duplicates).toContain('new-output-copies/**');
  });

  it('does not start oxlint when the cycles gate fails', async () => {
    const cwd = await sharedCleanProject();
    const names: string[] = [];
    const result = await runVerifyWithLauncher(cwd, async (options) => {
      await Promise.resolve();
      names.push(options.name === 'fallow' ? fallowPhase(options.args) : options.name);
      if (options.name === 'fallow') {
        return selfLoopCombinedFailureResult();
      }
      return emptyToolResult(options.args, options.name);
    });
    expectVerifyFailureText(result, 're-export-cycle');

    expect(names).toEqual(['combined']);
  });

  it('shows a fallow boundary failure before a deferred semantic-lint failure', async () => {
    const cwd = await sharedCleanProject();
    const phases: string[] = [];
    const result = await runVerifyWithLauncher(cwd, async (options) => {
      await Promise.resolve();
      recordFallowPhase(phases, options);
      if (options.name === 'oxlint') {
        phases.push('oxlint');
        return oxlintFailureResult(oxlintClassFoundDiagnostic());
      }
      if (options.name === 'fallow' && fallowPhase(options.args) === 'combined') {
        return fallowCombinedFailureResult({
          check: {
            total_issues: 1,
            boundary_violations: [
              { from_path: 'src/index.ts', to_path: 'src/other.ts', line: 1, col: 0 },
            ],
          },
        });
      }
      return emptyToolResult(options.args, 'fallow');
    });
    expectVerifyFailureText(result, 'boundary-violation');
    expect(verifyPresentedText(result)).not.toContain('no-class');
    expect(new Set(phases)).toEqual(new Set(['oxlint', 'combined']));
    expect(phases).toHaveLength(2);
  });

  it('runs all verify phases on the success path', async () => {
    expect(oxlintTypeAwareEnabled(readOxlintConfig(packagedAssetsDirectory()))).toBe(true);
    const cwd = await sharedCleanProject();
    const phases: string[] = [];
    const oxlintCalls: Array<{ config: string; timeoutMs: number | undefined }> = [];
    const result = await runVerifyWithLauncher(
      cwd,
      stubVerifyTools({
        fallow: observingToolRun((options) => {
          phases.push(`fallow:${fallowPhase(options.args)}`);
        }),
        oxlint: observingToolRun((options) => {
          phases.push('oxlint');
          oxlintCalls.push({
            config: configArgOf(options) ?? '',
            timeoutMs: options.timeoutMs,
          });
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(new Set(phases)).toEqual(new Set(['oxlint', 'fallow:combined', 'fallow:dupes']));
    expect(phases).toHaveLength(3);
    expect(oxlintCalls).toHaveLength(1);
    expect(oxlintCalls[0]?.config.endsWith('.syntax.config.ts')).toBe(false);
    expect(oxlintCalls[0]?.timeoutMs).toBe(TYPE_AWARE_OXLINT_TIMEOUT_MS);
  });

  it('includes all rules in both Fallow configs', async () => {
    const cwd = await sharedCleanProject();
    const rulesByPhase: Record<string, FallowRules> = {};
    const result = await runVerifyWithLauncher(
      cwd,
      stubVerifyTools({
        fallow: observingToolRun(async (options) => {
          const phase = fallowPhase(options.args);
          rulesByPhase[phase] = await fallowConfigRules(options.args);
        }),
      }),
    );

    expect(result.exitCode).toBe(0);

    for (const phase of ['combined', 'dupes'] as const) {
      const rules = rulesByPhase[phase];
      expect(rules).toBeDefined();
      if (rules === undefined) {
        continue;
      }
      expect(rules['re-export-cycle']).not.toBe('off');
      expect(rules['boundary-violation']).not.toBe('off');
      expect(rules['unused-exports']).not.toBe('off');
      expect(rules['stale-suppressions']).not.toBe('off');
    }
  });

  it('carries entry and ignore patterns into the shared fallow config', async () => {
    const cwd = await sharedCleanProject();
    let parsedDuringRun: { entry?: unknown; ignorePatterns?: unknown } | undefined;
    const result = await executeVerify(
      {
        projectRoot: cwd,
        entries: EXECUTE_VERIFY_FIXTURE_ENTRIES,
        ignorePatterns: ['migrations/**'],
        skipPresetProjectChecks: true,
      },
      stubVerifyTools({
        fallow: observingToolRun(async (options) => {
          if (fallowPhase(options.args) === 'combined') {
            const configPath = configArgOf(options) ?? '';
            const loaded = await readJsonFile(configPath, v.looseObject({}));
            parsedDuringRun = loaded;
          }
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(parsedDuringRun?.entry).toEqual([...EXECUTE_VERIFY_FIXTURE_ENTRIES]);
    const ignorePatterns = v.safeParse(v.array(v.unknown()), parsedDuringRun?.['ignorePatterns']);
    expect(ignorePatterns.success && ignorePatterns.output.includes('migrations/**')).toBe(true);
  });

  it('hides later-group oxlint findings behind a deferred counter', async () => {
    const cwd = await sharedCleanProject();
    const result = await executeVerifyDatabasePreset(cwd, async (options) => {
      await Promise.resolve();
      if (options.name === 'oxlint') {
        return oxlintFailureResult(
          oxlintJsonDiagnostic({
            message: 'bad DAO usage',
            code: 'database(dao-boundaries)',
            filename: 'src/index.ts',
            line: 1,
          }),
          oxlintClassFoundDiagnostic(2),
          oxlintClassFoundDiagnostic(3),
        );
      }
      return emptyToolResult(options.args, options.name);
    });
    expectVerifyFailureText(result, 'dao-boundaries');
    expect(verifyPresentedText(result)).not.toContain('no-class');
    expect(result.deferredCount).toBe(2);
  });

  it('shows unfiltered output when oxlint crashes without issue lines', async () => {
    const cwd = await sharedCleanProject();
    const result = await runVerifyWithLauncher(cwd, async (options) => {
      await Promise.resolve();
      if (options.name === 'oxlint') {
        return oxlintStderrResult(70, 'internal oxlint panic\n');
      }
      return emptyToolResult(options.args, options.name);
    });
    expect(result.exitCode).toBe(70);
    expect(result.failures?.[0]?.message ?? result.opaqueText ?? '').toContain(
      'internal oxlint panic',
    );
    expect(result.deferredCount ?? 0).toBe(0);
  });
});
