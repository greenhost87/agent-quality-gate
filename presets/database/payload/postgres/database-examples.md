# PostgreSQL with postgres.js

Import the managed tagged template inside a DAO module. Use interpolated values for parameters.

```ts
import { sql } from '@/system/database/connection';

export async function findOrder(id: number) {
  const rows = await sql<{ id: number }[]>`SELECT id FROM orders WHERE id = ${id}`;
  return rows[0] ?? null;
}
```

For a transaction, use `await sql.begin(async (tx) => { ... })`. Execute all queries through `tx` inside the callback. Throw to roll back.

Call `useIsolatedTestDatabase(import.meta.path)` at module scope in integration tests. Use production DAO functions for setup and assertions.
