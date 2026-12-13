# PostgreSQL with pg

Import the managed pool inside a DAO module. Pass values separately from the query text.

```ts
import { sql } from '@/system/database/connection';

export async function findOrder(id: number) {
  const result = await sql.query<{ id: number }>('SELECT id FROM orders WHERE id = $1', [id]);
  return result.rows[0] ?? null;
}
```

For a transaction, acquire one client with `await sql.connect()`. Execute `BEGIN`, the queries and `COMMIT` on that client. On failure, roll back and rethrow. Call `client.release()` in `finally`.

Call `useIsolatedTestDatabase(import.meta.path)` at module scope in integration tests. Use production DAO functions for setup and assertions.
