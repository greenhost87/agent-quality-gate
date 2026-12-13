import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'bun-parse/no-typeof-object';
const typeofObjectMessage = 'Replace typeof … "object" checks with v.parse(Schema, value).';
const arrayIsArrayMessage = 'Replace Array.isArray(...) checks with v.parse(Schema, value).';
const plainObjectRecipeMessage = 'Replace plain-object guards with v.parse(Schema, value).';

const typeofOnly = { mode: 'typeof-only' } as const;
const disabled = { mode: 'off' } as const;

for (const [fixture, options, expected] of [
  ['inline-narrow', undefined, [typeofObjectMessage, arrayIsArrayMessage]],
  ['array-is-array', undefined, [arrayIsArrayMessage]],
  ['plain-object-recipe', undefined, [plainObjectRecipeMessage]],
  ['long-reordered-recipe', undefined, [plainObjectRecipeMessage, arrayIsArrayMessage]],
  ['two-recipes', undefined, [plainObjectRecipeMessage, plainObjectRecipeMessage]],
  ['inline-narrow', typeofOnly, [typeofObjectMessage]],
  ['plain-object-recipe', typeofOnly, [plainObjectRecipeMessage]],
  ['array-is-array', typeofOnly, []],
  ['inline-narrow', disabled, []],
  ['array-is-array', disabled, []],
  ['plain-object-recipe', disabled, []],
] as const) {
  test(fixture + ' in ' + (options?.mode ?? 'strict') + ' mode', async () => {
    const result = await runRule('no-typeof-object/invalid/' + fixture, 'utils.ts', rule, options);
    expect(result.toSorted()).toEqual(expected.toSorted());
  });
}

test('no-typeof-object allows valibot-only modules', async () => {
  expect(await runRule('no-typeof-object/valid/valibot-only', 'utils.ts', rule)).toEqual([]);
});

test('no-typeof-object checks plain-object recipes under tests/', async () => {
  const result = await runRule('no-typeof-object/valid/tests-home', 'tests/fixture.ts', rule);
  expect(result).toContain(plainObjectRecipeMessage);
});
