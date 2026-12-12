import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { readRuleFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { noInlineMultilineTestDataBench } from './bench.ts';
describe('no-inline-multiline-test-data reports', () => {
  it('reports once per newline join on hot-test-data', () => {
    const result = replayCreateOnceRule({
      ruleId: noInlineMultilineTestDataBench.ruleId,
      rule: noInlineMultilineTestDataBench.rule,
      cases: noInlineMultilineTestDataBench.cases,
    });
    const reports = result.cases[0]?.reports ?? [];
    expect(reports.length).toBe(120);
    expect(reports.every((report) => report.messageId === 'inlineData')).toBe(true);
  });

  it('applies test directory overrides when the options change', () => {
    const file = {
      cwd: '/bench',
      filename: '/bench/checks/sample.ts',
      code: readRuleFixture(import.meta.dir, 'static-concat.txt'),
    };
    const result = replayCreateOnceRule({
      ruleId: noInlineMultilineTestDataBench.ruleId,
      rule: noInlineMultilineTestDataBench.rule,
      cases: [
        { ...file, name: 'configured', options: [{ testDirectories: ['checks'] }] },
        { ...file, name: 'other', options: [{ testDirectories: ['specs'] }] },
      ],
    });
    expect(result.cases[0]?.reports.map((report) => report.messageId)).toEqual(['inlineData']);
    expect(result.cases[1]?.reports).toEqual([]);
  });

  it('reports the outer static concatenation once', () => {
    const result = replayCreateOnceRule({
      ruleId: noInlineMultilineTestDataBench.ruleId,
      rule: noInlineMultilineTestDataBench.rule,
      cases: [
        {
          name: 'static-concat',
          filename: '/bench/tests/static-concat.test.ts',
          code: readRuleFixture(import.meta.dir, 'static-concat.txt'),
        },
      ],
    });
    expect(result.cases[0]?.reports.length).toBe(1);
    expect(result.cases[0]?.reports[0]?.messageId).toBe('inlineData');
  });

  it('still reports a multiline literal inside a non-static join', () => {
    const result = replayCreateOnceRule({
      ruleId: noInlineMultilineTestDataBench.ruleId,
      rule: noInlineMultilineTestDataBench.rule,
      cases: [
        {
          name: 'dynamic-join',
          filename: '/bench/tests/dynamic-join.test.ts',
          code: readRuleFixture(import.meta.dir, 'dynamic-join.txt'),
        },
      ],
    });
    expect(result.cases[0]?.reports.length).toBe(1);
    expect(result.cases[0]?.reports[0]?.messageId).toBe('inlineData');
  });

  it('ignores single-line string data', () => {
    const result = replayCreateOnceRule({
      ruleId: noInlineMultilineTestDataBench.ruleId,
      rule: noInlineMultilineTestDataBench.rule,
      cases: [
        {
          name: 'one-line',
          filename: '/bench/tests/one-line.test.ts',
          code: readRuleFixture(import.meta.dir, 'one-line.txt'),
        },
      ],
    });
    expect(result.cases[0]?.reports).toEqual([]);
  });
});
