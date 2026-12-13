import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { file } from 'bun';
import * as v from 'valibot';
import { withSession } from '@/system/database/driver';
import { getRequiredEnv, isNodeEnvironment } from '@/system/config/environment';

// Only migrations and template administration need a driver-independent session.
export type Query = (text: string, values?: string[]) => Promise<unknown>;
export type SessionTask = (query: Query) => Promise<void>;

type MigrationLedger = 'pgmigrations' | 'schema_migrations';

function migrationIdentity(name: string): string {
  return name.endsWith('.sql') ? name.slice(0, -'.sql'.length) : name;
}

async function listSqlMigrationFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
}

async function publicRelationExists(query: Query, relation: string): Promise<boolean> {
  const rows = await query(
    `
    SELECT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS class
      INNER JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
      WHERE
        namespace.nspname = 'public'
        AND class.relname = $1
        AND class.relkind = 'r'
    ) AS exists
  `,
    [relation],
  );
  return v.parse(v.array(v.object({ exists: v.boolean() })), rows).at(0)?.exists ?? false;
}

async function resolveMigrationLedger(query: Query): Promise<MigrationLedger> {
  if (await publicRelationExists(query, 'pgmigrations')) {
    return 'pgmigrations';
  }

  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id serial4 NOT NULL,
      "name" varchar(255) NOT NULL,
      run_on timestamp NOT NULL,
      CONSTRAINT schema_migrations_id_not_null NOT NULL id,
      CONSTRAINT schema_migrations_name_not_null NOT NULL name,
      CONSTRAINT schema_migrations_run_on_not_null NOT NULL run_on,
      CONSTRAINT schema_migrations_pkey PRIMARY KEY (id)
    )
  `);
  return 'schema_migrations';
}

async function listAppliedMigrationNames(
  query: Query,
  ledger: MigrationLedger,
): Promise<Set<string>> {
  const rows = await query(`SELECT name FROM ${ledger}`);
  const applied = v.parse(v.array(v.object({ name: v.string() })), rows);
  return new Set(applied.map((row) => migrationIdentity(row.name)));
}

async function applyMigration(
  query: Query,
  ledger: MigrationLedger,
  fileName: string,
  sqlText: string,
) {
  await query('BEGIN');
  try {
    await query(sqlText);
    await query(`INSERT INTO ${ledger} (name, run_on) VALUES ($1, NOW())`, [fileName]);
    await query('COMMIT');
  } catch (error) {
    await query('ROLLBACK');
    throw error;
  }
}

export async function runDatabaseMigrations(dir = 'migrations'): Promise<void> {
  const migrationsDirectory = resolve(process.cwd(), dir);
  let files: string[];
  try {
    files = await listSqlMigrationFiles(migrationsDirectory);
  } catch {
    throw new Error(`Migrations directory not found at: ${migrationsDirectory}`);
  }

  await withSession(getRequiredEnv('DATABASE_URL'), async (query) => {
    const ledger = await resolveMigrationLedger(query);
    const applied = await listAppliedMigrationNames(query, ledger);
    const log = isNodeEnvironment('test')
      ? () => {}
      : (message: string) => {
          console.log('%s', message);
        };

    for (const fileName of files) {
      if (applied.has(migrationIdentity(fileName))) {
        continue;
      }

      const sqlText = await file(join(migrationsDirectory, fileName)).text();
      await applyMigration(query, ledger, fileName, sqlText);
      log(`applied ${fileName}`);
    }
  });
}

if (import.meta.main) {
  await runDatabaseMigrations();
}
