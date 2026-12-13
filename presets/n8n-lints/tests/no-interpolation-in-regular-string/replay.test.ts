import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { readRuleFixture } from 'agent-quality-gate/internal/presets/n8n-lints/tests/support/read-rule-fixture.ts';
import { noInterpolationInRegularStringBench } from './bench.ts';

describe('no-interpolation-in-regular-string visitors', () => {
  itRegistersTypedVisitors(noInterpolationInRegularStringBench, ['Literal']);
});

describe('no-interpolation-in-regular-string reports', () => {
  itReports(
    'reports once per quoted interpolation on hot-interpolations',
    noInterpolationInRegularStringBench,
    'useBackticks',
    HOT,
  );

  itReplays('allows backtick interpolation and plain values', noInterpolationInRegularStringBench, [
    {
      name: 'backtick',
      filename: '/bench/backtick.ts',
      code: readRuleFixture(import.meta.dir, 'allowed-backtick.txt'),
    },
    {
      name: 'plain',
      filename: '/bench/plain.ts',
      code: "const plain = 'hello';",
    },
    {
      name: 'number',
      filename: '/bench/number.ts',
      code: 'const n = 1;',
    },
  ]);
});
