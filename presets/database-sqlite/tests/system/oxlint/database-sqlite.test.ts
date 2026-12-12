import { describe, expect, it } from 'bun:test';
import { ruleMessages } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/database-sqlite/oxlint/database-sqlite.ts';

function runRule(
  entry: string,
  code: string,
  rule = 'database-sqlite/boundaries',
  options?: Record<string, string>,
) {
  return ruleMessages(plugin, rule, {
    cwd: '/project',
    entry,
    code,
    options: options ? [options] : [],
  });
}

function expectAllowed(relativePath: string, source: string): void {
  const result = runRule(relativePath, source);
  expect(result).toEqual([]);
}

function expectAllowedByRule(rule: string, relativePath: string, source: string): void {
  const result = runRule(relativePath, source, rule);
  expect(result).toEqual([]);
}

function expectRejected(relativePath: string, source: string, message: string): void {
  const result = runRule(relativePath, source);
  expect(result.join('\n')).toContain(message);
}

function expectRejectedByRule(
  rule: string,
  relativePath: string,
  source: string,
  message: string,
): void {
  const result = runRule(relativePath, source, rule);
  expect(result.join('\n')).toContain(message);
}

function sourceLines(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

describe('database-sqlite boundaries', () => {
  it('supports a configured database directory', () => {
    const options = { databaseDirectory: 'src/server/database' };
    const source = `import { Database } from 'bun:sqlite';\n`;
    const result = runRule(
      'src/server/database/connection.ts',
      source,
      'database-sqlite/boundaries',
      options,
    );
    expect(result).toEqual([]);

    const connectionResult = runRule(
      'src/server/orders/service.ts',
      `import { getDatabase } from '@/src/server/database/connection';\n`,
      'database-sqlite/boundaries',
      options,
    );
    expect(connectionResult.join('\n')).toContain(
      'Compose the SQLite connection outside system modules',
    );

    const migrationResult = runRule(
      'tests/orders/service.test.ts',
      `import { migrate } from '@/src/server/database/migrate';\n`,
      'database-sqlite/test-boundaries',
      options,
    );
    expect(migrationResult.join('\n')).toContain(
      'SQLite migration and test connection infrastructure is available only',
    );
  });

  it('keeps runtime driver imports in database infrastructure', () => {
    const message = 'Import the bun:sqlite runtime only from managed database infrastructure';
    expectRejected('system/orders/service.ts', `import { Database } from 'bun:sqlite';\n`, message);
    expectAllowed('system/orders/service.ts', `import type { Database } from 'bun:sqlite';\n`);
    expectAllowed('system/database/connection.ts', `import { Database } from 'bun:sqlite';\n`);
    expectAllowed('tests/setup/testDatabase.ts', `import { Database } from 'bun:sqlite';\n`);
    expectRejected(
      'system/database/orders/orders.dao.ts',
      `import { Database } from 'bun:sqlite';\n`,
      message,
    );
  });

  it('keeps connection composition outside system services', () => {
    const source = `import { getDatabase } from '@/system/database/connection';\n`;
    expectRejected(
      'system/orders/service.ts',
      source,
      'Compose the SQLite connection outside system modules',
    );
    expectAllowed('app/api/orders/route.ts', source);
    expectAllowed('tests/orders/service.test.ts', source);
  });

  it('requires one DAO domain directory', () => {
    const message = 'DAO files must be inside system/database/<domain>';
    expectAllowed('system/database/orders/orders.dao.ts', 'export class OrdersDao {}\n');
    expectRejected('system/database/orders.dao.ts', 'export class OrdersDao {}\n', message);
    expectRejected('tests/orders.dao.ts', 'export class OrdersDao {}\n', message);
  });

  it('keeps SQLite statements in DAO modules', () => {
    const query = sourceLines(
      `import type { Database } from 'bun:sqlite';`,
      `import { getDatabase } from '../system/database/connection.ts';`,
      'function activeDatabase(): Database { return getDatabase(); }',
      'activeDatabase().query(`SELECT * FROM applications`).all();',
    );
    expectRejected('viewer/db.ts', query, 'Execute SQLite statements only from DAO modules');
    expectAllowed(
      'system/database/applications/applications.dao.ts',
      sourceLines(
        `import type { Database } from 'bun:sqlite';`,
        'export function listApplications(database: Database): unknown[] {',
        '  return database.query(`SELECT * FROM applications`).all();',
        '}',
      ),
    );
    expectAllowed('viewer/search.ts', `searchClient.query('applications');\n`);
  });

  it('rejects DAO-to-DAO imports', () => {
    expectRejected(
      'system/database/orders/orders.dao.ts',
      `import { findUser } from '../users/users.dao';\n`,
      'DAO implementation modules must not import other DAO implementation modules.',
    );
  });

  it('keeps DDL in migration infrastructure', () => {
    const source = `const statement = 'CREATE TABLE orders (id TEXT)';\n`;
    const message = 'Schema DDL is allowed only in migrations/';
    expectRejected('system/database/orders/orders.dao.ts', source, message);
    expectAllowed('system/database/migrate.ts', source);
    expectAllowed('tests/setup/testDatabase.ts', source);
    expectAllowed('tests/e2e/application.pw.ts', `const label = 'Create New';\n`);
  });
});

describe('relocated database-sqlite setup', () => {
  const options = {
    databaseDirectory: 'cli/src/system/database',
    testDatabasePath: 'cli/src/tests/setup/testDatabase.ts',
  };
  const boundariesRule = 'database-sqlite/boundaries';
  const testRule = 'database-sqlite/test-boundaries';

  it('grants driver and DDL exceptions only at the configured path', () => {
    const source = sourceLines(
      `import { Database } from 'bun:sqlite';`,
      `new Database(':memory:').exec('CREATE TABLE orders (id TEXT)');`,
    );
    expect(runRule(options.testDatabasePath, source, boundariesRule, options)).toEqual([]);
    const old = runRule('tests/setup/testDatabase.ts', source, boundariesRule, options);
    expect(old.join('\n')).toContain('Import the bun:sqlite runtime only');
    expect(old.join('\n')).toContain(options.testDatabasePath);
  });

  it('preserves setup export and nested package test boundaries', () => {
    const migrationImport = `import { runDatabaseMigrations } from '@/system/database/migrate';\n`;
    expect(runRule(options.testDatabasePath, migrationImport, testRule, options)).toEqual([]);
    const [exportResult, migrationResult, unitResult] = [
      runRule(options.testDatabasePath, 'export const extra = 1;\n', testRule, options),
      runRule('cli/tests/integration/orders.test.ts', migrationImport, testRule, options),
      runRule(
        'cli/tests/unit/orders.test.ts',
        `import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';\n`,
        testRule,
        options,
      ),
    ];
    expect(exportResult.join('\n')).toContain('testDatabase.ts may export only');
    expect(migrationResult.join('\n')).toContain(`available only from ${options.testDatabasePath}`);
    expect(unitResult.join('\n')).toContain(
      `Unit tests must not import ${options.testDatabasePath}`,
    );
  });
});

describe('database-sqlite test boundaries', () => {
  const rule = 'database-sqlite/test-boundaries';

  it('exposes only the managed hook from testDatabase', () => {
    expectAllowedByRule(
      rule,
      'tests/setup/testDatabase.ts',
      `export function useIsolatedTestDatabase(): void {}\n`,
    );
    expectRejectedByRule(
      rule,
      'tests/setup/testDatabase.ts',
      `export function releaseDatabaseForTests(): void {}\n`,
      'testDatabase.ts may export only useIsolatedTestDatabase.',
    );
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      `import { releaseDatabaseForTests } from '@/tests/setup/testDatabase';\n`,
      'Import only useIsolatedTestDatabase from tests/setup/testDatabase.ts.',
    );
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      `import { createTestDatabase } from '@/tests/setup/test-database';\n`,
      'Import only useIsolatedTestDatabase from tests/setup/testDatabase.ts.',
    );
  });

  it('keeps migration and connection test controls inside the managed setup', () => {
    const message =
      'SQLite migration and test connection infrastructure is available only from tests/setup/testDatabase.ts.';
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      `import { runDatabaseMigrations } from '@/system/database/migrate';\n`,
      message,
    );
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      `import { installDatabaseForTests } from '@/system/database/connection';\n`,
      message,
    );
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      sourceLines(
        `import * as connection from '@/system/database/connection';`,
        'connection.installDatabaseForTests(database);',
      ),
      message,
    );
    expectRejectedByRule(
      rule,
      'tests/unit/orders.test.ts',
      `import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';\n`,
      'Unit tests must not import tests/setup/testDatabase.ts.',
    );
  });

  it('rejects concurrent Bun tests only when the managed hook is active', () => {
    const message =
      'Concurrent Bun tests are not allowed in files that use useIsolatedTestDatabase.';
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      sourceLines(
        `import { test as scenario } from 'bun:test';`,
        `import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';`,
        'useIsolatedTestDatabase(import.meta.path);',
        `scenario.concurrent('x', () => {});`,
      ),
      message,
    );
    expectRejectedByRule(
      rule,
      'tests/integration/orders.test.ts',
      sourceLines(
        `import * as bunTest from 'bun:test';`,
        `import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';`,
        'useIsolatedTestDatabase(import.meta.path);',
        `bunTest.describe.concurrent('x', () => {});`,
      ),
      message,
    );
    expectAllowedByRule(
      rule,
      'tests/unit/math.test.ts',
      sourceLines(`import { test } from 'bun:test';`, `test('x', () => {});`),
    );
  });
});
