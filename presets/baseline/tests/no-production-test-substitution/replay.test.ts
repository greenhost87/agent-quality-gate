import { expect, test } from 'bun:test';
import { parseSync } from 'oxc-parser';

import { createBenchRuleContext, requireCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import rule from 'agent-quality-gate/internal/presets/baseline/oxlint/rules/no-production-test-substitution.ts';

test('ordinary Bun assertions and local mutations need no scope lookup', () => {
  const context = createBenchRuleContext('aqg/no-production-test-substitution');
  context.state.filename = '/bench/ordinary.test.ts';
  context.state.code =
    "import { expect } from 'bun:test'; expect(42).toBe(42); const item = { n: 0 }; item.n++;";
  context.state.program = parseSync(context.filename, context.state.code).program;
  const sourceCode = {
    ...context.sourceCode,
    getScope() {
      throw new Error('unexpected scope lookup');
    },
  };
  const visitors = requireCreateOnceRule(rule)({ ...context, sourceCode });
  expect(visitors.before?.()).not.toBe(false);
  const statement = context.state.program.body[1];
  if (statement?.type !== 'ExpressionStatement' || statement.expression.type !== 'CallExpression')
    throw new Error('expected a test assertion');
  const visit = visitors.CallExpression;
  if (typeof visit !== 'function') throw new Error('missing call visitor');
  Reflect.apply(visit, undefined, [statement.expression]);
  const declaration = context.state.program.body[2];
  const update = context.state.program.body[3];
  if (declaration?.type !== 'VariableDeclaration' || update?.type !== 'ExpressionStatement') {
    throw new Error('expected a local declaration and update');
  }
  for (const [visitor, node] of [
    [visitors.VariableDeclarator, declaration.declarations[0]],
    [visitors.UpdateExpression, update.expression],
  ] as const) {
    if (typeof visitor !== 'function') throw new Error('missing mutation visitor');
    Reflect.apply(visitor, undefined, [node]);
  }
  visitors.after?.();
  expect(context.state.reports).toEqual([]);
});
