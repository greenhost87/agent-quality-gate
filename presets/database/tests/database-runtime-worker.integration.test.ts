import { testRuntimeTransactions } from './support/runtime-transactions.ts';
import { describe, expect, test } from 'bun:test';
import { chdir } from 'node:process';
import { resolve } from 'node:path';
import {
  countRuntimeItems,
  insertRuntimeItem,
  listRuntimeItems,
} from 'agent-quality-gate/internal/presets/database/fixture/system/database/runtime/runtime.dao.ts';
import { useIsolatedTestDatabase } from 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';

const presetRoot = resolve(import.meta.dir, '..');
chdir(presetRoot);

useIsolatedTestDatabase(import.meta.path);

describe('database runtime parallel worker', () => {
  test('starts from migrated baseline seed data in a second file', async () => {
    expect(await listRuntimeItems()).toEqual([{ id: 1, name: 'seed' }]);
  });

  testRuntimeTransactions('worker-');
  test('reuses the production client after same-name force drop and recreate', async () => {
    expect(await listRuntimeItems()).toEqual([{ id: 1, name: 'seed' }]);
    await insertRuntimeItem('reconnect-probe');
    expect(await countRuntimeItems()).toBe(2);
  });
});
