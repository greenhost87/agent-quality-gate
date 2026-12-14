import * as v from 'valibot';
import type { PresetManifest } from '../preset-contract.types.js';

const options = v.object({
  engine: v.optional(v.unknown()),
  driver: v.optional(v.unknown()),
});

export class DatabaseConfigError extends Error {}

export function databaseDriver(config: object = {}) {
  const { engine = 'postgres', driver } = v.parse(options, config);
  if (engine === 'sqlite') {
    if (driver !== undefined && driver !== 'bun-sqlite') {
      throw new DatabaseConfigError(
        'Invalid presets.database.driver: expected bun-sqlite for sqlite',
      );
    }
    return 'bun-sqlite';
  }
  if (engine !== 'postgres') {
    throw new DatabaseConfigError('Invalid presets.database.engine: expected postgres or sqlite');
  }
  if (driver === undefined) return 'bun-sql';
  if (driver !== 'bun-sql' && driver !== 'pg' && driver !== 'postgres.js') {
    throw new DatabaseConfigError(
      'Invalid presets.database.driver: expected bun-sql, pg or postgres.js for postgres',
    );
  }
  return driver;
}

export function selectDatabaseManifest(manifest: PresetManifest, config?: object): PresetManifest {
  const driver = databaseDriver(config);
  const matches = (entry: { drivers?: string[] }) =>
    entry.drivers === undefined || entry.drivers.includes(driver);
  const rules = Object.entries(manifest.oxlint.rules).filter(
    ([, rule]) => typeof rule === 'string' || !('drivers' in rule) || matches(rule),
  );
  return {
    ...manifest,
    files: manifest.files.filter(matches),
    dependencies: manifest.dependencies.filter(matches),
    ignoreScripts: driver === 'bun-sqlite' ? [] : manifest.ignoreScripts,
    oxlint: { ...manifest.oxlint, rules: Object.fromEntries(rules) },
  };
}
