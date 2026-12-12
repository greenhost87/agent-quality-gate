import { describe, expect, it } from 'bun:test';

import { createBenchRuleContext } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';
import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';

import { packageBoundariesBench } from './bench.ts';

describe('package-boundaries', () => {
  it('replays createOnce bench cases without throwing', () => {
    const result = replayCreateOnceRule({
      ruleId: packageBoundariesBench.ruleId,
      rule: packageBoundariesBench.rule,
      cases: packageBoundariesBench.cases,
    });
    expect(result.cases.length).toBe(1);
    expect(Array.isArray(result.cases[0]?.reports)).toBe(true);
  });
});

describe('package-boundaries before skip', () => {
  it('skips the AST for tests without dependency or private package restrictions', () => {
    const context = createBenchRuleContext(packageBoundariesBench.ruleId);
    context.state.filename = '/bench/tests/orders.ts';
    context.state.code = "import '@/app/orders';";
    context.state.options = [
      {
        nonProductionDirectories: ['tests'],
        testDirectories: ['tests'],
        privatePackages: ['app'],
        testImportablePrivatePackages: ['app'],
      },
    ];
    Object.defineProperty(context.sourceCode, 'ast', {
      get() {
        throw new Error('Unexpected AST access');
      },
    });
    const visitors = requireCreateOnceRule(packageBoundariesBench.rule)(context);
    expect(visitors.before?.()).toBe(false);
  });

  it('runs the scan in before and skips the visitor walk', () => {
    const createOnce = requireCreateOnceRule(packageBoundariesBench.rule);
    const context = createBenchRuleContext(packageBoundariesBench.ruleId);
    context.state.filename = '/bench/orders/service.ts';
    context.state.cwd = '/bench';
    context.state.options = [{ declaredDependencies: { orders: ['system'] } }];
    const visitors = createOnce(context);
    expect(visitors.before?.()).toBe(false);
  });
});

describe('package-boundaries reports', () => {
  it('checks private packages in tests and resolves escaped re-exports', () => {
    const result = replayCreateOnceRule({
      ruleId: packageBoundariesBench.ruleId,
      rule: packageBoundariesBench.rule,
      cases: [
        {
          name: 'restricted-test',
          filename: '/bench/tests/orders.ts',
          cwd: '/bench',
          options: [
            {
              nonProductionDirectories: ['tests'],
              testDirectories: ['tests'],
              privatePackages: ['app', 'billing'],
              testImportablePrivatePackages: ['app'],
            },
          ],
          code: "export * from '\\x40/billing/orders';",
        },
      ],
    });
    expect(result.cases[0]?.reports.map((report) => report.messageId)).toEqual(['privatePackage']);
  });

  it('reports once per forbidden package import on hot-cross-package', () => {
    const result = replayCreateOnceRule({
      ruleId: packageBoundariesBench.ruleId,
      rule: packageBoundariesBench.rule,
      cases: packageBoundariesBench.cases,
    });
    const reports = result.cases[0]?.reports ?? [];
    expect(reports.length).toBe(HOT);
    expect(reports.every((report) => report.messageId === 'dependency')).toBe(true);
  });
});
