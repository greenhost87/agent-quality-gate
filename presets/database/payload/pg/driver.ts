import type { SessionTask } from '@/system/database/migrate';
import { Client, Pool } from 'pg';

export const driverName = 'pg';

export function createClient(url: string, max: number) {
  return new Pool({ connectionString: url, max });
}

export async function closeClient(pool: ReturnType<typeof createClient>): Promise<void> {
  await pool.end();
}

export async function withSession(url: string, run: SessionTask): Promise<void> {
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    await run(
      async (text, values) => (await client.query<Record<string, unknown>>(text, values)).rows,
    );
  } finally {
    await client.end();
  }
}
