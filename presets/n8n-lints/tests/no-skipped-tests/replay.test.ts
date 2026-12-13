import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noSkippedTestsBench } from './bench.ts';

describe('no-skipped-tests visitors', () => {
  itRegistersTypedVisitors(noSkippedTestsBench, ['MemberExpression', 'CallExpression']);
});

describe('no-skipped-tests reports', () => {
  itReports('reports once per skipped test on hot-skips', noSkippedTestsBench, 'removeSkip', HOT);

  itReplays(
    'reports only, skip, and x-prefixed forms',
    noSkippedTestsBench,
    [
      {
        name: 'only',
        filename: '/bench/only.test.ts',
        code: "describe.only('suite', () => {});",
      },
      {
        name: 'skip',
        filename: '/bench/skip.test.ts',
        code: "it.skip('case', () => {});",
      },
      {
        name: 'xprefix',
        filename: '/bench/xprefix.test.ts',
        code: "xit('case', () => {});",
      },
    ],
    [['removeOnly'], ['removeSkip'], ['removeXPrefix']],
  );

  itReplays('allows plain test calls', noSkippedTestsBench, [
    {
      name: 'plain',
      filename: '/bench/plain.test.ts',
      code: "test('case', () => {});",
    },
  ]);
});
