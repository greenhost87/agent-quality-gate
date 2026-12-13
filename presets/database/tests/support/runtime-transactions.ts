import { rejects } from 'node:assert/strict';
import { test, expect } from 'bun:test';
import {
  countRuntimeItems,
  insertRuntimeItem,
  insertRuntimeItemInTransaction,
  insertRuntimeItemThenFail,
  listRuntimeItems,
} from 'agent-quality-gate/internal/presets/database/fixture/system/database/runtime/runtime.dao.ts';

export function testRuntimeTransactions(prefix: string) {
  test('isolates clones so earlier mutations do not leak', async () => {
    expect(await listRuntimeItems()).toEqual([{ id: 1, name: 'seed' }]);
    await insertRuntimeItem(prefix + 'clone-a');
    expect(await countRuntimeItems()).toBe(2);
  });

  test('sees only migrated baseline after a prior test mutated its clone', async () => {
    expect(await listRuntimeItems()).toEqual([{ id: 1, name: 'seed' }]);
  });

  test('commits transactional writes', async () => {
    await insertRuntimeItemInTransaction(prefix + 'committed');
    const names = (await listRuntimeItems()).map((item) => item.name);
    expect(names).toContain(prefix + 'committed');
  });

  test('rolls back failed transactional writes', async () => {
    const before = await countRuntimeItems();
    await rejects(insertRuntimeItemThenFail(prefix + 'rolled-back'), /force rollback/);
    expect(await countRuntimeItems()).toBe(before);
    const names = (await listRuntimeItems()).map((item) => item.name);
    expect(names).not.toContain(prefix + 'rolled-back');
  });
}
