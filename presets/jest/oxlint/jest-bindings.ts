import { realpathSync } from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import type { Context, ESTree, Scope, Variable } from '@oxlint/plugins';

import { unwrapExpression } from 'agent-quality-gate/shared/oxlint';

// The injected Jest object has this origin even if @jest/globals is not installed.
export const JEST_GLOBALS = '@jest/globals';

type JestModuleOrigin = {
  source: string;
  members: string[];
  constructed: boolean;
};

export function staticModuleSpecifier(node: ESTree.Node | undefined): string | undefined {
  if (node?.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    const value = node.quasis[0]?.value;
    return value?.cooked ?? value?.raw;
  }
  return undefined;
}

export function propertyName(node: ESTree.Node, computed: boolean): string | undefined {
  if (!computed && node.type === 'Identifier') {
    return node.name;
  }
  return node.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined;
}

export function isExternalModule(source: string, filename: string): boolean {
  if (isBuiltin(source)) {
    return true;
  }
  try {
    const resolved = realpathSync(createRequire(filename).resolve(source));
    return resolved.replaceAll('\\', '/').includes('/node_modules/');
  } catch {
    return false;
  }
}

export function jestMethod(origin: JestModuleOrigin | undefined): string | undefined {
  if (
    origin?.source === JEST_GLOBALS &&
    !origin.constructed &&
    origin.members.length === 2 &&
    origin.members[0] === 'jest'
  ) {
    return origin.members[1];
  }
  return undefined;
}

function variableAt(
  context: Context,
  node: Extract<ESTree.Node, { type: 'Identifier' }>,
): Variable | undefined {
  for (let scope: Scope | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name);
    if (variable !== undefined) {
      return variable;
    }
  }
  return undefined;
}

function importOrigin(
  declaration: ESTree.ImportDeclaration,
  specifier: ESTree.Node,
): JestModuleOrigin | undefined {
  if (declaration.importKind === 'type') {
    return undefined;
  }
  let members: string[];
  switch (specifier.type) {
    case 'ImportDefaultSpecifier':
      members = ['default'];
      break;
    case 'ImportNamespaceSpecifier':
      members = [];
      break;
    case 'ImportSpecifier':
      if (specifier.importKind === 'type') return undefined;
      members = [propertyName(specifier.imported, false) ?? '*'];
      break;
    default:
      return undefined;
  }
  return { source: declaration.source.value, members, constructed: false };
}

function bindingOrigin(
  context: Context,
  variable: Variable,
  seen: Set<Variable>,
): JestModuleOrigin | undefined {
  for (const { node, parent } of variable.defs) {
    if (parent?.type === 'ImportDeclaration') {
      return importOrigin(parent, node);
    }
    if (node.type !== 'VariableDeclarator' || node.init === null) continue;
    const origin = jestModuleOrigin(context, node.init, seen);
    if (origin === undefined || node.id.type !== 'ObjectPattern') {
      return origin;
    }
    const property = node.id.properties.find(
      (entry) =>
        entry.type === 'Property' &&
        entry.value.type === 'Identifier' &&
        entry.value.name === variable.name,
    );
    const name =
      property?.type === 'Property' ? propertyName(property.key, property.computed) : undefined;
    return { ...origin, members: [...origin.members, name ?? '*'] };
  }
  return undefined;
}

function callOrigin(
  context: Context,
  node: ESTree.CallExpression | ESTree.NewExpression,
  seen: Set<Variable>,
): JestModuleOrigin | undefined {
  const callee = unwrapExpression(node.callee);
  const origin = jestModuleOrigin(context, callee, seen);
  const commonJsRequire =
    callee.type === 'Identifier' &&
    callee.name === 'require' &&
    (variableAt(context, callee)?.defs.length ?? 0) === 0;
  if (
    node.type === 'CallExpression' &&
    (commonJsRequire || jestMethod(origin) === 'requireActual')
  ) {
    const source = staticModuleSpecifier(node.arguments[0]);
    return source === undefined ? undefined : { source, members: [], constructed: false };
  }
  return origin === undefined ? undefined : { ...origin, constructed: true };
}

export function jestModuleOrigin(
  context: Context,
  expression: ESTree.Node,
  seen = new Set<Variable>(),
): JestModuleOrigin | undefined {
  const node = unwrapExpression(expression);
  if (node.type === 'MemberExpression') {
    const origin = jestModuleOrigin(context, node.object, seen);
    return origin === undefined
      ? undefined
      : {
          ...origin,
          members: [...origin.members, propertyName(node.property, node.computed) ?? '*'],
        };
  }
  if (node.type === 'CallExpression' || node.type === 'NewExpression') {
    return callOrigin(context, node, seen);
  }
  if (node.type !== 'Identifier') {
    return undefined;
  }
  const variable = variableAt(context, node);
  if (node.name === 'jest' && (variable?.defs.length ?? 0) === 0) {
    return { source: JEST_GLOBALS, members: ['jest'], constructed: false };
  }
  if (variable === undefined || seen.has(variable)) {
    return undefined;
  }
  seen.add(variable);
  return bindingOrigin(context, variable, seen);
}
