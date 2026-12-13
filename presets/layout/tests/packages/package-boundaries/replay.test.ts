import { HOT } from 'agent-quality-gate/testing/oxlint';
import {
  itReports,
  itReplays,
  contextWithoutAst,
  itSkipsFile,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';

import { packageBoundariesBench } from './bench.ts';

describe('package-boundaries', () => {
  it('replays createOnce bench cases without throwing', () => {
    const result = replayCreateOnceRule(packageBoundariesBench);
    expect(result.cases.length).toBe(1);
    expect(result.cases[0]?.reports).toBeArray();
  });
});

describe('package-boundaries before skip', () => {
  it('skips the AST for tests without dependency or private package restrictions', () => {
    const context = contextWithoutAst(packageBoundariesBench.ruleId);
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

    const visitors = requireCreateOnceRule(packageBoundariesBench.rule)(context);
    expect(visitors.before?.()).toBe(false);
  });

  itSkipsFile(
    'runs the scan in before and skips the visitor walk',
    packageBoundariesBench,
    '/bench/orders/service.ts',
    [{ declaredDependencies: { orders: ['system'] } }],
    '/bench',
  );
});

describe('package-boundaries reports', () => {
  itReplays(
    'checks private packages in tests and resolves escaped re-exports',
    packageBoundariesBench,
    [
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
    [['privatePackage']],
  );

  itReports(
    'reports once per forbidden package import on hot-cross-package',
    packageBoundariesBench,
    'dependency',
    HOT,
  );
});
