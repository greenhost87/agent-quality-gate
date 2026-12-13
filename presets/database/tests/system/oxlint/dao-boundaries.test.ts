import * as v from 'valibot';
import daoCases from 'agent-quality-gate/internal/presets/database/tests/fixtures/database/dao-cases.json' with { type: 'json' };
import {
  testRuleFixtures,
  expectLintMessages,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-fixtures.ts';
import { expect, test } from 'bun:test';
import { runRule } from './run-rule.ts';

const rule = 'database/dao-boundaries';

const casesSchema = v.array(
  v.object({ messages: v.array(v.string()), entries: v.record(v.string(), v.string()) }),
);
testRuleFixtures(runRule, rule, v.parse(casesSchema, daoCases));

test('postgres.js rejects raw queries and direct driver access in DAOs', async () => {
  const entry = 'system/database/orders/orders.dao.ts';
  const raw = await runRule('dao-boundaries/invalid/sql-unsafe-dao', entry, rule, 'postgres.js');
  expect(raw).toEqual([
    'Use postgres.js tagged templates and SQL fragments instead of sql.unsafe.',
  ]);
  const bypass = await runRule('dao-boundaries/invalid/private-driver', entry, rule, 'postgres.js');
  expect(bypass).toEqual([
    'Use the managed connection. Only the connection, migration runner and test setup can import the managed driver.',
  ]);
});

test('DAO boundaries reject module-scope sql usage in DAO implementations', async () => {
  const message =
    'Construct SQL queries and fragments inside DAO functions; do not use sql at module scope.';
  const result = await runRule(
    'dao-boundaries/invalid/module-scope-sql',
    'system/database/orders/orders.dao.ts',
    rule,
  );
  expect(result).toContain(message);
  expect(result.filter((text) => text === message)).toHaveLength(3);
});

test('DAO imports distinguish direct calls and local bindings from exposed operations', () => {
  const construct = 'Do not construct DAO classes; import named DAO functions.';
  const exposed = 'Invoke DAO operations directly; do not expose them as values or re-export them.';
  const cases: Record<string, string[]> = {
    'invalid/dao-cross-import/system/database/orders/orders.dao.ts': [
      'DAO implementation modules must not import other DAO implementation modules.',
      'DAO functions must not use default parameter values.',
    ],
    'invalid/new-dao-service/system/orders/service.ts': [construct],
    'invalid/new-dao-test/tests/orders/service.test.ts': [construct],
    'invalid/dao-operation-bag/system/database/database-arrange-observe-surface.ts': [exposed],
    'invalid/dao-namespace-value/system/orders/service.ts': [exposed],
    'invalid/dao-named-operation-value/system/orders/service.ts': [exposed],
    'invalid/dao-test-spy/tests/orders/service.test.ts': [exposed],
    'invalid/dao-exported-wrapper-bag/system/orders/service.ts': [
      'Do not export object facades backed by DAO operations.',
    ],
    'valid/dao-direct-calls/system/orders/service.ts': [],
    'valid/dao-shadowed-alias/system/orders/service.ts': [],
    'valid/dao-local-dispatch-adapter/system/orders/service.ts': [],
  };
  expectLintMessages(import.meta.dir, rule, cases, false);
});
