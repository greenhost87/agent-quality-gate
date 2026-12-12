import { defineRule, type Context, type ESTree, type Options } from '@oxlint/plugins';
import * as v from 'valibot';

import {
  bunTestApiNames,
  createsPostgreSqlContainer,
  e2eDirectoryPattern,
  exportNames,
  genericTestDatabaseInterfaceNames,
  importSource,
  importSpecifierName,
  isIdentifierReference,
  isInsideCallbackOf,
  isTestDatabaseInfrastructureImport,
  isTypeOnlyImport,
  isTypeOnlySpecifier,
  managedTestDatabaseBootstrapPath,
  managedTestDatabasePath,
  productionDaoBindingImportPattern,
  projectPath,
  publicTestDatabaseExportNames,
  testDatabaseImportPattern,
  testsDirectoryPattern,
  unitTestsDirectoryPattern,
} from './dao-boundaries-shared.ts';

import { astIndex, createOptionsRefCache } from 'agent-quality-gate/shared/oxlint';
import type { AstIndex } from 'agent-quality-gate/shared/oxlint';

export interface TestDatabaseScanFlags {
  isTestOrE2eFile: boolean;
  isTestDatabaseSetup: boolean;
  isUnitTest: boolean;
}

export interface TestDatabaseBindings {
  productionDaoBindings: Set<string>;
  bunTestBindings: Set<string>;
  bunTestNamespaces: Set<string>;
  beforeAllBindings: Set<string>;
}

export interface TestDatabaseState {
  usesManagedHook: boolean;
}

export interface TestDatabaseScanState {
  flags: TestDatabaseScanFlags;
  bindings: TestDatabaseBindings;
  state: TestDatabaseState;
}

const TestDatabaseOptionsSchema = v.object({
  infrastructureImports: v.optional(v.array(v.string()), []),
});

export interface TestDatabaseImportOptions {
  infrastructureImports: ReadonlySet<string>;
  isTestOrE2eFile: boolean;
  isTestDatabaseSetup: boolean;
  isUnitTest: boolean;
  bunTestBindings: Set<string>;
  bunTestNamespaces: Set<string>;
  beforeAllBindings: Set<string>;
  productionDaoBindings: Set<string>;
  state: TestDatabaseState;
}

function recordBunTestBindings(
  node: ESTree.ImportDeclaration,
  bunTestBindings: Set<string>,
  bunTestNamespaces: Set<string>,
  beforeAllBindings: Set<string>,
): void {
  for (const specifier of node.specifiers) {
    if (isTypeOnlySpecifier(specifier)) continue;
    if (specifier.type === 'ImportNamespaceSpecifier') {
      bunTestNamespaces.add(specifier.local.name);
      continue;
    }
    if (specifier.type !== 'ImportSpecifier') {
      continue;
    }
    const imported = importSpecifierName(specifier);
    if (imported && bunTestApiNames.has(imported)) {
      bunTestBindings.add(specifier.local.name);
    }
    if (imported === 'beforeAll') {
      beforeAllBindings.add(specifier.local.name);
    }
  }
}

function reportTestDatabaseImport(
  context: Context,
  node: ESTree.ImportDeclaration,
  source: string,
  isUnitTest: boolean,
  state: TestDatabaseState,
): void {
  if (
    node.specifiers.some((specifier) => {
      const imported = importSpecifierName(specifier);
      const local = specifier.local.name;
      return (
        (imported !== null && genericTestDatabaseInterfaceNames.has(imported)) ||
        genericTestDatabaseInterfaceNames.has(local)
      );
    })
  ) {
    context.report({ node: node.source, messageId: 'generic' });
  }
  const hasDisallowedImport = node.specifiers.some((specifier) => {
    if (specifier.type === 'ImportNamespaceSpecifier') return true;
    if (specifier.type === 'ImportDefaultSpecifier') return true;
    const imported = importSpecifierName(specifier);
    return imported !== 'useIsolatedTestDatabase';
  });
  if (hasDisallowedImport) {
    context.report({ node: node.source, messageId: 'import' });
  }
  if (
    !isTypeOnlyImport(node) &&
    node.specifiers.some(
      (specifier) =>
        !isTypeOnlySpecifier(specifier) &&
        importSpecifierName(specifier) === 'useIsolatedTestDatabase',
    )
  ) {
    state.usesManagedHook = true;
  }
  if (isUnitTest) {
    context.report({ node: node.source, messageId: 'unitImport' });
  }
}

function reportProductionDaoBindings(
  node: ESTree.ImportDeclaration,
  productionDaoBindings: Set<string>,
): void {
  if (isTypeOnlyImport(node)) {
    return;
  }
  const source = importSource(node);
  if (
    source === null ||
    !productionDaoBindingImportPattern.test(source) ||
    source.includes('.dao.types')
  ) {
    return;
  }
  for (const specifier of node.specifiers) {
    if (isTypeOnlySpecifier(specifier)) continue;
    productionDaoBindings.add(specifier.local.name);
  }
}

function handleTestDatabaseImportDeclaration(
  context: Context,
  node: ESTree.ImportDeclaration,
  options: TestDatabaseImportOptions,
): void {
  const source = importSource(node);
  if (!source) return;

  const {
    infrastructureImports,
    isTestOrE2eFile,
    isTestDatabaseSetup,
    isUnitTest,
    bunTestBindings,
    bunTestNamespaces,
    beforeAllBindings,
    productionDaoBindings,
    state,
  } = options;

  if (isTestOrE2eFile && source === 'bun:test' && !isTypeOnlyImport(node)) {
    recordBunTestBindings(node, bunTestBindings, bunTestNamespaces, beforeAllBindings);
  }

  if (isTestOrE2eFile && testDatabaseImportPattern.test(source)) {
    reportTestDatabaseImport(context, node, source, isUnitTest, state);
  }

  if (
    isTestOrE2eFile &&
    !isTestDatabaseSetup &&
    isTestDatabaseInfrastructureImport(node, source, infrastructureImports)
  ) {
    context.report({ node: node.source, messageId: 'infrastructure' });
  }

  if (isTestOrE2eFile) {
    reportProductionDaoBindings(node, productionDaoBindings);
  }
}

function matchesNamespaceMember(
  node: ESTree.Node,
  namespaces: Set<string>,
  propertyMatches: (name: string) => boolean,
): node is ESTree.MemberExpression {
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.object.type === 'Identifier' &&
    namespaces.has(node.object.name) &&
    node.property.type === 'Identifier' &&
    propertyMatches(node.property.name)
  );
}

function reportSetupExports(
  context: Context,
  node: ESTree.Node,
  isTestDatabaseSetup: boolean,
): void {
  if (isTestDatabaseSetup) {
    context.report({ node, messageId: 'export' });
  }
}

function reportNamedSetupExports(
  context: Context,
  node: ESTree.ExportNamedDeclaration,
  relativePath: string,
): void {
  const names = exportNames(node);
  if (names.some((name) => genericTestDatabaseInterfaceNames.has(name))) {
    context.report({ node, messageId: 'generic' });
  }
  if (
    relativePath === managedTestDatabasePath &&
    names.some((name) => !publicTestDatabaseExportNames.has(name))
  ) {
    context.report({ node, messageId: 'export' });
  }
}

function reportGenericName(context: Context, node: ESTree.Node, name: string | null): void {
  if (name != null && genericTestDatabaseInterfaceNames.has(name)) {
    context.report({ node, messageId: 'generic' });
  }
}

function reportForbiddenContainer(
  context: Context,
  node: ESTree.Node,
  isTestOrE2eFile: boolean,
  isTestDatabaseSetup: boolean,
): void {
  if (isTestOrE2eFile && !isTestDatabaseSetup && createsPostgreSqlContainer(node)) {
    context.report({ node, messageId: 'container' });
  }
}

function isBunTestApiReference(node: ESTree.Node, bindings: TestDatabaseBindings): boolean {
  if (node.type === 'Identifier') {
    return bindings.bunTestBindings.has(node.name);
  }
  return matchesNamespaceMember(node, bindings.bunTestNamespaces, (name) =>
    bunTestApiNames.has(name),
  );
}

function isBeforeAllCallee(
  callee: ESTree.Expression | ESTree.Super,
  bindings: TestDatabaseBindings,
): boolean {
  if (callee.type === 'Identifier') {
    return bindings.beforeAllBindings.has(callee.name);
  }
  return matchesNamespaceMember(callee, bindings.bunTestNamespaces, (name) => name === 'beforeAll');
}

function reportBeforeAllDaoUses(
  context: Context,
  bindings: TestDatabaseBindings,
  index: AstIndex,
): void {
  const parentOf = (node: ESTree.Node) => index.parentOf(node);
  for (const node of index.nodesOfType('Identifier')) {
    if (node.type !== 'Identifier') continue;
    if (!bindings.productionDaoBindings.has(node.name)) continue;
    if (!isIdentifierReference(node, parentOf)) continue;
    if (!isInsideCallbackOf(node, (callee) => isBeforeAllCallee(callee, bindings), parentOf))
      continue;
    context.report({ node, messageId: 'beforeAllDao' });
  }
}

function reportConcurrentUses(
  context: Context,
  bindings: TestDatabaseBindings,
  index: AstIndex,
): void {
  for (const node of index.nodesOfType('MemberExpression')) {
    if (node.type !== 'MemberExpression' || node.property.type !== 'Identifier') continue;
    if (node.computed || node.property.name !== 'concurrent') continue;
    if (!isBunTestApiReference(node.object, bindings)) continue;
    context.report({ node: node.property, messageId: 'concurrent' });
  }
}

function emptyScanState(flags: TestDatabaseScanFlags): TestDatabaseScanState {
  return {
    flags,
    bindings: {
      productionDaoBindings: new Set(),
      bunTestBindings: new Set(),
      bunTestNamespaces: new Set(),
      beforeAllBindings: new Set(),
    },
    state: { usesManagedHook: false },
  };
}

export const testDatabaseBoundaries = defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          infrastructureImports: { type: 'array', items: { type: 'string' } },
        },
      },
    ],
    messages: {
      beforeAllDao:
        'Do not use production DAO bindings from beforeAll when useIsolatedTestDatabase is active; arrange in beforeEach or the test body.',
      concurrent: 'Concurrent Bun tests are not allowed in files that use useIsolatedTestDatabase.',
      container:
        'Only tests/setup/testDatabase.ts or tests/setup/testDatabase.bootstrap.ts may create a PostgreSQL container.',
      export: 'testDatabase.ts may export only useIsolatedTestDatabase.',
      generic: 'Generic test database query interfaces are not allowed.',
      import: 'Import only useIsolatedTestDatabase from tests/setup/testDatabase.ts.',
      infrastructure:
        'Test database infrastructure is available only from tests/setup/testDatabase.ts or tests/setup/testDatabase.bootstrap.ts.',
      unitImport: 'Unit tests must not import tests/setup/testDatabase.ts.',
    },
  },
  createOnce(context) {
    const optionsCache = createOptionsRefCache(
      (options: Readonly<Options>) =>
        new Set(v.parse(TestDatabaseOptionsSchema, options[0] ?? {}).infrastructureImports),
    );
    let relativePath = '';
    let infrastructureImports: ReadonlySet<string> = new Set();
    let scanState = emptyScanState({
      isTestOrE2eFile: false,
      isTestDatabaseSetup: false,
      isUnitTest: false,
    });

    return {
      before() {
        relativePath = projectPath(context);
        const isTestOrE2eFile =
          testsDirectoryPattern.test(relativePath) || e2eDirectoryPattern.test(relativePath);
        const isTestDatabaseSetup =
          relativePath === managedTestDatabasePath ||
          relativePath === managedTestDatabaseBootstrapPath;
        if (!isTestOrE2eFile && !isTestDatabaseSetup) {
          return false;
        }
        infrastructureImports = optionsCache.get(context.options);
        scanState = emptyScanState({
          isTestOrE2eFile,
          isTestDatabaseSetup,
          isUnitTest: unitTestsDirectoryPattern.test(relativePath),
        });
        return undefined;
      },
      ExportAllDeclaration(node) {
        reportSetupExports(context, node, relativePath === managedTestDatabasePath);
      },
      ExportDefaultDeclaration(node) {
        reportSetupExports(context, node, relativePath === managedTestDatabasePath);
      },
      ExportNamedDeclaration(node) {
        if (scanState.flags.isTestDatabaseSetup) {
          reportNamedSetupExports(context, node, relativePath);
        }
      },
      FunctionDeclaration(node) {
        if (scanState.flags.isTestOrE2eFile) {
          reportGenericName(context, node, node.id?.name ?? null);
        }
      },
      ImportDeclaration(node) {
        const { flags, bindings, state } = scanState;
        handleTestDatabaseImportDeclaration(context, node, {
          infrastructureImports,
          isTestOrE2eFile: flags.isTestOrE2eFile,
          isTestDatabaseSetup: flags.isTestDatabaseSetup,
          isUnitTest: flags.isUnitTest,
          bunTestBindings: bindings.bunTestBindings,
          bunTestNamespaces: bindings.bunTestNamespaces,
          beforeAllBindings: bindings.beforeAllBindings,
          productionDaoBindings: bindings.productionDaoBindings,
          state,
        });
      },
      NewExpression(node) {
        reportForbiddenContainer(
          context,
          node,
          scanState.flags.isTestOrE2eFile,
          scanState.flags.isTestDatabaseSetup,
        );
      },
      VariableDeclarator(node) {
        if (scanState.flags.isTestOrE2eFile && node.id.type === 'Identifier') {
          reportGenericName(context, node, node.id.name);
        }
      },
      after() {
        if (!scanState.state.usesManagedHook) {
          return;
        }
        const { bindings } = scanState;
        const namespace = bindings.bunTestNamespaces.size > 0;
        const beforeAll =
          bindings.productionDaoBindings.size > 0 &&
          (namespace || bindings.beforeAllBindings.size > 0);
        const source = context.sourceCode.text;
        const concurrent =
          (namespace || bindings.bunTestBindings.size > 0) &&
          (source.includes('concurrent') || source.includes('\\u'));
        if (!beforeAll && !concurrent) return;
        const index = astIndex(context.sourceCode.ast);
        if (beforeAll) reportBeforeAllDaoUses(context, bindings, index);
        if (concurrent) reportConcurrentUses(context, bindings, index);
      },
    };
  },
});
