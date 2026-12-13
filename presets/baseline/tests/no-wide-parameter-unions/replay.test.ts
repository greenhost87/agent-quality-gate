import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';
import { typeFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { noWideParameterUnionsBench } from './bench.ts';
describe('no-wide-parameter-unions visitors', () => {
  itRegistersTypedVisitors(noWideParameterUnionsBench, [
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunctionExpression',
  ]);
});

describe('no-wide-parameter-unions reports', () => {
  itReports(
    'reports once per wide parameter union on hot-wide',
    noWideParameterUnionsBench,
    'wideUnion',
    HOT,
  );

  itReplays('allows short and literal-only parameter unions', noWideParameterUnionsBench, [
    typeFixture(import.meta.dir, 'allowed'),
  ]);

  itReplays(
    'reports wide non-literal unions and ignores non-parameter unions',
    noWideParameterUnionsBench,
    [typeFixture(import.meta.dir, 'shapes')],
    [['wideUnion', 'wideUnion']],
  );
});
