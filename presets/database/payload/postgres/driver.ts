import type { SessionTask } from '@/system/database/migrate';
import postgres from 'postgres';

export const driverName = 'postgres.js';

export function createClient(url: string, max: number) {
  return postgres(url, { max });
}

export async function closeClient(client: ReturnType<typeof createClient>): Promise<void> {
  await client.end();
}

export async function withSession(url: string, run: SessionTask): Promise<void> {
  const client = postgres(url, { max: 1, prepare: false });
  try {
    const session = await client.reserve();
    try {
      await run(async (text, values) => {
        const query = session.unsafe(text, values);
        return values ? await query : await query.simple();
      });
    } finally {
      session.release();
    }
  } finally {
    await closeClient(client);
  }
}
