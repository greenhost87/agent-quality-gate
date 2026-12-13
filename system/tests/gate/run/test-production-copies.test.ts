import { rejects } from 'node:assert/strict';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import type { CombinedDupesSection } from '#system/gate/run/fallow/json-schemas.ts';
import type { CheckResult } from '#system/gate/run/check-result.ts';
import type { ToolRunResult } from '#system/gate/run/execute-verify.ts';
import { checkTestClones } from '#system/gate/run/test-production-copies.ts';
import { formatVerifyResultDiagnostics } from '#system/gate/quality-gate-run/format-diagnostics.ts';

const fixtureRoot = join(
  import.meta.dir,
  '../../../../system/tests/gate/.quality-fixtures/test-production-copies',
);

function expectNoDiagnostics(result: CheckResult): void {
  expect(result.exitCode).toBe(0);
  expect(result.diagnostics).toEqual([]);
}

function instance(file: string, start_line: number, end_line: number) {
  return { file, start_line, end_line };
}

function run(
  ...groups: Array<Array<{ file: string; start_line: number; end_line: number }>>
): ToolRunResult {
  const dupes: CombinedDupesSection = {
    clone_groups: groups.map((instances) => ({ instances })),
  };
  return {
    exitCode: 0,
    stdout: JSON.stringify({ kind: 'combined', dupes }),
    stderr: '',
  };
}

test('production/test clones fail this check', async () => {
  const result = await checkTestClones(
    fixtureRoot,
    run([instance('src/price.ts', 1, 10), instance('tests/price.test.ts', 3, 12)]),
  );
  expect(result.exitCode).toBe(1);
  const text = formatVerifyResultDiagnostics(result);
  expect(text).toContain('test-production-copy');
  expect(text).toContain('tests/price.test.ts');
  expect(text).toContain('src/price.ts');
});

test('test-to-test duplication alone does not fail this check', async () => {
  const result = await checkTestClones(
    fixtureRoot,
    run([
      { file: 'tests/price.test.ts', start_line: 1, end_line: 10 },
      { file: 'tests/second.test.ts', start_line: 2, end_line: 11 },
    ]),
  );
  expectNoDiagnostics(result);
});

test('production-only duplication is left to existing hygiene', async () => {
  const result = await checkTestClones(
    fixtureRoot,
    run([
      { file: 'src/price.ts', start_line: 1, end_line: 10 },
      { file: 'src/second.ts', start_line: 4, end_line: 13 },
    ]),
  );
  expect(result.exitCode).toBe(0);
});

test('projects without test files skip this check', async () => {
  const root = join(fixtureRoot, 'src');
  const result = await checkTestClones(
    root,
    run([instance('src/price.ts', 1, 10), instance('tests/helper.ts', 3, 12)]),
  );
  expectNoDiagnostics(result);
});

test('malformed analyzer output is an infrastructure failure, not a pass', async () => {
  await rejects(
    checkTestClones(fixtureRoot, { exitCode: 0, stdout: '{}', stderr: '' }),
    /invalid dupes section/,
  );
});
