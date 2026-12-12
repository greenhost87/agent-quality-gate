import { type Context, type ESTree, type Variable } from '@oxlint/plugins';

import {
  importSource,
  isTypeOnlyImport,
  isTypeOnlySpecifier,
  productionDaoBindingImportPattern,
} from './dao-boundaries-shared.ts';
import {
  enclosingObject,
  isDirectCallTarget,
  namespaceReferenceIsDirectCall,
} from './dao-operation-call-targets.ts';
import { astIndex, astParentOf } from 'agent-quality-gate/shared/oxlint';
import { type AstParentOf, unwrapExpression } from 'agent-quality-gate/shared/oxlint';

export const daoImportKinds = ['named', 'namespace'] as const;
export type DaoImportKind = (typeof daoImportKinds)[number];
type FunctionBinding = {
  node: ESTree.ArrowFunctionExpression | ESTree.Function;
  variable: Variable;
};

function isProductionDaoSource(source: string | null): source is string {
  return (
    source !== null &&
    productionDaoBindingImportPattern.test(source) &&
    !source.includes('.dao.types')
  );
}

function isRuntimeDaoReexport(
  node: ESTree.ExportAllDeclaration | ESTree.ExportNamedDeclaration,
): boolean {
  const source = node.source && typeof node.source.value === 'string' ? node.source.value : null;
  if (!isProductionDaoSource(source) || node.exportKind === 'type') {
    return false;
  }
  return (
    node.type === 'ExportAllDeclaration' ||
    node.specifiers.some((specifier) => specifier.exportKind !== 'type')
  );
}

export interface DaoOperationScan {
  imports: ReadonlyMap<string, DaoImportKind>;
  objects: readonly ESTree.ObjectExpression[];
  needsScope: boolean;
}

function collectRuntimeDaoImports(
  statement: ESTree.ImportDeclaration,
  imports: Map<string, DaoImportKind>,
): void {
  if (isTypeOnlyImport(statement) || !isProductionDaoSource(importSource(statement))) return;
  for (const specifier of statement.specifiers) {
    if (isTypeOnlySpecifier(specifier)) continue;
    const kind = specifier.type === 'ImportNamespaceSpecifier' ? 'namespace' : 'named';
    imports.set(specifier.local.name, kind);
  }
}

export function prepareDaoOperationScan(program: ESTree.Program): DaoOperationScan | null {
  const imports = new Map<string, DaoImportKind>();
  let reexports = false;
  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      collectRuntimeDaoImports(statement, imports);
    } else if (
      (statement.type === 'ExportAllDeclaration' || statement.type === 'ExportNamedDeclaration') &&
      isRuntimeDaoReexport(statement)
    ) {
      reexports = true;
    }
  }
  if (!reexports && imports.size === 0) return null;
  const objects = imports.size > 0 ? exportedObjectRoots(program) : [];
  return { imports, objects, needsScope: objects.length > 0 };
}

// A direct call is safe even if a local declaration shadows the import.
// Resolve bindings before reporting any other use or tracing an exported object.
export function checkDaoReference(
  scan: DaoOperationScan,
  node: Extract<ESTree.Node, { type: 'Identifier' | 'JSXIdentifier' }>,
): void {
  if (scan.needsScope) return;
  const kind = scan.imports.get(node.name);
  if (!kind) return;
  const parent = astParentOf(node);
  if (
    parent?.type === 'ImportSpecifier' ||
    parent?.type === 'ImportDefaultSpecifier' ||
    parent?.type === 'ImportNamespaceSpecifier'
  ) {
    return;
  }
  scan.needsScope = !isDaoCall(node, kind, astParentOf);
}

function isDaoCall(node: ESTree.Node, kind: DaoImportKind, parentOf: AstParentOf): boolean {
  if (node.type !== 'Identifier') return false;
  return kind === 'namespace'
    ? namespaceReferenceIsDirectCall(node, parentOf)
    : isDirectCallTarget(node, parentOf);
}

function runtimeImportKind(node: ESTree.ImportDeclaration, name: string): DaoImportKind | null {
  if (isTypeOnlyImport(node)) {
    return null;
  }
  const specifier = node.specifiers.find((candidate) => candidate.local.name === name);
  if (!specifier || isTypeOnlySpecifier(specifier)) {
    return null;
  }
  return specifier.type === 'ImportNamespaceSpecifier' ? 'namespace' : 'named';
}

function collectDaoImportBindings(
  context: Context,
  program: ESTree.Program,
): Map<Variable, DaoImportKind> {
  const bindings = new Map<Variable, DaoImportKind>();
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration') {
      continue;
    }
    if (!isProductionDaoSource(importSource(statement))) {
      continue;
    }
    for (const variable of context.sourceCode.getDeclaredVariables(statement)) {
      const kind = runtimeImportKind(statement, variable.name);
      if (kind !== null) {
        bindings.set(variable, kind);
      }
    }
  }
  return bindings;
}

function reportOnce(
  context: Context,
  reported: Set<ESTree.Node>,
  node: ESTree.Node,
  messageId: string,
): void {
  if (reported.has(node)) {
    return;
  }
  reported.add(node);
  context.report({ node, messageId });
}

function reportInvalidDaoBindingReferences(
  context: Context,
  bindings: ReadonlyMap<Variable, DaoImportKind>,
  reported: Set<ESTree.Node>,
  parentOf: AstParentOf,
): void {
  for (const [variable, kind] of bindings) {
    for (const reference of variable.references) {
      const identifier = reference.identifier;
      if (isDaoCall(identifier, kind, parentOf)) {
        continue;
      }
      reportOnce(
        context,
        reported,
        enclosingObject(identifier, parentOf) ?? identifier,
        'daoOperationValue',
      );
    }
  }
}

function reportRuntimeDaoReexports(
  context: Context,
  program: ESTree.Program,
  reported: Set<ESTree.Node>,
): void {
  for (const statement of program.body) {
    if (statement.type !== 'ExportAllDeclaration' && statement.type !== 'ExportNamedDeclaration') {
      continue;
    }
    const source =
      statement.source && typeof statement.source.value === 'string'
        ? statement.source.value
        : null;
    if (!isProductionDaoSource(source) || statement.exportKind === 'type') {
      continue;
    }
    if (
      statement.type === 'ExportNamedDeclaration' &&
      statement.specifiers.length > 0 &&
      statement.specifiers.every((specifier) => specifier.exportKind === 'type')
    ) {
      continue;
    }
    reportOnce(context, reported, statement.source ?? statement, 'daoOperationValue');
  }
}

function declaredVariable(context: Context, node: ESTree.Node, name: string): Variable | undefined {
  return context.sourceCode.getDeclaredVariables(node).find((candidate) => candidate.name === name);
}

function functionBinding(context: Context, node: ESTree.Node): FunctionBinding | null {
  if (node.type === 'FunctionDeclaration' && node.id) {
    const variable = declaredVariable(context, node, node.id.name);
    return variable ? { node, variable } : null;
  }
  if (
    node.type === 'VariableDeclarator' &&
    node.id.type === 'Identifier' &&
    node.init &&
    (node.init.type === 'ArrowFunctionExpression' || node.init.type === 'FunctionExpression')
  ) {
    const variable = declaredVariable(context, node, node.id.name);
    return variable ? { node: node.init, variable } : null;
  }
  return null;
}

function collectFunctionBindings(context: Context, program: ESTree.Program): FunctionBinding[] {
  const bindings: FunctionBinding[] = [];
  for (const node of astIndex(program).runtimeNodes()) {
    const binding = functionBinding(context, node);
    if (binding) {
      bindings.push(binding);
    }
  }
  return bindings;
}

function referenceIsInside(
  root: ESTree.Node,
  identifier: ESTree.Node,
  parentOf: AstParentOf,
): boolean {
  for (let current: ESTree.Node | null = identifier; current != null; current = parentOf(current)) {
    if (current === root) {
      return true;
    }
  }
  return false;
}

function subtreeContainsReference(
  root: ESTree.Node,
  references: ReadonlySet<ESTree.Node>,
  parentOf: AstParentOf,
): boolean {
  for (const reference of references) {
    if (referenceIsInside(root, reference, parentOf)) {
      return true;
    }
  }
  return false;
}

function daoBackedReferenceNodes(
  daoBindings: ReadonlyMap<Variable, DaoImportKind>,
  functions: readonly FunctionBinding[],
  parentOf: AstParentOf,
): Set<ESTree.Node> {
  const references = new Set<ESTree.Node>();
  for (const variable of daoBindings.keys()) {
    for (const reference of variable.references) {
      references.add(reference.identifier);
    }
  }
  const taintedFunctions = new Set<Variable>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const candidate of functions) {
      if (
        taintedFunctions.has(candidate.variable) ||
        !subtreeContainsReference(candidate.node, references, parentOf)
      ) {
        continue;
      }
      taintedFunctions.add(candidate.variable);
      for (const reference of candidate.variable.references) {
        references.add(reference.identifier);
      }
      changed = true;
    }
  }
  return references;
}

function addNamedExports(names: Set<string>, statement: ESTree.ExportNamedDeclaration): void {
  if (statement.source !== null) {
    return;
  }
  if (statement.declaration?.type === 'VariableDeclaration') {
    for (const declaration of statement.declaration.declarations) {
      if (declaration.id.type === 'Identifier') {
        names.add(declaration.id.name);
      }
    }
    return;
  }
  for (const specifier of statement.specifiers) {
    if (specifier.local.type === 'Identifier') {
      names.add(specifier.local.name);
    }
  }
}

function addDefaultExport(
  names: Set<string>,
  objects: ESTree.ObjectExpression[],
  statement: ESTree.ExportDefaultDeclaration,
): void {
  if (statement.declaration.type === 'Identifier') {
    names.add(statement.declaration.name);
    return;
  }
  const declaration = unwrapExpression(statement.declaration);
  if (declaration.type === 'ObjectExpression') {
    objects.push(declaration);
  }
}

function topLevelVariableDeclaration(
  statement: ESTree.Statement,
): ESTree.VariableDeclaration | null {
  const declaration =
    statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  return declaration?.type === 'VariableDeclaration' ? declaration : null;
}

function exportedObjectInitializer(
  item: ESTree.VariableDeclarator,
  exportedNames: ReadonlySet<string>,
): ESTree.ObjectExpression | null {
  if (item.id.type !== 'Identifier' || !exportedNames.has(item.id.name) || !item.init) {
    return null;
  }
  const initializer = unwrapExpression(item.init);
  return initializer.type === 'ObjectExpression' ? initializer : null;
}

function exportedObjectRoots(program: ESTree.Program): ESTree.ObjectExpression[] {
  const exportedNames = new Set<string>();
  const directObjects: ESTree.ObjectExpression[] = [];
  for (const statement of program.body) {
    if (statement.type === 'ExportNamedDeclaration') {
      addNamedExports(exportedNames, statement);
    }
    if (statement.type === 'ExportDefaultDeclaration') {
      addDefaultExport(exportedNames, directObjects, statement);
    }
  }
  for (const statement of program.body) {
    const declaration = topLevelVariableDeclaration(statement);
    if (declaration) {
      for (const item of declaration.declarations) {
        const object = exportedObjectInitializer(item, exportedNames);
        if (object) {
          directObjects.push(object);
        }
      }
    }
  }
  return directObjects;
}

function reportExportedDaoFacades(
  context: Context,
  program: ESTree.Program,
  bindings: ReadonlyMap<Variable, DaoImportKind>,
  reported: Set<ESTree.Node>,
  parentOf: AstParentOf,
  objects: readonly ESTree.ObjectExpression[],
): void {
  if (bindings.size === 0 || objects.length === 0) return;
  const references = daoBackedReferenceNodes(
    bindings,
    collectFunctionBindings(context, program),
    parentOf,
  );
  for (const object of objects) {
    if (subtreeContainsReference(object, references, parentOf)) {
      reportOnce(context, reported, object, 'daoOperationFacade');
    }
  }
}

export function inspectDaoOperationUsage(
  context: Context,
  program: ESTree.Program,
  scan: DaoOperationScan,
): void {
  // Oxlint attaches parents. Only build an index for parsers without parent links.
  const parentOf: AstParentOf = (node) =>
    node === program ? null : (astParentOf(node) ?? astIndex(program).parentOf(node));
  const reported = new Set<ESTree.Node>();
  if (!scan.needsScope) {
    reportRuntimeDaoReexports(context, program, reported);
    return;
  }
  const bindings = collectDaoImportBindings(context, program);
  reportInvalidDaoBindingReferences(context, bindings, reported, parentOf);
  reportRuntimeDaoReexports(context, program, reported);
  reportExportedDaoFacades(context, program, bindings, reported, parentOf, scan.objects);
}
