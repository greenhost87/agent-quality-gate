import { posix } from 'node:path';
import type { Context, ESTree } from '@oxlint/plugins';

import type { AstParentOf } from 'agent-quality-gate/shared/oxlint';

export const daoImplementationPattern = /\.dao\.ts$/u;
export const daoFilePattern = /\.dao(?:\.[^/]+)*\.ts$/u;
export const daoImportPattern = /\.dao(?:\.ts)?$/u;
export const productionDaoBindingImportPattern = /\.dao(?:\.[cm]?[jt]s)?$/u;
export const connectionFilePattern = /(?:^|\/)connection(?:\.types)?\.ts$/u;
export const databaseConnectionImportPattern = /(?:^|\/)database\/connection(?:\.[cm]?[jt]s)?$/u;
export const managedTestDatabasePath = 'tests/setup/testDatabase.ts';
export const managedTestDatabaseBootstrapPath = 'tests/setup/testDatabase.bootstrap.ts';
export const managedMigratePath = 'system/database/migrate.ts';
const managedConnectionPath = 'system/database/connection.ts';
const managedDriverPath = 'system/database/driver';
export const managedMigrateSatellitePattern = /^system\/database\/migrate[-.].+\.ts$/u;
export const databaseResultHelperPattern =
  /^system\/database\/(?:dao-result|map-first-row)(?:\.[cm]?[jt]s)?$/u;
export const testFilePattern = /(?:^|\/)(?:specs|tests|__tests__)(?:\/|$)|\.(?:spec|test)\.[^/]+$/u;
export const validDaoPlacementPattern = /^[^/]+\/[^/]+\.dao(?:\.[^/]+)*\.ts$/u;
export const testsDirectoryPattern = /(?:^|\/)tests\//u;
export const e2eDirectoryPattern = /(?:^|\/)e2e\//u;
export const unitTestsDirectoryPattern = /(?:^|\/)tests\/unit\//u;
export const testDatabaseImportPattern = /(?:^|\/)testDatabase(?:\.[cm]?[jt]s)?$/u;
export const migrationImportPattern = /(?:^|\/)database\/migrate(?:\.[cm]?[jt]s)?$/u;
export const migrationPathPattern = /^migrations\//u;
export const bunTestApiNames = new Set(['test', 'it', 'describe']);
export const genericTestDatabaseInterfaceNames = new Set([
  'queryTestDatabase',
  'executeTestDatabaseQuery',
  'getClient',
  'sql',
  'pool',
]);
export const publicTestDatabaseExportNames = new Set(['useIsolatedTestDatabase']);

const sqlDdlPattern = /^\s*(?:CREATE(?:\s+OR\s+REPLACE)?|ALTER|DROP)\s+/iu;
const managedAdministrativeDdlPattern = /^\s*(?:CREATE|DROP)\s+DATABASE\b/iu;
const managedMigrationLedgerDdlPattern =
  /^\s*CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+schema_migrations\b/iu;
const daoClassNamePattern = /^[A-Z][A-Za-z0-9]*Dao$/u;

export function normalizedFilename(context: Context): string {
  return context.filename.replaceAll('\\', '/');
}

export function projectPath(context: Context): string {
  const root = context.cwd.replaceAll('\\', '/');
  const filename = normalizedFilename(context);
  return filename.startsWith(`${root}/`) ? filename.slice(root.length + 1) : filename;
}

export function daoFunctionDefault(node: ESTree.Node, parentOf: AstParentOf): boolean {
  let current: ESTree.Node = node;
  for (;;) {
    const parent = parentOf(current);
    if (parent == null) {
      return false;
    }
    if (
      parent.type === 'FunctionDeclaration' ||
      parent.type === 'FunctionExpression' ||
      parent.type === 'ArrowFunctionExpression'
    ) {
      return (parent.params as ESTree.Node[]).includes(current);
    }
    if (
      parent.type !== 'AssignmentPattern' &&
      parent.type !== 'RestElement' &&
      parent.type !== 'TSParameterProperty'
    ) {
      return false;
    }
    current = parent;
  }
}

export function importSpecifierName(specifier: ESTree.Node): string | null {
  return specifier.type === 'ImportSpecifier' && specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : null;
}

export function importSource(node: ESTree.ImportDeclaration): string | null {
  return typeof node.source.value === 'string' ? node.source.value : null;
}

function isCountPropertyKey(key: ESTree.Expression | ESTree.PrivateIdentifier): boolean {
  if (key.type === 'Identifier') {
    return key.name === 'count';
  }
  return key.type === 'Literal' && key.value === 'count';
}

export function sqlResultUsesCountMetadata(node: ESTree.TaggedTemplateExpression): boolean {
  if (node.tag.type !== 'Identifier' || node.tag.name !== 'sql') {
    return false;
  }
  const resultType = node.typeArguments?.params[0];
  if (resultType?.type !== 'TSTypeLiteral') {
    return false;
  }
  return resultType.members.some(
    (member) =>
      member.type === 'TSPropertySignature' && !member.computed && isCountPropertyKey(member.key),
  );
}

export function collectSqlLocalNames(program: ESTree.Program): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration') {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === 'ImportSpecifier' &&
        specifier.imported.type === 'Identifier' &&
        specifier.imported.name === 'sql'
      ) {
        names.add(specifier.local.name);
      }
    }
  }
  return names;
}

function isSqlReceiver(
  receiver: ESTree.Expression | ESTree.Super,
  sqlLocalNames: ReadonlySet<string>,
): boolean {
  return receiver.type === 'Identifier' && sqlLocalNames.has(receiver.name);
}

export function isUnsafeSqlMember(
  node: ESTree.MemberExpression,
  sqlLocalNames: ReadonlySet<string>,
): boolean {
  const isUnsafeProperty = node.computed
    ? node.property.type === 'Literal' && node.property.value === 'unsafe'
    : node.property.type === 'Identifier' && node.property.name === 'unsafe';
  if (!isUnsafeProperty) {
    return false;
  }
  return isSqlReceiver(node.object, sqlLocalNames);
}

export function isInsideFunction(node: ESTree.Node, parentOf: AstParentOf): boolean {
  let current: ESTree.Node | null = parentOf(node);
  while (current) {
    if (
      current.type === 'FunctionDeclaration' ||
      current.type === 'FunctionExpression' ||
      current.type === 'ArrowFunctionExpression'
    ) {
      return true;
    }
    current = parentOf(current);
  }
  return false;
}

export function isModuleScopeSqlUse(
  node: ESTree.Node,
  sqlLocalNames: ReadonlySet<string>,
  parentOf: AstParentOf,
): boolean {
  if (sqlLocalNames.size === 0 || isInsideFunction(node, parentOf)) {
    return false;
  }
  switch (node.type) {
    case 'TaggedTemplateExpression':
      return node.tag.type === 'Identifier' && sqlLocalNames.has(node.tag.name);
    case 'CallExpression':
      return node.callee.type === 'Identifier' && sqlLocalNames.has(node.callee.name);
    case 'MemberExpression':
      return isSqlReceiver(node.object, sqlLocalNames);
    default:
      return false;
  }
}

export function findImportedSpecifier(
  node: ESTree.ImportDeclaration,
  name: string,
): ESTree.Node | undefined {
  return node.specifiers.find((specifier) => importSpecifierName(specifier) === name);
}

function importsOnly(node: ESTree.ImportDeclaration, names: readonly string[]): boolean {
  return (
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => names.includes(importSpecifierName(specifier) ?? ''))
  );
}

export function isTypeOnlyImport(node: ESTree.ImportDeclaration): boolean {
  return node.importKind === 'type';
}

export function isTypeOnlySpecifier(specifier: ESTree.Node): boolean {
  return 'importKind' in specifier && specifier.importKind === 'type';
}

export function isDatabaseLifecycleImport(node: ESTree.ImportDeclaration): boolean {
  return importsOnly(node, ['closeDatabase']);
}

export function isTestDatabaseInfrastructureImport(
  node: ESTree.ImportDeclaration,
  source: string | null,
  infrastructureImports: ReadonlySet<string>,
): boolean {
  const importsDatabaseLifecycle =
    source &&
    databaseConnectionImportPattern.test(source) &&
    findImportedSpecifier(node, 'closeDatabase');
  return (
    (source !== null && infrastructureImports.has(source)) ||
    (source !== null && migrationImportPattern.test(source)) ||
    Boolean(importsDatabaseLifecycle)
  );
}

export function exportNames(node: ESTree.ExportNamedDeclaration): string[] {
  const declaration = node.declaration;
  if (
    declaration &&
    (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') &&
    declaration.id?.type === 'Identifier'
  ) {
    return [declaration.id.name];
  }
  if (node.declaration?.type === 'VariableDeclaration') {
    return node.declaration.declarations.flatMap((declaration) =>
      declaration.id.type === 'Identifier' ? [declaration.id.name] : [],
    );
  }
  return node.specifiers.flatMap((specifier) => {
    const names: string[] = [];
    if (specifier.local.type === 'Identifier') names.push(specifier.local.name);
    if (specifier.exported.type === 'Identifier') names.push(specifier.exported.name);
    return names;
  });
}

function stringNodeMatches(node: ESTree.Node, pattern: RegExp): boolean {
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return pattern.test(node.value);
  }
  return node.type === 'TemplateElement' && pattern.test(node.value.cooked ?? node.value.raw);
}

function isSqlDdlLiteral(node: ESTree.Node): boolean {
  return stringNodeMatches(node, sqlDdlPattern);
}

function isManagedAdministrativeDdlLiteral(node: ESTree.Node): boolean {
  return stringNodeMatches(node, managedAdministrativeDdlPattern);
}

function isManagedMigrationLedgerDdlLiteral(node: ESTree.Node): boolean {
  return stringNodeMatches(node, managedMigrationLedgerDdlPattern);
}

export function createsPostgreSqlContainer(node: ESTree.Node): boolean {
  return (
    node.type === 'NewExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'PostgreSqlContainer'
  );
}

export function isInsideCallbackOf(
  node: ESTree.Node,
  isTargetCallee: (callee: ESTree.Expression | ESTree.Super) => boolean,
  parentOf: AstParentOf,
): boolean {
  for (let ancestor = parentOf(node); ancestor != null; ancestor = parentOf(ancestor)) {
    if (ancestor.type !== 'ArrowFunctionExpression' && ancestor.type !== 'FunctionExpression') {
      continue;
    }
    const call = parentOf(ancestor);
    if (
      call?.type === 'CallExpression' &&
      isTargetCallee(call.callee) &&
      call.arguments.includes(ancestor)
    ) {
      return true;
    }
  }
  return false;
}

export function isIdentifierReference(node: ESTree.Node, parentOf: AstParentOf): boolean {
  if (node.type !== 'Identifier') {
    return false;
  }
  const parent = parentOf(node);
  if (parent == null) {
    return false;
  }
  if (isImportBindingIdentifier(parent, node)) {
    return false;
  }
  if (isNonComputedPropertyIdentifier(parent, node)) {
    return false;
  }
  if (isFunctionNameIdentifier(parent, node)) {
    return false;
  }
  if (parent.type === 'VariableDeclarator' && parent.id === node) {
    return false;
  }
  return true;
}

function isImportBindingIdentifier(parent: ESTree.Node, node: ESTree.Node): boolean {
  if (parent.type === 'ImportSpecifier' && (parent.imported === node || parent.local === node)) {
    return true;
  }
  if (parent.type === 'ImportDefaultSpecifier' && parent.local === node) {
    return true;
  }
  return parent.type === 'ImportNamespaceSpecifier' && parent.local === node;
}

function isNonComputedPropertyIdentifier(parent: ESTree.Node, node: ESTree.Node): boolean {
  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) {
    return true;
  }
  if (parent.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand) {
    return true;
  }
  return parent.type === 'MethodDefinition' && parent.key === node && !parent.computed;
}

function isFunctionNameIdentifier(parent: ESTree.Node, node: ESTree.Node): boolean {
  return (
    (parent.type === 'FunctionDeclaration' ||
      parent.type === 'FunctionExpression' ||
      parent.type === 'ArrowFunctionExpression') &&
    parent.id === node
  );
}

export function importsPrivateDriver(context: Context, source: string): boolean {
  if (!source.includes('driver')) return false;
  const importer = projectPath(context);
  if (importer === managedConnectionPath || importer === managedMigratePath) return false;
  const specifier = source.replace(/\.[cm]?[jt]s$/u, '');
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return posix.join(posix.dirname(importer), specifier) === managedDriverPath;
  }
  const path = specifier.startsWith('@/') ? specifier.slice(2) : specifier;
  return posix.normalize(path) === managedDriverPath;
}

export function reportInvalidImportSpecifier(
  context: Context,
  specifier: ESTree.Node | undefined,
  isInvalid: boolean,
  messageId: string,
): void {
  if (specifier && isInvalid) {
    context.report({ node: specifier, messageId });
  }
}

export function reportConnectionImport(
  context: Context,
  node: ESTree.ImportDeclaration,
  source: string | null,
  isDatabaseFile: boolean,
  databaseAccessIsInvalid: boolean,
): void {
  if (
    source &&
    databaseConnectionImportPattern.test(source) &&
    !isDatabaseFile &&
    !databaseAccessIsInvalid &&
    !isDatabaseLifecycleImport(node)
  ) {
    context.report({ node: node.source, messageId: 'connection' });
  }
}

export function reportDaoImport(
  context: Context,
  node: ESTree.ImportDeclaration,
  source: string | null,
  isProductionDaoImplementation: boolean,
): void {
  if (source && isProductionDaoImplementation && daoImportPattern.test(source)) {
    context.report({ node: node.source, messageId: 'dao' });
  }
}

export function reportSqlDdl(
  context: Context,
  node: ESTree.Node,
  isMigrationPath: boolean,
  isTestDatabaseSetup: boolean,
  isManagedMigrate: boolean,
): void {
  if (!isSqlDdlLiteral(node)) return;
  if (isMigrationPath) return;
  if (isManagedMigrate && isManagedMigrationLedgerDdlLiteral(node)) return;
  if (isTestDatabaseSetup && isManagedAdministrativeDdlLiteral(node)) return;
  context.report({ node, messageId: 'ddl' });
}

export function isDaoClassName(name: string | undefined): name is string {
  return typeof name === 'string' && daoClassNamePattern.test(name);
}
