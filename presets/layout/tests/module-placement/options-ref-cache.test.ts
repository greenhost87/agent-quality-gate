import { describe, expect, it } from 'bun:test';
import plugin from 'agent-quality-gate/internal/presets/layout/oxlint/module-placement.ts';
import { createBenchRuleContext, requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { join } from 'node:path';

import { createOptionsRefCache } from 'agent-quality-gate/shared/oxlint';

const PROJECT_ROOT = '/workspace/project';

type PlacementOptions = Array<{
  directories: string[];
  rootExceptions: Record<string, string[]>;
  forbidConcernPrefix: string[];
  maxDepth: Record<string, number>;
}>;

describe('module-placement options ref cache integration', () => {
  it('accepts stable and changing options refs without throwing or leaking skip state', () => {
    const rule = plugin.rules['module-placement'];
    const optionsA: PlacementOptions = [
      {
        directories: ['app/app'],
        rootExceptions: {},
        forbidConcernPrefix: [],
        maxDepth: { 'app/app': 2 },
      },
    ];
    const optionsB: PlacementOptions = [
      {
        directories: ['app/components/ui'],
        rootExceptions: {},
        forbidConcernPrefix: [],
        maxDepth: { 'app/components/ui': 2 },
      },
    ];

    const context = createBenchRuleContext('module-placement/module-placement');
    const ctx = context.state;
    ctx.filename = join(PROJECT_ROOT, 'app/app/x.ts');
    ctx.cwd = PROJECT_ROOT;
    ctx.options = optionsA;
    const visitors = requireCreateOnceRule(rule)(context);
    for (let i = 0; i < 20; i++) {
      ctx.options = optionsA;
      expect(visitors.before?.()).toBeUndefined();
    }
    for (let i = 0; i < 5; i++) {
      ctx.options = optionsB;
      expect(visitors.before?.()).toBeUndefined();
    }
    ctx.options = optionsA;
    expect(visitors.before?.()).toBeUndefined();

    ctx.options = [{ directories: [] }];
    expect(visitors.before?.()).toBe(false);

    let parseCalls = 0;
    const cache = createOptionsRefCache((options: PlacementOptions) => {
      parseCalls += 1;
      return options[0]?.directories ?? [];
    });
    expect(cache.get(optionsA)).toEqual(['app/app']);
    expect(cache.get(optionsA)).toEqual(['app/app']);
    expect(cache.get(optionsB)).toEqual(['app/components/ui']);
    expect(parseCalls).toBe(2);
  });
});
