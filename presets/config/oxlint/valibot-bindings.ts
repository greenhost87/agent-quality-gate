import type { Context, ESTree } from '@oxlint/plugins';
import * as v from 'valibot';

const VALIBOT_SOURCES = new Set(['valibot', 'valibot/']);
const CONFIG_BINDINGS_PROP = Symbol.for('agent-quality-gate.valibot.configBindings');

const ValibotBindingsSchema = v.object({
  namespaces: v.instance(Set),
  named: v.instance(Map),
});

function mayUseValibot(text: string, marker: 'custom' | 'export'): boolean {
  if (!text.includes('import')) return false;
  if (marker === 'custom') {
    // Identifiers allow Unicode escapes, including in namespace member names.
    if (!/\bcustom\b/u.test(text) && !text.includes('\\u')) return false;
  } else if (!text.includes('export') || !text.includes('const')) {
    return false;
  }
  // An escaped module name must start with a literal prefix of "valibot" before its first escape.
  return text.includes('valibot') || /["'](?:v|va|val|vali|valib|valibo)?\\/u.test(text);
}

function isValibotSource(source: string): boolean {
  return VALIBOT_SOURCES.has(source) || source.startsWith('valibot/');
}

function collectFromImportDeclaration(
  statement: ESTree.ImportDeclaration,
  namespaces: Set<string>,
  named: Map<string, string>,
): void {
  if (typeof statement.source.value !== 'string' || !isValibotSource(statement.source.value)) {
    return;
  }
  for (const specifier of statement.specifiers) {
    if (
      specifier.type === 'ImportNamespaceSpecifier' ||
      specifier.type === 'ImportDefaultSpecifier'
    ) {
      namespaces.add(specifier.local.name);
      continue;
    }
    const imported = specifier.imported;
    if (!('name' in imported)) {
      continue;
    }
    named.set(specifier.local.name, imported.name);
  }
}

function buildValibotBindings(program: ESTree.Program): ValibotBindings {
  const namespaces = new Set<string>();
  const named = new Map<string, string>();

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      collectFromImportDeclaration(statement, namespaces, named);
    }
  }

  return { namespaces, named };
}

function isValibotBindings(value: unknown): value is ValibotBindings {
  return v.is(ValibotBindingsSchema, value);
}

function collectValibotBindings(program: ESTree.Program): ValibotBindings {
  const cached: unknown = Reflect.get(program, CONFIG_BINDINGS_PROP);
  if (isValibotBindings(cached)) {
    return cached;
  }
  const built = buildValibotBindings(program);
  Reflect.set(program, CONFIG_BINDINGS_PROP, built);
  return built;
}

export function createValibotScan(context: Context, marker: 'custom' | 'export') {
  let bindings: ValibotBindings = { namespaces: new Set(), named: new Map() };
  return {
    before: () => {
      if (!mayUseValibot(context.sourceCode.text, marker)) return false;
      bindings = collectValibotBindings(context.sourceCode.ast);
      return undefined;
    },
    get bindings() {
      return bindings;
    },
  };
}

export function calleeExportName(callee: ESTree.Node, bindings: ValibotBindings): string | null {
  if (callee.type === 'Identifier') {
    return bindings.named.get(callee.name) ?? null;
  }
  if (callee.type !== 'MemberExpression' || callee.computed) {
    return null;
  }
  if (callee.object.type !== 'Identifier' || !bindings.namespaces.has(callee.object.name)) {
    return null;
  }
  if (callee.property.type !== 'Identifier') {
    return null;
  }
  return callee.property.name;
}

export function isValibotCustomImport(specifier: ESTree.ImportSpecifier, source: string): boolean {
  if (!isValibotSource(source)) {
    return false;
  }
  const imported = specifier.imported;
  return 'name' in imported && imported.name === 'custom';
}

export type ValibotBindings = {
  namespaces: ReadonlySet<string>;
  named: ReadonlyMap<string, string>;
};
