import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { createBenchRuleContext } from 'agent-quality-gate/testing/oxlint';
import { requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noRawJsonParseBench } from './bench.ts';

describe('no-raw-json-parse before skip', () => {
  it('skips tests/ and source without JSON markers', () => {
    const createOnce = requireCreateOnceRule(noRawJsonParseBench.rule);
    const context = createBenchRuleContext(noRawJsonParseBench.ruleId);
    context.state.filename = '/bench/tests/utils.ts';
    const visitors = createOnce(context);
    expect(visitors.before?.()).toBe(false);
  });

  it('skips serialization but keeps escaped parse calls in the same rule instance', () => {
    const context = createBenchRuleContext(noRawJsonParseBench.ruleId);
    const visitors = requireCreateOnceRule(noRawJsonParseBench.rule)(context);
    context.state.code = 'JSON.stringify(data);';
    expect(visitors.before?.()).toBe(false);
    context.state.code = 'JSON.p\\u0061rse(input);';
    expect(visitors.before?.()).toBeUndefined();
  });

  it('does not skip when scanning via visitors', () => {
    const createOnce = requireCreateOnceRule(noRawJsonParseBench.rule);
    const context = createBenchRuleContext(noRawJsonParseBench.ruleId);
    context.state.filename = '/bench/utils.ts';
    context.state.code = 'JSON.parse("{}");\n';
    const visitors = createOnce(context);
    expect(visitors.before?.()).toBeUndefined();
  });
});

describe('no-raw-json-parse reports', () => {
  it('reports once per hot JSON.parse call', () => {
    const result = replayCreateOnceRule({
      ruleId: noRawJsonParseBench.ruleId,
      rule: noRawJsonParseBench.rule,
      cases: noRawJsonParseBench.cases,
    });
    const reports = result.cases[0]?.reports ?? [];
    expect(reports.length).toBe(HOT);
    expect(reports.every((report) => report.messageId === 'jsonParse')).toBe(true);
  });
});
