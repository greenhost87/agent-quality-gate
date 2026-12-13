import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { parseOxlintJsonOutput } from '#system/gate/run/oxlint/json.js';
import { lintToolPath } from '#system/gate/run/verify-tool-run.js';
import { SHIPPED_PRESET_NAMES } from '#system/presets/preset-catalog.js';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';
import { ROOT_TEST_PATHS } from '../self-test/self-test.js';

import type { StreamResult } from '#system/gate/public-verify/verify-streams.js';

export async function lintTests() {
  const sources = SHIPPED_PRESET_NAMES.map((name) => join('presets', name, 'tests')).filter(
    (path) => existsSync(path),
  );
  const result = await runCapturedProcess({
    command: process.execPath,
    args: [
      lintToolPath('oxlint'),
      '--config',
      'presets/test-quality/oxlint.self.config.ts',
      '--format',
      'json',
      '--ignore-pattern',
      '**/.quality-fixtures/**',
      ...new Set([
        ...ROOT_TEST_PATHS.map((path) => path.replace(/^\.\//u, '')),
        'presets/_shared/tests',
        ...sources,
      ]),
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
  }));
}

export async function verifyTestQuality(): Promise<StreamResult> {
  const failures: string[] = [];
  for (const item of await lintTests()) {
    failures.push(item.file + ':' + String(item.line) + ' ' + item.rule + ' ' + item.message);
  }
  return failures.length
    ? { exitCode: 1, stdout: '', stderr: failures.join('\n') + '\n' }
    : { exitCode: 0, stdout: 'verify: ok test quality\n', stderr: '' };
}
