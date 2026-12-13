import { loadConnection } from 'agent-quality-gate/internal/presets/database/tests/support/connection-module.ts';
import { sleep as bunSleep } from 'bun';
import { afterEach, expect, test } from 'bun:test';
import { chdir } from 'node:process';
import { resolve } from 'node:path';
import { SQL } from 'bun';
import { createEnv, getRequiredEnv, setEnv } from '@/system/config/environment';
import { useIsolatedTestDatabase } from 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';

const presetRoot = resolve(import.meta.dir, '..');
chdir(presetRoot);

const { closeDatabase, sql } = loadConnection('@/system/database/connection');
const original = createEnv({});
useIsolatedTestDatabase(import.meta.path);
afterEach(async () => {
  await closeDatabase();
  setEnv('DATABASE_POOL_SIZE', original.DATABASE_POOL_SIZE);
  setEnv('NODE_ENV', original.NODE_ENV);
});
async function countOtherClientBackends(monitor: SQL): Promise<number> {
  const rows = await monitor<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'
  `;
  return rows[0].count;
}

async function measurePeakOtherClientBackends(): Promise<number> {
  await using monitor = new SQL({ url: getRequiredEnv('DATABASE_URL'), max: 1 });
  let peak = 0;
  const controller = new AbortController();
  const polling = (async () => {
    while (!controller.signal.aborted) {
      peak = Math.max(peak, await countOtherClientBackends(monitor));
      await bunSleep(10);
    }
  })();
  try {
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        await sql`SELECT pg_sleep(0.5)`;
      }),
    );
  } finally {
    controller.abort();
    await polling;
  }
  return peak;
}

test.each([
  { configured: '3', limit: 3 },
  { configured: undefined, limit: 5 },
])(
  'production pool with DATABASE_POOL_SIZE=$configured limits concurrent connections to $limit',
  async ({ configured, limit }) => {
    setEnv('DATABASE_POOL_SIZE', configured);
    setEnv('NODE_ENV', 'production');
    expect(sql.options.max).toBe(limit);
    const peak = await measurePeakOtherClientBackends();
    expect(peak).toBeLessThanOrEqual(limit);
    expect(peak).toBeGreaterThan(1);
  },
);
