import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Glob } from 'bun';
import type { CallExpression, Statement, Expression } from 'oxc-parser';
import { loadOxcParser } from '#system/process/oxc-parser/oxc-parser.js';
import { readTextFileSync } from '#system/process/files/files.js';

function importedNames(body: readonly Statement[], imported: string, source?: string): Set<string> {
  const names = new Set<string>();
  for (const statement of body) {
    if (
      statement.type !== 'ImportDeclaration' ||
      (source !== undefined && statement.source.value !== source)
    )
      continue;
    for (const spec of statement.specifiers) {
      if (
        spec.type === 'ImportSpecifier' &&
        spec.imported.type === 'Identifier' &&
        spec.imported.name === imported
      )
        names.add(spec.local.name);
    }
  }
  return names;
}

function isDescribe({ callee }: CallExpression, names: ReadonlySet<string>): boolean {
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    names.has(callee.object.name) &&
    callee.property.name === 'describe'
  );
}

function skipsTest(expression: Expression, names: ReadonlySet<string>): boolean {
  if (expression.type === 'AwaitExpression') return skipsTest(expression.argument, names);
  if (expression.type !== 'CallExpression') return false;
  const { callee, arguments: args } = expression;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.object.type !== 'Identifier' ||
    !names.has(callee.object.name)
  )
    return false;
  if (callee.property.name !== 'skip' && callee.property.name !== 'fixme') return false;
  const condition = args[0];
  return !condition || (condition.type === 'Literal' && condition.value === true);
}

function record(call: CallExpression, names: ReadonlySet<string>, titles: Set<string>): void {
  const { callee, arguments: args } = call;
  const title = args[0];
  const body = args.at(-1);
  if (body?.type !== 'ArrowFunctionExpression' && body?.type !== 'FunctionExpression') return;
  if (!body.body) return;
  if (isDescribe(call, names) && body.body.type === 'BlockStatement') {
    collect(body.body.body, names, titles);
    return;
  }
  if (
    callee.type !== 'Identifier' ||
    !names.has(callee.name) ||
    title?.type !== 'Literal' ||
    typeof title.value !== 'string'
  )
    return;
  if (body.body.type === 'BlockStatement') {
    const statements = body.body.body.filter((statement) => statement.type !== 'EmptyStatement');
    if (
      !statements.length ||
      statements.some(
        (statement) =>
          (statement.type === 'ExpressionStatement' && skipsTest(statement.expression, names)) ||
          (statement.type === 'ReturnStatement' &&
            statement.argument &&
            skipsTest(statement.argument, names)),
      )
    )
      return;
  } else if (skipsTest(body.body, names)) return;
  titles.add(title.value);
}

function collect(body: readonly Statement[], names: ReadonlySet<string>, links: Set<string>): void {
  for (const statement of body) {
    if (statement.type === 'ExpressionStatement' && statement.expression.type === 'CallExpression')
      record(statement.expression, names, links);
  }
}

export function playwrightLinks(root: string, directory = 'tests/e2e') {
  const parser = loadOxcParser();
  const links = new Set<string>();
  const scenarios = new Set<string>();
  const titles = new Set<string>();
  const files = new Glob('**/*.{pw,spec}.{ts,js,tsx,jsx}');
  const cwd = join(root, directory);
  if (!existsSync(cwd)) return { links, scenarios };
  for (const file of files.scanSync({ cwd, onlyFiles: true, followSymlinks: false })) {
    const parsed = parser.parseSync(file, readTextFileSync(join(cwd, file)));
    if (parsed.errors[0]) throw new Error(`${file}: ${parsed.errors[0].message}`);
    const body = parsed.program.body;
    if (/\.scenario\.pw\.[jt]sx?$/u.test(file))
      collect(body, importedNames(body, 'scenario'), scenarios);
    else collect(body, importedNames(body, 'test', '@playwright/test'), titles);
  }
  for (const title of titles)
    for (const word of title.split(/\s+/u)) {
      if (word.startsWith('@aqg:')) links.add(word.slice(5));
    }
  return { links, scenarios };
}
