import * as v from 'valibot';

const options = v.object({
  engine: v.optional(v.unknown()),
  driver: v.optional(v.unknown()),
});

export const sqliteAliasWarning =
  'verify: preset "database-sqlite" is deprecated. Use presets.database.engine: sqlite.';

export class DatabaseConfigError extends Error {}

export function databaseSelection(name: string, config: Readonly<Record<string, object>>) {
  const alias = name === 'database-sqlite';
  const raw = v.parse(options, config[name] ?? {});
  const engine = raw.engine === undefined ? (alias ? 'sqlite' : 'postgres') : raw.engine;
  const path = 'Invalid presets.' + name;
  if (alias && engine !== 'sqlite') {
    throw new DatabaseConfigError(path + '.engine: expected sqlite');
  }
  if (engine === 'sqlite') {
    if (raw.driver !== undefined && raw.driver !== 'bun-sqlite') {
      throw new DatabaseConfigError(path + '.driver: expected bun-sqlite for sqlite');
    }
    return { preset: 'database-sqlite', driver: 'bun-sqlite' } as const;
  }
  if (engine !== 'postgres') {
    throw new DatabaseConfigError(path + '.engine: expected postgres or sqlite');
  }
  const driver = raw.driver === undefined ? 'bun-sql' : raw.driver;
  if (driver !== 'bun-sql' && driver !== 'pg' && driver !== 'postgres.js') {
    throw new DatabaseConfigError(
      path + '.driver: expected bun-sql, pg or postgres.js for postgres',
    );
  }
  return { preset: 'database', driver } as const;
}
