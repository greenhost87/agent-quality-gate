import { loadConnection } from './support/connection-module.ts';
import { describe, expect, test } from 'bun:test';
import { getRequiredEnv, setEnv } from '@/system/config/environment';
import { useIsolatedTestDatabase } from 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';

useIsolatedTestDatabase(import.meta.path);

// Different module URLs force Bun to evaluate the same source twice.
const first = loadConnection('@/system/database/connection?first');
const second = loadConnection('@/system/database/connection?second');

function maintenanceDatabaseUrl(applicationUrl: string): string {
  const url = new URL(applicationUrl);
  url.pathname = '/postgres';
  return url.toString();
}

describe('database connection module reload', () => {
  test('reuses one SQL client across distinct connection module instances', async () => {
    expect(first.sql).not.toBe(second.sql);
    expect(first.getDatabaseGeneration()).toBe(second.getDatabaseGeneration());
    const [a] = await first.sql<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    const [b] = await second.sql<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    expect(a.pid).toBe(b.pid);
  });

  test('closeDatabase clears shared state so only one close owns the client', async () => {
    const sharedGeneration = first.getDatabaseGeneration();
    expect(second.getDatabaseGeneration()).toBe(sharedGeneration);

    await first.closeDatabase();
    await second.closeDatabase();

    expect(second.getDatabaseGeneration()).toBeGreaterThan(sharedGeneration);
    const rows = await second.sql<{ value: number }[]>`SELECT 1 AS value`;
    expect([...rows]).toEqual([{ value: 1 }]);
  });

  test('does not reuse a client created for a different DATABASE_URL', async () => {
    const applicationUrl = getRequiredEnv('DATABASE_URL');
    const otherUrl = maintenanceDatabaseUrl(applicationUrl);

    const applicationGeneration = first.getDatabaseGeneration();
    const applicationRows = await first.sql<{ name: string }[]>`
      SELECT current_database() AS name
    `;
    expect([...applicationRows]).toEqual([{ name: new URL(applicationUrl).pathname.slice(1) }]);

    setEnv('DATABASE_URL', otherUrl);

    expect(first.getDatabaseGeneration()).toBeGreaterThan(applicationGeneration);
    const maintenanceRows = await first.sql<{ name: string }[]>`
      SELECT current_database() AS name
    `;
    expect([...maintenanceRows]).toEqual([{ name: 'postgres' }]);
  });
});
