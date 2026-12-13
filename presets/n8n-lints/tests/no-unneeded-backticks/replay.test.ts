import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { readRuleFixture } from 'agent-quality-gate/internal/presets/n8n-lints/tests/support/read-rule-fixture.ts';
import { noUnneededBackticksBench } from './bench.ts';

describe('no-unneeded-backticks visitors', () => {
  itRegistersTypedVisitors(noUnneededBackticksBench, ['TemplateLiteral']);
});

describe('no-unneeded-backticks reports', () => {
  itReports(
    'reports once per plain backtick string on hot-backticks',
    noUnneededBackticksBench,
    'noUnneededBackticks',
    HOT,
  );

  itReplays(
    'allows interpolation, multiline, tagged, and quoted strings',
    noUnneededBackticksBench,
    [
      {
        name: 'allowed',
        filename: '/bench/allowed.ts',
        code: readRuleFixture(import.meta.dir, 'allowed.txt'),
      },
    ],
  );
});
