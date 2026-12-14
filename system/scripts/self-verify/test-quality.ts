import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { checkLowSignalTests } from '#system/gate/run/fallow/low-signal-tests.js';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.js';
import { parseOxlintJsonOutput } from '#system/gate/run/oxlint/json.js';
import { lintToolPath } from '#system/gate/run/verify-tool-run.js';
import { SHIPPED_PRESET_NAMES } from '#system/presets/preset-catalog.js';
import { ROOT_TEST_PATHS } from '../self-test/self-test.js';

import type { StreamResult } from '#system/gate/public-verify/verify-streams.js';

const ignores = ['**/.quality-fixtures/**'];

async function runTestOxlint(paths: string[]) {
  const result = await runNodeProcess({
    name: 'oxlint',
    failurePrefix: 'Cannot inspect repository tests with ',
    args: [
      lintToolPath('oxlint'),
      '--config',
      'presets/test-quality/oxlint.self.config.ts',
      '--format',
      'json',
      ...ignores.flatMap((pattern) => ['--ignore-pattern', pattern]),
      ...paths,
    ],
    cwd: process.cwd(),
  });
  const parsed = parseOxlintJsonOutput(result.stdout);
  if (
    !parsed.ok ||
    !parsed.output.number_of_files ||
    result.exitCode !== (parsed.output.diagnostics.length ? 1 : 0)
  )
    throw new Error('Cannot inspect repository tests. ' + result.stderr);
  return parsed.output.diagnostics.map((item) => ({
    file: item.filename ?? 'unknown',
    line: item.labels?.[0]?.span.line,
    rule: item.code ?? 'oxlint',
    message: item.message,
    severity: 'error',
  }));
}

export function presetTestPaths(name: string, scope: 'lint' | 'profile'): string[] {
  if (name !== 'database') return ['tests'];
  // Profiling runs the unit suite, excluding the PostgreSQL Testcontainers entry points.
  return [scope === 'profile' ? 'tests/system' : 'tests', 'sqlite/tests'];
}

export async function lintTests() {
  const sources = SHIPPED_PRESET_NAMES.flatMap((name) =>
    presetTestPaths(name, 'lint').map((path) => join('presets', name, path)),
  ).filter((path) => existsSync(path));
  const paths = [
    ...new Set([
      ...ROOT_TEST_PATHS.map((path) => path.replace(/^\.\//u, '')),
      'presets/_shared/tests',
      ...sources,
    ]),
  ];
  const [diagnostics, fallow] = await Promise.all([
    runTestOxlint(paths),
    checkLowSignalTests(runNodeProcess, process.cwd(), ignores),
  ]);
  if (fallow.exitCode !== 0)
    throw new Error(fallow.failures?.[0]?.message ?? 'Cannot inspect tests with Fallow');
  const roots = paths.map((path) => path + '/');
  for (const diagnostic of fallow.diagnostics) {
    const file = diagnostic.location?.path;
    if (file && roots.some((root) => file.startsWith(root))) {
      diagnostics.push({
        file,
        line: diagnostic.location?.line,
        rule: diagnostic.ruleId ?? 'fallow',
        message: diagnostic.message,
        severity: diagnostic.severity,
      });
    }
  }
  return diagnostics;
}

export async function verifyTestQuality(): Promise<StreamResult> {
  const failures: string[] = [];
  const warnings: string[] = [];
  for (const item of await lintTests()) {
    const messages = item.severity === 'warning' ? warnings : failures;
    messages.push(item.file + ':' + String(item.line) + ' ' + item.rule + ' ' + item.message);
  }
  const stdout = warnings.map((warning) => 'warning ' + warning + '\n').join('');
  return failures.length
    ? { exitCode: 1, stdout, stderr: failures.join('\n') + '\n' }
    : { exitCode: 0, stdout: stdout + 'verify: ok test quality\n', stderr: '' };
}
