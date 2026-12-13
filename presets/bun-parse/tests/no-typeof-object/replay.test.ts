import { itScansFile } from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noTypeofObjectBench } from './bench.ts';

describe('no-typeof-object before scan', () => {
  itScansFile('scans files under tests/', noTypeofObjectBench, {
    filename: '/bench/tests/utils.ts',
    code: 'typeof value === "object";\n',
  });
});

describe('no-typeof-object reports', () => {
  it('reports each plain-object recipe once', () => {
    const result = replayCreateOnceRule(noTypeofObjectBench);
    const reports = result.cases[0]?.reports ?? [];
    expect(reports.length).toBe(HOT);
    expect(reports.filter((report) => report.messageId === 'plainObjectRecipe')).toHaveLength(HOT);
  });
});
