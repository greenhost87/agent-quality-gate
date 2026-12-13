import { sql } from '@/system/database/connection';

export async function readItems() {
  const rows = await sql<{ name: string }[]>`SELECT name FROM runtime_items ORDER BY id`;
  return rows.map((row) => row.name);
}

export async function addItem(name: string) {
  await sql.begin(async (tx) => {
    await tx`INSERT INTO runtime_items (name) VALUES (${name})`;
  });
}
