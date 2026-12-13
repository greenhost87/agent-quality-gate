import { expect, test } from 'bun:test';
import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';
import { readItems, addItem } from '@/system/database/runtime/runtime.dao';
import { runDatabaseMigrations } from '@/system/database/migrate';

useIsolatedTestDatabase(import.meta.path);

test.each(['first', 'second'])('isolates transaction %s', async (name) => {
  await runDatabaseMigrations();
  expect(await readItems()).toEqual(['seed']);
  await addItem(name);
  expect(await readItems()).toEqual(['seed', name]);
});

test('rolls back all statements in a failed migration', async () => {
  await expect(runDatabaseMigrations('failed-migrations')).rejects.toThrow(/division by zero/i);
  expect(await readItems()).toEqual(['seed']);
});
