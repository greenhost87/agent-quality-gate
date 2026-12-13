import type { SessionTask } from '@/system/database/migrate';
import { SQL } from 'bun';

export const driverName = 'bun-sql';

export function createClient(url: string, max: number): SQL {
  return new SQL({ url, max });
}

export async function closeClient(client: SQL): Promise<void> {
  await client.close();
}

export async function withSession(url: string, run: SessionTask): Promise<void> {
  await using client = createClient(url, 1);
  using session = await client.reserve();
  await run(async (text, values) =>
    values
      ? await session.unsafe<unknown[]>(text, values)
      : await session.unsafe<unknown[]>(text).simple(),
  );
}
