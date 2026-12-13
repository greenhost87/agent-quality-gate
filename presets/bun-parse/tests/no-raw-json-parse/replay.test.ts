import {
  itReports,
  itScansFile,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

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

  itScansFile('does not skip when scanning via visitors', noRawJsonParseBench, {
    filename: '/bench/utils.ts',
    code: 'JSON.parse("{}");\n',
  });
});

describe('no-raw-json-parse reports', () => {
  itReports('reports once per hot JSON.parse call', noRawJsonParseBench, 'jsonParse', HOT);
});
