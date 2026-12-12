import { definePlugin, defineRule, eslintCompatPlugin, type ESTree } from '@oxlint/plugins';
import {
  configuredSqlitePaths,
  exportedNames,
  hasValidDaoPlacement,
  inspectImport,
  inspectTestImport,
  isConcurrentTestReference,
  isDdlLiteral,
  projectPath,
  publicTestDatabaseExportName,
  testFilePattern,
  unitTestFilePattern,
} from './database-sqlite-rule-helpers.ts';
import type {
  SqliteFileFlags,
  SqliteTestBindings,
  SqliteTestFileFlags,
  SqliteTestState,
} from './sqlite-flags.ts';
import {
  buildSqliteFileFlags,
  isSqliteSqlCall,
  reportSqliteDdl,
} from './sqlite-boundaries-helpers.ts';
import { DEFAULT_DATABASE_DIRECTORY, DEFAULT_TEST_DATABASE_PATH } from '../sqlite-paths.ts';

const boundaries = defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { databaseDirectory: { type: 'string' }, testDatabasePath: { type: 'string' } },
        additionalProperties: false,
      },
    ],
    messages: {
      connection:
        'Compose the SQLite connection outside system modules; inject Database into services instead of importing system/database/connection.',
      daoImport: 'DAO implementation modules must not import other DAO implementation modules.',
      ddl: 'Schema DDL is allowed only in migrations/, {{migrationPath}}, or {{testDatabasePath}}.',
      driver:
        'Import the bun:sqlite runtime only from managed database infrastructure; type-only imports are allowed for dependency injection.',
      placement:
        'DAO files must be inside system/database/<domain> with exactly one domain directory.',
      sql: 'Execute SQLite statements only from DAO modules in system/database/<domain>/*.dao.ts.',
    },
  },
  createOnce(context) {
    let relativePath = '';
    let databaseDirectory = DEFAULT_DATABASE_DIRECTORY;
    let ddlPaths = {
      migrationPath: `${DEFAULT_DATABASE_DIRECTORY}/migrate.ts`,
      testDatabasePath: DEFAULT_TEST_DATABASE_PATH,
    };
    let flags: SqliteFileFlags = {
      isDatabaseInfrastructure: false,
      isDaoFile: false,
      isMigrationRunner: false,
      isSystemFile: false,
      isTestDatabaseSetup: false,
    };

    return {
      before() {
        relativePath = projectPath(context);
        const paths = configuredSqlitePaths(context);
        databaseDirectory = paths.databaseDirectory;
        ddlPaths = {
          migrationPath: `${databaseDirectory}/migrate.ts`,
          testDatabasePath: paths.testDatabasePath,
        };
        flags = buildSqliteFileFlags(relativePath, databaseDirectory, paths.testDatabasePath);
        return undefined;
      },
      Program(node) {
        if (flags.isDaoFile && !hasValidDaoPlacement(relativePath, databaseDirectory)) {
          context.report({ node, messageId: 'placement' });
        }
      },
      ImportDeclaration(node) {
        inspectImport(context, node, flags, relativePath, databaseDirectory);
      },
      CallExpression(node) {
        if (
          !flags.isDaoFile &&
          !flags.isDatabaseInfrastructure &&
          !flags.isTestDatabaseSetup &&
          isSqliteSqlCall(node)
        ) {
          context.report({ node, messageId: 'sql' });
        }
      },
      Literal(node) {
        reportSqliteDdl(context, node, flags, isDdlLiteral, ddlPaths);
      },
      TemplateElement(node) {
        reportSqliteDdl(context, node, flags, isDdlLiteral, ddlPaths);
      },
    };
  },
});

const testBoundaries = defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: { databaseDirectory: { type: 'string' }, testDatabasePath: { type: 'string' } },
      },
    ],
    messages: {
      concurrent: 'Concurrent Bun tests are not allowed in files that use useIsolatedTestDatabase.',
      infrastructure:
        'SQLite migration and test connection infrastructure is available only from {{testDatabasePath}}.',
      testExport: 'testDatabase.ts may export only useIsolatedTestDatabase.',
      testImport: 'Import only useIsolatedTestDatabase from {{testDatabasePath}}.',
      unitImport: 'Unit tests must not import {{testDatabasePath}}.',
    },
  },
  createOnce(context) {
    let flags: SqliteTestFileFlags = {
      isManagedSetup: false,
      isTestFile: false,
      isUnitTest: false,
    };
    let relativePath = '';
    let paths = {
      databaseDirectory: DEFAULT_DATABASE_DIRECTORY,
      testDatabasePath: DEFAULT_TEST_DATABASE_PATH,
    };
    let state: SqliteTestState = { usesManagedHook: false };
    let bindings: SqliteTestBindings = { apis: new Set(), namespaces: new Set() };
    const concurrentCandidates: ESTree.MemberExpression[] = [];

    return {
      before() {
        relativePath = projectPath(context);
        paths = configuredSqlitePaths(context);
        flags = {
          isManagedSetup: relativePath === paths.testDatabasePath,
          isTestFile: testFilePattern.test(relativePath),
          isUnitTest: unitTestFilePattern.test(relativePath),
        };
        if (!flags.isManagedSetup && !flags.isTestFile) {
          return false;
        }
        state = { usesManagedHook: false };
        bindings = { apis: new Set(), namespaces: new Set() };
        concurrentCandidates.length = 0;
        return undefined;
      },
      ImportDeclaration(node) {
        inspectTestImport(context, node, {
          flags,
          state,
          bindings,
          relativePath,
          paths,
        });
      },
      ExportAllDeclaration(node) {
        if (flags.isManagedSetup) {
          context.report({ node, messageId: 'testExport' });
        }
      },
      ExportDefaultDeclaration(node) {
        if (flags.isManagedSetup) {
          context.report({ node, messageId: 'testExport' });
        }
      },
      ExportNamedDeclaration(node) {
        if (
          flags.isManagedSetup &&
          exportedNames(node).some((name) => name !== publicTestDatabaseExportName)
        ) {
          context.report({ node, messageId: 'testExport' });
        }
      },
      MemberExpression(node) {
        if (
          !node.computed &&
          node.property.type === 'Identifier' &&
          node.property.name === 'concurrent'
        ) {
          concurrentCandidates.push(node);
        }
      },
      after() {
        if (!state.usesManagedHook) {
          return;
        }
        for (const node of concurrentCandidates) {
          if (isConcurrentTestReference(node, bindings)) {
            context.report({ node, messageId: 'concurrent' });
          }
        }
      },
    };
  },
});

export default eslintCompatPlugin(
  definePlugin({
    meta: {
      name: 'database-sqlite',
    },
    rules: {
      boundaries,
      'test-boundaries': testBoundaries,
    },
  }),
);
