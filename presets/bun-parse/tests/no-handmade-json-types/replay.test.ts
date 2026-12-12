import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';
import { astIndexBuildStats, resetAstIndexBuildCount } from 'agent-quality-gate/shared/oxlint';

import { noHandmadeJsonTypesBench } from './bench.ts';

const bunValibotFixture = readFileSync(
  resolve(
    import.meta.dir,
    '../../.quality-fixtures/no-handmade-json-types/valid/bun-valibot/schema.ts',
  ),
  'utf8',
);

describe('no-handmade-json-types reports', () => {
  it('reports each recursive JSON type once', () => {
    const result = replayCreateOnceRule({
      ruleId: noHandmadeJsonTypesBench.ruleId,
      rule: noHandmadeJsonTypesBench.rule,
      cases: [noHandmadeJsonTypesBench.cases[0]],
    });
    const reports = result.cases[0]?.reports ?? [];
    // TreeValue + TreeObject per hot item; no-typeof-object owns the guard.
    expect(reports.length).toBe(HOT * 2);
    const typeReports = reports.filter((report) => report.messageId === 'handmadeType');
    expect(typeReports.length).toBe(HOT * 2);
  });

  it('reports aliased records and exported returns without indexing the whole program', () => {
    const records = noHandmadeJsonTypesBench.cases[1];
    resetAstIndexBuildCount();
    const result = replayCreateOnceRule({ ...noHandmadeJsonTypesBench, cases: [records] });
    const names = result.cases[0].reports.map(({ node }) =>
      node == null ? undefined : records.code.slice(...node.range),
    );
    expect(names).toEqual([
      ...Array.from({ length: HOT }, (_, index) => `Schema${index}`),
      ...Array.from({ length: HOT }, (_, index) => `read${index}`),
    ]);
    expect(astIndexBuildStats().builds).toBe(0);
  });

  it('allows Bun + valibot InferOutput without handmade JSON types', () => {
    const result = replayCreateOnceRule({
      ruleId: noHandmadeJsonTypesBench.ruleId,
      rule: noHandmadeJsonTypesBench.rule,
      cases: [
        {
          name: 'bun-valibot',
          filename: '/bench/system/config/schema.ts',
          cwd: '/bench',
          code: bunValibotFixture,
        },
      ],
    });
    expect(result.cases[0]?.reports).toEqual([]);
  });
});
