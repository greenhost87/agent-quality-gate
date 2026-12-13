import { expectFreshCloneWrite, testRuntimeTransactions } from './support/runtime-transactions.ts';
import { describe, test } from 'bun:test';
import { chdir } from 'node:process';
import { resolve } from 'node:path';
import { useIsolatedTestDatabase } from 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';

const presetRoot = resolve(import.meta.dir, '..');
chdir(presetRoot);

useIsolatedTestDatabase(import.meta.path);

describe('database runtime parallel worker', () => {
  testRuntimeTransactions('worker-');
  test('reuses the production client after same-name force drop and recreate', async () =>
    expectFreshCloneWrite('reconnect-probe'));
});
