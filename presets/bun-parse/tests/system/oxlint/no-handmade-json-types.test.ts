import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'bun-parse/no-handmade-json-types';
const typeMessage = 'Replace generic JSON types and schemas with v.InferOutput<typeof Schema>.';

test.each([
  'classic-pair',
  'renamed-inline',
  'renamed-pair',
  'record-form',
  'valibot-json-value',
  'loose-parse-return',
  'loose-record-schema',
  'plain-object-predicate',
  'loose-object-return',
])('rejects %s', async (fixture) => {
  const result = await runRule('no-handmade-json-types/invalid/' + fixture, 'schema.ts', rule);
  expect(result).toContain(typeMessage);
});
test.each([
  'bun-valibot',
  'domain-types',
  'domain-schema-parser',
  'record-primitive-values',
  'nested-domain-record',
  'incomplete-union',
  'cyclic-schema-aliases',
])('allows %s', async (fixture) => {
  expect(await runRule('no-handmade-json-types/valid/' + fixture, 'schema.ts', rule)).toEqual([]);
});

test('no-handmade-json-types rejects qualified InferOutput of a loose schema', async () => {
  const result = await runRule(
    'no-handmade-json-types/invalid/qualified-infer-output',
    'schema.ts',
    rule,
  );
  expect(result.filter((text) => text === typeMessage)).toHaveLength(2);
});
