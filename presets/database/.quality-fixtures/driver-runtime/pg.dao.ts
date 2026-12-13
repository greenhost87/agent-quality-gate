import { sql } from '@/system/database/connection';

export async function readItems() {
  const result = await sql.query<{ name: string }>('SELECT name FROM runtime_items ORDER BY id');
  return result.rows.map((row) => row.name);
}

export async function addItem(name: string) {
  const client = await sql.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO runtime_items (name) VALUES ($1)', [name]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
