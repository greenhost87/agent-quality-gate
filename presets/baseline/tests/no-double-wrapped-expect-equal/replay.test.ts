import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';
import { readRuleFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { noDoubleWrappedExpectEqualBench } from './bench.ts';
describe('no-double-wrapped-expect-equal visitors', () => {
  itRegistersTypedVisitors(noDoubleWrappedExpectEqualBench, ['CallExpression']);
});

describe('no-double-wrapped-expect-equal reports', () => {
  itReports(
    'reports once per double-wrapped toEqual on hot-double-wraps',
    noDoubleWrappedExpectEqualBench,
    'doubleWrapped',
    HOT,
  );

  it('rejects the same helper on both sides and the same member call', () => {
    const result = replayCreateOnceRule({
      ...noDoubleWrappedExpectEqualBench,
      cases: [
        {
          name: 'double-wrap',
          filename: '/bench/double-wrap.test.ts',
          code: readRuleFixture(import.meta.dir, 'double-wrap.txt'),
        },
        {
          name: 'member-wrap',
          filename: '/bench/member-wrap.test.ts',
          code: readRuleFixture(import.meta.dir, 'member-wrap.txt'),
        },
      ],
    });
    const reports = result.cases[1]?.reports ?? [];
    expect((result.cases[0]?.reports ?? []).length).toBe(2);
    expect(reports.length).toBe(1);
    expect(reports.every((report) => report.messageId === 'doubleWrapped')).toBe(true);
  });

  itReplays('allows one-sided normalization', noDoubleWrappedExpectEqualBench, [
    {
      name: 'one-sided',
      filename: '/bench/one-sided.test.ts',
      code: readRuleFixture(import.meta.dir, 'one-sided.txt'),
    },
  ]);
});
