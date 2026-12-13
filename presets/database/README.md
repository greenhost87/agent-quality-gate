# Preset: `database`

Select the database engine and driver under `presets.database`. For [SQLite](../database-sqlite/README.md), use `database: { engine: sqlite }`. SQLite defaults to `bun-sqlite` and uses in-memory test databases.

The rest of this guide covers PostgreSQL. The default `database: {}` selects `postgres` and `bun-sql`. All PostgreSQL drivers use Bun for the migration CLI and test runner.

| `driver`      | Project dependencies                               | DAO operations                                |
| ------------- | -------------------------------------------------- | --------------------------------------------- |
| `bun-sql`     | Built into Bun                                     | Tagged templates and `sql.begin()`            |
| `pg`          | `pg` ≥ 8.16.0, dev dependency `@types/pg` ≥ 8.15.0 | `sql.query(text, values)` and `sql.connect()` |
| `postgres.js` | `postgres` ≥ 3.4.7                                 | Tagged templates and `sql.begin()`            |

Import `sql` from the managed connection. Its API matches the selected driver. Use a single checked-out client for each `pg` transaction. Release it in `finally`. Reserve `driver.ts` for the managed infrastructure. After upgrading or changing the driver, [sync the managed files](#sync-managed-files) and check the DAO examples for that driver.

## What it installs

| Kind          | Detail                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Managed files | `system/database/connection.ts`, `driver.ts`, `migrate.ts`, `tests/setup/testDatabase.ts`, `tests/setup/testDatabase.bootstrap.ts`, `tests/setup/fixtures/terminate-database-connections.sql` |
| Examples      | `.aqg/database/database-examples.md` + `.aqg/database/scripts/sync-database-managed.ts` (`exampleOnly`)                                                                                       |
| Runtime deps  | Selected driver package, if required                                                                                                                                                          |
| Dev deps      | `@testcontainers/postgresql`, `testcontainers`                                                                                                                                                |
| package.json  | `ignoreScripts`: `ssh2`, `cpu-features`                                                                                                                                                       |
| Oxlint rules  | `database/dao-boundaries`, `database/test-database-boundaries` ← `oxlint/dao-boundaries.ts` (bundled to `.js` on package/install)                                                             |

Requires: `config` (pulled in automatically).

## Production layout

```mermaid
flowchart TB
  subgraph system["system/"]
    Env["config/environment.ts"]
    Conn["database/connection.ts<br/>sql · getDatabaseGeneration · closeDatabase"]
    Mig["database/migrate.ts"]
    DaoA["database/orders/orders.dao.ts<br/>export async function listOrders()"]
    DaoB["database/users/users.dao.ts<br/>export async function getUser()"]
  end

  App["Application / services"] -->|"lifecycle only:<br/>closeDatabase"| Conn
  App -->|"import listOrders"| DaoA
  App -->|"import getUser"| DaoB
  DaoA -->|"sql"| Conn
  DaoB -->|"sql"| Conn
  Conn --> Env
  Mig --> Env
  DaoA -.->|"forbidden"| DaoB
  App -.->|"forbidden: DAO class or singleton object"| X["blocked"]
```

DAO files live at `system/database/<domain>/<name>.dao.ts` (exactly one domain segment). They import the stable lazy `sql` query surface from `connection`; do not wrap it or resolve a client inside each operation. Construct SQL queries and fragments inside DAO functions — never at module scope (tagged templates, `sql(...)` calls, or property access such as `sql.begin`). After verify, follow `.aqg/database/database-examples.md`. Shared in-process caches that must drop on pool recycle live in `system/database/caches.ts` and use `getDatabaseGeneration()` — never a `client.ts` / `createDatabaseAccessor` wrapper around `sql`. Other modules may import only `closeDatabase` from `connection`, except database-owned cache infrastructure under `system/database/` may use `getDatabaseGeneration()`. DAO implementations must not import each other.

DAO implementations are functional modules. Their runtime surface consists only of directly exported named function declarations such as `listOrders` and `saveOrder`; type exports remain allowed. Classes, `new *Dao()`, default exports, exported variables, runtime re-exports, and object bags are rejected. Consumers invoke imported DAO operations directly; they must not store, alias, pass, return, re-export, or aggregate those operations as runtime values. Exported object facades backed by local DAO wrappers are rejected as well. Tests must invoke real DAO operations; passing DAO namespaces to `spyOn` or replacing DAO operations is forbidden. Keep SQL composition helpers private or pass the current transaction to a non-DAO helper. These constraints keep each operation visible to production dead-code analysis instead of laundering test-only methods through a reachable object export.

Keep result handling at the query site. Optional reads return `rows[0] ?? null`; mapped optional reads inspect `rows[0]` and map it only when present. An `UPDATE` or `DELETE` that must distinguish not-found adds `RETURNING` for a stable key and checks `rows.length === 0`. Do not create `dao-result.ts` / `map-first-row.ts` micro-modules or type Bun SQL mutations as `{ count: number }`.

For `pg`, bind parameters through `sql.query(text, values)`. For Bun SQL and postgres.js, build dynamic filters with tagged SQL fragments. AQG rejects `sql.unsafe()` outside managed infrastructure.

Define empty-list semantics in the DAO before passing a dynamic value list to the driver. Return an empty result or no-op when an empty list means match-none; omit the conditional SQL fragment when it means no filter. Cover the empty case through the production DAO against the isolated PostgreSQL database.

Direct `migrations/*.sql` files are applied in lexicographic order by the managed PostgreSQL runner (one transaction per file); the runner does not recurse into subdirectories. Invoke it with `bun system/database/migrate.ts` (`import.meta.main`); keep types and CLI in that file. If `pgmigrations` already exists, that ledger is reused; otherwise the runner creates `schema_migrations` in the same node-pg-migrate shape (`id`, `name`, `run_on`). Obvious `CREATE` / `ALTER` / `DROP` outside the migrations tree is rejected, except managed `CREATE TABLE IF NOT EXISTS schema_migrations` inside `system/database/migrate.ts` and managed `CREATE DATABASE` / `DROP DATABASE` inside `tests/setup/testDatabase.ts` and `tests/setup/testDatabase.bootstrap.ts`. Files already present in git HEAD under `migrations/` must stay identical to HEAD. Verify restores changed/deleted files in both the index and working tree and writes the discarded diff to `.aqg/restored-migration.diff`. The agent-facing hint points at that file; it does not list restored paths as violations. New files that are not in HEAD may still change.

## Test layout

```mermaid
flowchart TB
  Parent["testDatabase.bootstrap.ts as parent runner"]
  Container["one shared PostgreSQL container"]
  Template["one migrated immutable template"]
  Child["one child bun test --parallel"]
  Hook["useIsolatedTestDatabase only"]
  WorkerDB["one stable app DB per Bun worker"]
  Recreate["closeDatabase + same-name recreate per test"]
  Int["tests/… that call the hook"]
  Unit["tests that never call the hook"]
  Prod["production-reachable modules / DAOs"]

  Parent --> Container --> Template --> Child
  Child --> Hook --> WorkerDB --> Recreate
  Int -->|"useIsolatedTestDatabase"| Hook
  Int -->|"Arrange + observe"| Prod
  Unit -.->|"must not import testDatabase<br/>no container started"| Hook
  Int -.->|"no driver / testcontainers / raw infra<br/>no concurrent Bun tests within a file"| X["blocked"]
```

Run database-enabled suites through the parent runner so one process owns the container:

```bash
bun tests/setup/testDatabase.bootstrap.ts bun test --parallel --timeout 120000 tests/*.integration.test.ts
```

The parent starts exactly one PostgreSQL Testcontainers container, migrates a bootstrap database, snapshots an immutable template, spawns one child `bun test` process with shared server connection metadata, forwards termination signals, returns the child exit status, and stops the container after success, failure, or interruption. Workers never start or stop the shared container.

`sql` resolves a replaceable lazy client on first query or property access, so static DAO imports are valid before `DATABASE_URL` exists — as long as DAO modules do not invoke `sql` at module scope. Queries, query fragments and transactions all resolve through the same query surface and must run inside DAO functions. Suites that need a database call `useIsolatedTestDatabase(testId)`; each Bun worker creates one stable application database named from `BUN_TEST_WORKER_ID` by cloning the parent template with PostgreSQL's `FILE_COPY` strategy. Suites that never call the hook do not set `DATABASE_URL` or touch the server, even when `testDatabase` or `testDatabase.bootstrap` is imported. The container registers Testcontainers auto-cleanup (Ryuk) so a killed parent does not leave orphans; only the parent entrypoint stops the container.

Before every template restore, the hook closes the production SQL pool with `closeDatabase()` so the next `sql` operation opens a fresh client against the recreated database. `getDatabaseGeneration()` changes whenever the active client is created, replaced, or closed, allowing database-owned caches to reject values from an earlier client without adding accessors to DAOs. Tests never receive a connection URL.

Arrange and observe only through modules that are already production-reachable. Do not create or expand a DAO solely for a test. When no production path exists, stop and report the missing path as a blocker. Independent production read-after-write is the canonical persistence assertion.

Fresh database state belongs in the test body or a user `beforeEach` registered after `useIsolatedTestDatabase`. Database calls from a user `beforeAll` are invalid under the managed hook (the hook itself bootstraps in `beforeAll`). Concurrent Bun tests (`test.concurrent` / `it.concurrent` / `describe.concurrent`, including aliases) and `bun test --concurrent` package scripts are rejected while the process-wide app client remains. File-level `bun test --parallel` is supported because each file runs in an isolated worker with a distinct stable database; do not run concurrent tests inside a single database file.

## Sync managed files

Do not invent copy paths. After `verify` refreshes `.aqg/<preset>/<destination>` examples, run the deterministic helper that lives in `.aqg`:

```bash
bun .aqg/database/scripts/sync-database-managed.ts
# or with explicit root
bun .aqg/database/scripts/sync-database-managed.ts /path/to/project
```

It copies the default managed `config` + `database` destinations (`system/config/environment.ts`, `system/database/*`, `tests/setup/*`) from `.aqg`, overwriting those destinations in place. This helper uses fixed paths; if `config.environmentPath` is relocated, copy the refreshed environment example to that configured path separately and configure the canonical environment import alias. Rerun `verify` afterwards.

## Enable

```yaml
presets:
  database:
    engine: postgres
    driver: pg
    infrastructureImports:
      - pg
      - '@testcontainers/postgresql'
      - testcontainers
      - node-pg-migrate
```

`config` is activated transitively via `manifest.json` `requires`.

`infrastructureImports` contains exact module specifiers forbidden in test/E2E files outside managed database setup. It defaults to `[]`; the example explicitly retains the former infrastructure package restrictions. Omit the list or use `database: {}` when no additional package restrictions are needed. Migration imports and database lifecycle restrictions are checked independently. The list does not grant permission to bypass the managed test-database hook.
