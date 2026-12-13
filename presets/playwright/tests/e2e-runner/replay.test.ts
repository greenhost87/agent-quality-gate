import {
  itRegistersTypedVisitors,
  itSkipsFile,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';

import { e2eRunnerBench } from './bench.ts';

describe('e2e-runner visitors', () => {
  itRegistersTypedVisitors(e2eRunnerBench, [
    'Program',
    'ImportDeclaration',
    'CallExpression',
    'MemberExpression',
  ]);

  itSkipsFile('skips non-e2e files without scanning', e2eRunnerBench, '/bench/src/app.ts');
});

describe('e2e-runner reports', () => {
  itReports(
    'reports bun:test and launch violations on hot-bun-test-and-launch',
    e2eRunnerBench,
    ['bunTest', 'launch'],
    HOT,
  );

  it('reports configured process-runner imports', () => {
    const result = replayCreateOnceRule({
      ...e2eRunnerBench,
      cases: [
        {
          name: 'configured-process-runner',
          filename: '/bench/specs/browser/app.pw.ts',
          cwd: '/bench',
          options: [{ e2eDirectory: 'specs/browser', processRunnerImports: ['execa'] }],
          code: "import { execa } from 'execa'; void execa;",
        },
      ],
    });
    expect(result.cases[0]?.reports[0]?.messageId).toBe('spawn');
  });

  it('reports invalid e2e filenames', () => {
    const result = replayCreateOnceRule({
      ...e2eRunnerBench,
      cases: [
        {
          name: 'bad-filename',
          filename: '/bench/web/e2e/visualizer.test.ts',
          cwd: '/bench',
          options: [{ e2eDirectory: 'web/e2e' }],
          code: 'export const ok = true;\n',
        },
      ],
    });
    const reports = result.cases[0]?.reports ?? [];
    const report = reports.find((item) => item.messageId === 'filename');
    expect(report?.data).toEqual({ directory: 'web/e2e' });
  });
});
