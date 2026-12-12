import type { Context, ESTree, Scope } from '@oxlint/plugins';

export function literal(node: ESTree.Node | undefined) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0)
    return node.quasis[0]?.value.cooked;
  return undefined;
}

function property(node: ESTree.Node, computed = false) {
  return !computed && node.type === 'Identifier' ? node.name : literal(node);
}

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>;

function definition(context: Context, node: Identifier) {
  for (let scope: Scope | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name);
    if (variable) return variable.defs[0];
  }
  return undefined;
}

function identifier(context: Context, node: Identifier) {
  const def = definition(context, node);
  if (def) {
    if (def.parent?.type !== 'ImportDeclaration') return undefined;
    const source = def.parent.source.value.replace(/^node:/u, '');
    const name = def.node.type === 'ImportSpecifier' ? property(def.node.imported) : undefined;
    return name ? source + '.' + name : source;
  }
  if (node.name === 'Bun') return 'bun';
  if (['expect', 'test', 'it', 'describe'].includes(node.name)) return 'vitest.' + node.name;
  if (node.name === 'JSON' || node.name === 'fetch') return node.name;
  return undefined;
}

export function importedModule(context: Context, node: ESTree.Node): string | undefined {
  if (node.type === 'MemberExpression') return importedModule(context, node.object);
  const parent = node.type === 'Identifier' ? definition(context, node)?.parent : undefined;
  return parent?.type === 'ImportDeclaration' ? parent.source.value : undefined;
}

// Resolve imports at their use site so parameter names cannot impersonate runner APIs.
export function binding(context: Context, node: ESTree.Node): string | undefined {
  if (node.type === 'Identifier') return identifier(context, node);
  if (node.type === 'MemberExpression') {
    const name = property(node.property, node.computed);
    const root = binding(context, node.object);
    if (root && name) return root + '.' + name;
  }
  return undefined;
}

export function runnerMethod(context: Context, node: ESTree.Node) {
  return /^(?:bun:test|vitest)\.(\w+)$/u.exec(binding(context, node) ?? '')?.[1];
}
