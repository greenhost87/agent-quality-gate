import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';
import { readRuleFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { maxInlineParameterObjectMembersBench } from './bench.ts';
describe('max-inline-parameter-object-members visitors', () => {
  itRegistersTypedVisitors(
    maxInlineParameterObjectMembersBench,
    ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'],
    [{ max: 3 }],
  );
});

describe('max-inline-parameter-object-members reports', () => {
  itReports(
    'reports once per wide inline parameter object when max is 3',
    maxInlineParameterObjectMembersBench,
    'tooManyMembers',
    HOT,
  );

  itReplays('does not report when options are omitted', maxInlineParameterObjectMembersBench, [
    {
      name: 'default-off',
      filename: '/bench/default-off.ts',
      code: 'export function run(options: { a: string; b: string; c: string; d: string }): void { void options; }\n',
    },
  ]);

  itReplays('does not report when max is -1', maxInlineParameterObjectMembersBench, [
    {
      name: 'disabled',
      filename: '/bench/disabled.ts',
      options: [{ max: -1 }],
      code: 'export function run(options: { a: string; b: string; c: string; d: string }): void { void options; }\n',
    },
  ]);

  itReplays(
    'allows named parameter types and reports destructured and defaulted inline objects',
    maxInlineParameterObjectMembersBench,
    [
      {
        name: 'shapes',
        filename: '/bench/shapes.ts',
        options: [{ max: 3 }],
        code: readRuleFixture(import.meta.dir, 'shapes.txt'),
      },
    ],
    [['tooManyMembers', 'tooManyMembers']],
  );
});
