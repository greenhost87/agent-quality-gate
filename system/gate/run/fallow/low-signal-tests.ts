import * as v from 'valibot';
import { verifyTestFallowConfigPathForProject } from '#system/config/project-artifacts.js';
import { writeCachedConfig } from '#system/config/verify-config-files/config-cache.js';
import {
  checkResultFromDiagnostics,
  failedCheckResult,
  type CheckResult,
} from '../check-result.js';
import type { ToolRunner } from '../execute-verify.js';
import { testFileGlobs } from '../test-file-path.js';
import { parseFallowStdout } from './json-diagnostics.js';
import { FallowLineSchema } from './source-location.js';
import { fallowToolRun } from './tool-run.js';

const Report = v.pipe(
  v.object({
    kind: v.literal('dead-code'),
    total_issues: v.number(),
    low_signal_tests: v.optional(
      v.array(
        v.object({
          path: v.string(),
          line: FallowLineSchema,
          col: v.number(),
          category: v.string(),
          evidence: v.string(),
        }),
      ),
      [],
    ),
  }),
  v.check((report) => report.total_issues === report.low_signal_tests.length),
);

export async function checkLowSignalTests(
  run: ToolRunner,
  projectRoot: string,
  ignorePatterns: readonly string[],
  directories: readonly string[] = [],
): Promise<CheckResult> {
  // Fallow needs test entry points even when package.json has no runner dependency.
  const config = {
    ignorePatterns,
    framework: [
      {
        name: 'aqg-tests',
        detection: { type: 'fileExists', pattern: '**/*' },
        entryPointRole: 'test',
        entryPoints: testFileGlobs(directories).files,
      },
    ],
  };
  const path = await writeCachedConfig(
    verifyTestFallowConfigPathForProject(projectRoot),
    config,
    () => JSON.stringify(config),
  );
  const raw = await run(
    fallowToolRun(
      projectRoot,
      path,
      ['dead-code', '--low-signal-tests', '--no-production'],
      'json',
    ),
  );
  const parsed = parseFallowStdout(raw);
  if ('failure' in parsed) return parsed.failure;
  const report = v.safeParse(Report, parsed.output);
  if (!report.success || raw.exitCode !== 0) {
    return failedCheckResult(raw.exitCode || 1, 'Invalid Fallow low-signal test report', raw);
  }
  return checkResultFromDiagnostics(
    report.output.low_signal_tests.map((item) => ({
      source: 'fallow',
      ruleId: 'fallow/low-signal-test',
      severity: 'warning',
      location: { path: item.path, line: item.line, column: item.col + 1 },
      message: item.category + ' (' + item.evidence + ')',
    })),
    { exitCode: 0 },
  );
}
