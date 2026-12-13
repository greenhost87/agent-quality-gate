import { expect, test } from 'bun:test';
import { chdir } from 'node:process';
import { resolve } from 'node:path';
import {
  insertRuntimeItem,
  listRuntimeItems,
} from 'agent-quality-gate/internal/presets/database/fixture/system/database/runtime/runtime.dao.ts';
import { useIsolatedTestDatabase } from 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';

chdir(resolve(import.meta.dir, '..'));
useIsolatedTestDatabase(import.meta.path);

test('persists data in parallel database file B', async () => {
  const item = await insertRuntimeItem('parallel-b');
  expect(item.name).toBe('parallel-b');
  expect(await listRuntimeItems()).toEqual([{ id: 1, name: 'seed' }, item]);
});
