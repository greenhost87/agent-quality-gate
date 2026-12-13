import { expect, it } from 'bun:test';
import type { Options } from '@oxlint/plugins';

import type { BenchCaseInput, BenchCreateOnceRuleInput } from 'agent-quality-gate/testing/oxlint';
import { createBenchRuleContext, replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';

/** Assert O1 visitor keys and that the empty-Program force pattern is gone. */
export function itRegistersTypedVisitors(
  { rule, ruleId }: BenchCreateOnceRuleInput,
  expectedKeys: readonly string[],
  options: Options = [],
): void {
  it('registers typed visitors without empty Program force', () => {
    const context = createBenchRuleContext(ruleId);
    context.state.options = options;
    const visitors = requireCreateOnceRule(rule)(context);
    for (const key of expectedKeys) {
      expect(typeof Reflect.get(visitors, key)).toBe('function');
    }
    if (!expectedKeys.includes('Program')) {
      expect(visitors.Program).toBeUndefined();
    }
  });
}

export function itReports(
  title: string,
  bench: BenchCreateOnceRuleInput,
  messageId: string | string[],
  count: number,
  index = 0,
): void {
  it(title, () => {
    const reports = replayCreateOnceRule(bench).cases.at(index)?.reports;
    if (!reports) throw new Error(`Missing replay case ${index} for ${bench.ruleId}`);
    const ids = typeof messageId === 'string' ? [messageId] : messageId;
    expect(reports).toHaveLength(count * ids.length);
    for (const id of ids)
      expect(reports.filter((report) => report.messageId === id)).toHaveLength(count);
  });
}

export function itSkipsFile(
  title: string,
  bench: BenchCreateOnceRuleInput,
  filename: string,
  options: Options = [],
  cwd?: string,
): void {
  it(title, () => {
    const context = createBenchRuleContext(bench.ruleId);
    context.state.filename = filename;
    if (cwd) context.state.cwd = cwd;
    context.state.options = options;
    const visitors = requireCreateOnceRule(bench.rule)(context);
    expect(visitors.before?.()).toBe(false);
    expect(context.state.reports).toEqual([]);
  });
}

export function itReplays(
  title: string,
  bench: BenchCreateOnceRuleInput,
  cases: BenchCaseInput[],
  expected?: string[][],
): void {
  it(title, () => {
    const result = replayCreateOnceRule({ ...bench, cases });
    expect(result.cases.map((item) => item.reports.map((report) => report.messageId))).toEqual(
      expected ?? cases.map(() => []),
    );
  });
}

export function itScansFile(
  title: string,
  bench: BenchCreateOnceRuleInput,
  file: { filename: string; code?: string; cwd?: string },
): void {
  it(title, () => {
    const context = createBenchRuleContext(bench.ruleId);
    Object.assign(context.state, file);
    const visitors = requireCreateOnceRule(bench.rule)(context);
    expect(visitors.before?.()).toBeUndefined();
  });
}

export function contextWithoutAst(ruleId: string) {
  const context = createBenchRuleContext(ruleId);
  Object.defineProperty(context.sourceCode, 'ast', {
    get() {
      throw new Error('Unexpected AST access');
    },
  });
  return context;
}
