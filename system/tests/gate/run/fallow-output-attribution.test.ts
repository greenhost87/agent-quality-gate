import { expect, test } from 'bun:test';
import structural from './fixtures/fallow-structural-findings.json' with { type: 'json' };

import { checkResultFromFallowCombinedHygieneToolRun } from '#system/gate/run/fallow/json-diagnostics.ts';
import type { ToolRunResult } from '#system/gate/run/execute-verify.ts';

function combinedRun(check: Record<string, unknown>): ToolRunResult {
  return {
    exitCode: 0,
    stdout: JSON.stringify({
      kind: 'combined',
      check,
      dupes: { clone_groups: [] },
      health: { findings: [] },
    }),
    stderr: '',
  };
}

test('hygiene fails closed when issue totals only have unrecognized findings', () => {
  const result = checkResultFromFallowCombinedHygieneToolRun(
    combinedRun({ total_issues: 2, custom_policy_findings: [{}, {}] }),
  );
  expect(result.exitCode).toBe(1);
  expect(result.failures?.[0]?.message ?? '').toContain(
    'total_issues without recognizable findings',
  );
});

test('structural findings count toward total_issues and stay in the UI group', () => {
  for (const key of ['prop_drilling_chains', 'thin_wrappers', 'duplicate_prop_shapes'] as const) {
    const result = checkResultFromFallowCombinedHygieneToolRun(
      combinedRun({ total_issues: 1, [key]: structural[key] }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.diagnostics).toEqual([]);
    expect(result.failures).toBeUndefined();
  }
});

test('manifest-declared external finding keys attribute their issue totals', () => {
  const attributed = checkResultFromFallowCombinedHygieneToolRun(
    combinedRun({ total_issues: 2, custom_policy_findings: [{}, {}] }),
    ['custom_policy_findings'],
  );
  expect(attributed.exitCode).toBe(0);
  expect(attributed.failures).toBeUndefined();
});

test('hygiene reports unattributed totals and accepts a clean total', () => {
  const unattributed = checkResultFromFallowCombinedHygieneToolRun(
    combinedRun({ total_issues: 1 }),
  );
  expect(unattributed.exitCode).toBe(1);
  expect(unattributed.failures?.[0]?.message ?? '').toContain(
    'total_issues without recognizable findings',
  );
  const clean = checkResultFromFallowCombinedHygieneToolRun(combinedRun({ total_issues: 0 }));
  expect(clean.exitCode).toBe(0);
});

test('unlisted binaries keep their primary and related usage sites', () => {
  const result = checkResultFromFallowCombinedHygieneToolRun(
    combinedRun({
      total_issues: 1,
      unlisted_binaries: [
        {
          binary_name: 'obscura',
          used_in: [
            { path: 'install.ts', line: 110, col: 26 },
            { path: 'scripts/build.ts', line: 7, col: 3 },
          ],
        },
      ],
    }),
  );
  expect(result.exitCode).toBe(1);
  expect(result.failures).toBeUndefined();
  expect(result.diagnostics).toMatchObject([
    {
      ruleId: 'unlisted-binary',
      message: 'obscura',
      location: { path: 'install.ts', line: 110, column: 26 },
      related: [{ path: 'scripts/build.ts', line: 7, column: 3, role: 'usage-site' }],
    },
  ]);
});
