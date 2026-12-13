import {
  itReports,
  itScansFile,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { createBenchRuleContext } from 'agent-quality-gate/testing/oxlint';
import { requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';

import { scriptsBoundariesBench } from './bench.ts';

describe('scripts-boundaries before skip', () => {
  itScansFile('does not skip app files; visitors scan imports', scriptsBoundariesBench, {
    filename: '/bench/app/load.ts',
    cwd: '/bench',
  });

  it('skips files under scripts/', () => {
    const createOnce = requireCreateOnceRule(scriptsBoundariesBench.rule);
    const context = createBenchRuleContext(scriptsBoundariesBench.ruleId);
    context.state.filename = '/bench/scripts/load-config.ts';
    context.state.cwd = '/bench';
    context.state.options = [{ scriptDirectories: ['scripts'] }];
    const visitors = createOnce(context);
    expect(visitors.before?.()).toBe(false);
  });
});

describe('scripts-boundaries reports', () => {
  itReports('reports once per hot scripts import', scriptsBoundariesBench, 'scriptsImport', HOT);
});
