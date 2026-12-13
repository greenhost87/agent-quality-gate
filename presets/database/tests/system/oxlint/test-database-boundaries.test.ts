import { testRuleFixtures } from 'agent-quality-gate/internal/presets/_shared/tests/rule-fixtures.ts';
import { expect, test } from 'bun:test';
import { runRule } from './run-rule.ts';

const rule = 'database/test-database-boundaries';

testRuleFixtures(runRule, rule, [
  {
    messages: [],
    entries: {
      'managed-setup': 'tests/setup/testDatabase.ts',
      'project-root-paths': 'system/database/connection.ts',
      'unrelated-lifecycle': 'tests/helpers/workflow.ts',
      'valid-export': 'tests/setup/testDatabase.ts',
      'valid-import': 'tests/integration/database.test.ts',
      'e2e-select': 'e2e/users.test.ts',
      'e2e-insert': 'e2e/users.test.ts',
      'e2e-update': 'e2e/users.test.ts',
      'e2e-delete': 'e2e/users.test.ts',
      'e2e-truncate': 'e2e/users.test.ts',
      'before-all-env': 'tests/integration/orders.test.ts',
      'concurrent-unmanaged': 'tests/unit/pure.test.ts',
    },
  },
  {
    messages: [
      'Test database infrastructure is available only from tests/setup/testDatabase.ts or tests/setup/testDatabase.bootstrap.ts.',
    ],
    entries: {
      'infrastructure-other-harness': 'tests/setup/otherHarness.ts',
      'infrastructure-package-setup': 'packages/orders/tests/setup/testDatabase.ts',
    },
  },
  {
    messages: [
      'Test database infrastructure is available only from tests/setup/testDatabase.ts or tests/setup/testDatabase.bootstrap.ts.',
      'Only tests/setup/testDatabase.ts or tests/setup/testDatabase.bootstrap.ts may create a PostgreSQL container.',
    ],
    entries: { 'infrastructure-integration': 'tests/integration/database.test.ts' },
  },
  {
    messages: [
      'testDatabase.ts may export only useIsolatedTestDatabase.',
      'Generic test database query interfaces are not allowed.',
    ],
    entries: { 'invalid-exports': 'tests/setup/testDatabase.ts' },
  },
  {
    messages: ['Import only useIsolatedTestDatabase from tests/setup/testDatabase.ts.'],
    entries: { 'invalid-import': 'tests/integration/database.test.ts' },
  },
  {
    messages: [
      'Do not use production DAO bindings from beforeAll when useIsolatedTestDatabase is active; arrange in beforeEach or the test body.',
    ],
    entries: {
      'before-all-named': 'tests/integration/orders.test.ts',
      'before-all-alias': 'tests/integration/orders.test.ts',
      'before-all-namespace': 'tests/integration/orders.test.ts',
      'before-all-hoisted': 'tests/integration/orders.test.ts',
      'before-all-js-extension': 'tests/integration/orders.test.ts',
    },
  },
  {
    messages: ['Concurrent Bun tests are not allowed in files that use useIsolatedTestDatabase.'],
    entries: {
      'concurrent-aliases': 'tests/integration/orders.test.ts',
      'concurrent-namespace': 'tests/integration/orders.test.ts',
      'concurrent-hoisted': 'tests/integration/orders.test.ts',
      'concurrent-escaped': 'tests/integration/orders.test.ts',
    },
  },
]);

test('test database boundaries reject unit-test setup imports and generic helpers without rejecting DML literals', async () => {
  const result = await runRule(
    'test-database-boundaries/invalid/unit-test-setup',
    'tests/unit/users.test.ts',
    rule,
  );
  expect(result).toContain('Unit tests must not import tests/setup/testDatabase.ts.');
  expect(result).toContain('Generic test database query interfaces are not allowed.');
  expect(result.join('\n')).not.toContain('SQL DML is not allowed');
});
