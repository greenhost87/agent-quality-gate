import { createRequire } from 'node:module';
import { defineRule, type Context, type ESTree } from '@oxlint/plugins';
import { unitFile } from './resources.ts';
import { binding, importedModule, runnerMethod } from './bindings.ts';

function checkAssertions(context: Context) {
  return context.options[0] === 'all' || unitFile(context);
}

function constant(node: ESTree.Node) {
  return (
    node.type === 'Literal' || (node.type === 'TemplateLiteral' && node.expressions.length === 0)
  );
}

function builtinOnly(context: Context, actual: ESTree.Node, expected: ESTree.Node) {
  if (actual.type !== 'CallExpression' || !constant(expected) || !actual.arguments.every(constant))
    return false;
  return /^(?:JSON\.(?:parse|stringify)|path\.(?:join|basename|dirname|extname|normalize))$/u.test(
    binding(context, actual.callee) ?? '',
  );
}

// Limit dependency checks to a single assertion. Project helpers and setup can change the contract.
function dependencyOnly(
  context: Context,
  node: ESTree.CallExpression,
  actual: ESTree.Node,
  expected: ESTree.Node,
) {
  if (
    actual.type !== 'CallExpression' ||
    !constant(expected) ||
    !actual.arguments.length ||
    !actual.arguments.every(constant)
  )
    return false;
  const parent = node.parent;
  const block = parent.type === 'ExpressionStatement' ? parent.parent : undefined;
  const callback =
    block?.type === 'BlockStatement' && block.body.length === 1 ? block.parent : parent;
  if (callback.type !== 'ArrowFunctionExpression' && callback.type !== 'FunctionExpression')
    return false;
  const test = callback.parent;
  if (test.type !== 'CallExpression' || test.arguments[1] !== callback) return false;
  const method = runnerMethod(context, test.callee);
  if ((method !== 'it' && method !== 'test') || !checkAssertions(context)) return false;
  const source = importedModule(context, actual.callee);
  if (!source || !/^(?:@[\w.-]+\/)?[a-z0-9]/u.test(source)) return false;
  try {
    return createRequire(context.filename)
      .resolve(source)
      .replaceAll('\\', '/')
      .includes('/node_modules/');
  } catch {
    return false;
  }
}

function roundTrip(context: Context, actual: ESTree.Node, expected: ESTree.Node) {
  if (actual.type !== 'CallExpression' || binding(context, actual.callee) !== 'JSON.parse')
    return false;
  const inner = actual.arguments[0];
  if (inner?.type !== 'CallExpression' || binding(context, inner.callee) !== 'JSON.stringify')
    return false;
  const value = inner.arguments[0];
  return (
    actual.arguments.length === 1 &&
    inner.arguments.length === 1 &&
    value?.type === 'Identifier' &&
    expected.type === 'Identifier' &&
    value.name === expected.name
  );
}

function returnsFromTest(context: Context, node: ESTree.Node): boolean {
  for (let current = node; current.type !== 'Program'; current = current.parent) {
    if (current.type === 'FunctionDeclaration') return false;
    if (current.type !== 'ArrowFunctionExpression' && current.type !== 'FunctionExpression')
      continue;
    const call = current.parent;
    if (call.type !== 'CallExpression' || !call.arguments.includes(current)) return false;
    const { callee } = call;
    const target = callee.type === 'CallExpression' ? callee.callee : callee;
    const name = binding(context, target.type === 'TaggedTemplateExpression' ? target.tag : target);
    return /^(?:bun:test|vitest)\.(?:test|it)(?:\.|$)/u.test(name ?? '');
  }
  return false;
}

// A saved or forwarded expectation can still receive a matcher later.
function discardedExpectation(context: Context, node: ESTree.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  switch (parent.type) {
    case 'MemberExpression':
      return parent.object === node && discardedExpectation(context, parent);
    case 'AwaitExpression':
    case 'ChainExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
      return discardedExpectation(context, parent);
    case 'UnaryExpression':
      return parent.operator === 'void';
    case 'ArrowFunctionExpression':
    case 'ReturnStatement':
      return returnsFromTest(context, parent);
    default:
      return parent.type === 'ExpressionStatement';
  }
}

export const requireExpectMatcher = defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      missing:
        'Call a matcher after expect(...), for example .toEqual(expected). A second argument does not compare the result.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!discardedExpectation(context, node)) return;
        const name = binding(context, node.callee);
        if (name && /^(?:bun:test|vitest)\.expect(?:\.(?:soft|poll))?$/u.test(name))
          context.report({ node, messageId: 'missing' });
      },
    };
  },
});

export const noTrivialAssertion = defineRule({
  meta: {
    type: 'problem',
    schema: [{ type: 'string', enum: ['unit', 'all'] }],
    messages: {
      trivial:
        'Assert an observable result from project code. This comparison checks only its inputs.',
      dependency:
        'This unit test calls only a dependency with literal inputs. Exercise the project code that uses it.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (
          callee.type !== 'MemberExpression' ||
          callee.property.type !== 'Identifier' ||
          callee.computed ||
          !['toBe', 'toEqual', 'toStrictEqual'].includes(callee.property.name)
        )
          return;
        const call = callee.object;
        if (call.type !== 'CallExpression' || runnerMethod(context, call.callee) !== 'expect')
          return;
        const actual = call.arguments[0];
        const expected = node.arguments[0];
        if (!actual || !expected) return;
        if (
          (constant(actual) && constant(expected)) ||
          (actual.type === 'Identifier' &&
            expected.type === 'Identifier' &&
            actual.name === expected.name) ||
          builtinOnly(context, actual, expected) ||
          roundTrip(context, actual, expected)
        )
          context.report({ node, messageId: 'trivial' });
        else if (dependencyOnly(context, node, actual, expected))
          context.report({ node, messageId: 'dependency' });
      },
    };
  },
});

export const noDuplicateCase = defineRule({
  meta: {
    type: 'problem',
    schema: [{ type: 'string', enum: ['unit', 'all'] }],
    messages: {
      duplicate: 'Same test body in this scope. Keep one case or check a distinct outcome.',
    },
  },
  createOnce(context) {
    const seen = new Map<ESTree.Node, Set<string>>();
    return {
      before() {
        seen.clear();
        return checkAssertions(context);
      },
      CallExpression(node) {
        const callback = node.arguments[1];
        if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression')
          return;
        if (node.arguments[0]?.type !== 'Literal' || callback.params.length !== 0) return;
        const method = runnerMethod(context, node.callee);
        if (method !== 'test' && method !== 'it') return;
        const parent = node.parent;
        if (parent.type !== 'ExpressionStatement') return;
        const scope = parent.parent;
        const bodies = seen.get(scope) ?? new Set<string>();
        const body = context.sourceCode.getText(callback.body);
        if (bodies.has(body)) context.report({ node, messageId: 'duplicate' });
        bodies.add(body);
        seen.set(scope, bodies);
      },
    };
  },
});
