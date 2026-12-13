import { loadConnection } from 'agent-quality-gate/internal/presets/database/tests/support/connection-module.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { createEnv, getOptionalEnv, setEnv } from '@/system/config/environment';

const { closeDatabase, getDatabaseGeneration, sql } = loadConnection(
  '@/system/database/connection',
);

const unusedDatabaseUrl = 'postgres://127.0.0.1:1/unused';
const controlledKeys = ['DATABASE_URL', 'DATABASE_POOL_SIZE', 'NODE_ENV'] as const;
const saved = createEnv({});

afterEach(async () => {
  await closeDatabase();
  for (const key of controlledKeys) setEnv(key, saved[key]);
});

describe('database connection pool', () => {
  test.each([
    { env: 'test', pool: undefined, max: 1 },
    { env: 'production', pool: undefined, max: 5 },
    { env: undefined, pool: undefined, max: 5 },
    { env: 'test', pool: '5', max: 5 },
    { env: 'production', pool: '25', max: 25 },
  ])('NODE_ENV=$env and DATABASE_POOL_SIZE=$pool give $max connections', ({ env, pool, max }) => {
    setEnv('DATABASE_URL', unusedDatabaseUrl);
    setEnv('NODE_ENV', env);
    setEnv('DATABASE_POOL_SIZE', pool);
    expect(getOptionalEnv('NODE_ENV')).toBe(env);
    expect(sql.options.max).toBe(max);
  });

  test('rejects invalid DATABASE_POOL_SIZE', () => {
    setEnv('DATABASE_URL', unusedDatabaseUrl);
    setEnv('DATABASE_POOL_SIZE', '0');
    setEnv('NODE_ENV', 'production');

    expect(() => sql.options.max).toThrow('Invalid DATABASE_POOL_SIZE env var value: 0');
  });

  test('changes generation only when the active client changes', async () => {
    setEnv('DATABASE_URL', unusedDatabaseUrl);
    setEnv('NODE_ENV', 'test');

    const initial = getDatabaseGeneration();
    expect(getDatabaseGeneration()).toBe(initial);

    await closeDatabase();

    expect(getDatabaseGeneration()).toBeGreaterThan(initial);
  });
});
