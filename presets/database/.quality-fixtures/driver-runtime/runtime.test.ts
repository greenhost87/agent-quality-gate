import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';
import { readItems, addItem } from '@/system/database/runtime/runtime.dao';
import { runDatabaseMigrations } from '@/system/database/migrate';
import { driverName } from '@/system/database/driver';

useIsolatedTestDatabase(import.meta.path);

test(`${driverName} applies a migration only once`, async () => {
  const migrations = join(import.meta.dir, 'migrations');
  await runDatabaseMigrations(migrations);
  await runDatabaseMigrations(migrations);
  expect(await readItems()).toEqual(['seed', 'migrated']);
});

test(`${driverName} commits a transaction on a fresh clone`, async () => {
  expect(await readItems()).toEqual(['seed']);
  await addItem('committed');
  expect(await readItems()).toEqual(['seed', 'committed']);
});

test(`${driverName} rolls back all statements in a failed migration`, async () => {
  await expect(runDatabaseMigrations(join(import.meta.dir, 'failed-migrations'))).rejects.toThrow(
    /division by zero/i,
  );
  expect(await readItems()).toEqual(['seed']);
});
