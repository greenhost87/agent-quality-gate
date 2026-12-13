import { rejects } from 'node:assert/strict';
import { test, expect } from 'bun:test';
import {
  countRuntimeItems,
  insertRuntimeItem,
  insertRuntimeItemInTransaction,
  insertRuntimeItemThenFail,
  listRuntimeItems,
} from 'agent-quality-gate/internal/presets/database/fixture/system/database/runtime/runtime.dao.ts';

export async function expectSeedOnly() {
  expect(await listRuntimeItems()).toEqual([{ id: 1, name: 'seed' }]);
}

export async function expectCommittedItem(name: string) {
  await insertRuntimeItemInTransaction(name);
  expect((await listRuntimeItems()).map((item) => item.name)).toEqual(['seed', name]);
}

export async function expectFreshCloneWrite(name: string) {
  await expectSeedOnly();
  const inserted = await insertRuntimeItem(name);
  expect(inserted.name).toBe(name);
  expect(await countRuntimeItems()).toBe(2);
}

export function testRuntimeTransactions(prefix: string) {
  test('isolates clones so earlier mutations do not leak', async () =>
    expectFreshCloneWrite(prefix + 'clone-a'));

  test('sees only migrated baseline after a prior test mutated its clone', expectSeedOnly);

  test('commits transactional writes', async () => expectCommittedItem(prefix + 'committed'));

  test('rolls back failed transactional writes', async () => {
    const before = await listRuntimeItems();
    await rejects(insertRuntimeItemThenFail(prefix + 'rolled-back'), /force rollback/);
    expect(await listRuntimeItems()).toEqual(before);
  });
}
