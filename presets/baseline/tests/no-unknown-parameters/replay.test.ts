import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noUnknownParametersBench } from './bench.ts';
describe('no-unknown-parameters visitors', () => {
  itRegistersTypedVisitors(noUnknownParametersBench, [
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunctionExpression',
  ]);
});

describe('no-unknown-parameters reports', () => {
  itReports(
    'reports once per unknown parameter on hot-unknown',
    noUnknownParametersBench,
    'unknown',
    HOT,
  );

  itReplays('allows unknown in type-predicate parameters', noUnknownParametersBench, [
    {
      name: 'predicate',
      filename: '/bench/predicate.ts',
      code: 'export function isString(value: unknown): value is string { return typeof value === "string"; }\n',
    },
  ]);

  it('reports nested unknown inside parameter types', () => {
    const result = replayCreateOnceRule({
      ...noUnknownParametersBench,
      cases: [
        {
          name: 'nested',
          filename: '/bench/nested.ts',
          code: 'export function read(value: Array<unknown>): void { void value; }\n',
        },
      ],
    });
    expect(result.cases[0]?.reports.length).toBe(1);
  });
});
