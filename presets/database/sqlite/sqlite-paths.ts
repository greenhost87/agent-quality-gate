import { isAbsolute } from 'node:path';

import * as v from 'valibot';

export const DEFAULT_DATABASE_DIRECTORY = 'system/database';
export const DEFAULT_TEST_DATABASE_PATH = 'tests/setup/testDatabase.ts';

function isProjectRelative(value: string): boolean {
  if (isAbsolute(value) || value.includes('\\')) {
    return false;
  }
  return value
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

const ProjectRelativePathSchema = v.pipe(v.string(), v.check(isProjectRelative));
const TestDatabasePathSchema = v.pipe(
  ProjectRelativePathSchema,
  v.check((path) => path === 'testDatabase.ts' || path.endsWith('/testDatabase.ts')),
);

const ConfigSchema = v.looseObject({
  databaseDirectory: v.optional(v.unknown()),
  testDatabasePath: v.optional(v.unknown()),
});

export function parseSqlitePaths(raw: object | undefined): SqlitePaths | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(ConfigSchema, raw);
  if (!parsed.success) return undefined;
  const directory = v.safeParse(ProjectRelativePathSchema, parsed.output.databaseDirectory);
  const setup = v.safeParse(TestDatabasePathSchema, parsed.output.testDatabasePath);
  if (!directory.success && !setup.success) return undefined;
  return {
    ...(directory.success ? { databaseDirectory: directory.output } : {}),
    ...(setup.success ? { testDatabasePath: setup.output } : {}),
  };
}

export function resolveManagedFileDestination(destination: string, config: object): string {
  const parsed = parseSqlitePaths(config);
  const prefix = `${DEFAULT_DATABASE_DIRECTORY}/`;
  if (destination === DEFAULT_TEST_DATABASE_PATH) {
    return parsed?.testDatabasePath ?? destination;
  }
  if (destination.startsWith(prefix) && parsed?.databaseDirectory !== undefined) {
    return `${parsed.databaseDirectory}/${destination.slice(prefix.length)}`;
  }
  return destination;
}

export type SqlitePaths = {
  databaseDirectory?: string;
  testDatabasePath?: string;
};
