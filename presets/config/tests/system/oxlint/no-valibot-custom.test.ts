import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'config/no-valibot-custom';
const customMessage =
  'Do not use valibot custom schemas. Prefer structural schemas (object, union, lazy, pipe + check).';
const importMessage =
  'Do not import custom from valibot. Prefer structural schemas (object, union, lazy, pipe + check).';

for (const [fixture, expected] of Object.entries({
  'invalid/namespace-custom': [customMessage, customMessage],
  'invalid/named-custom-call': [importMessage, customMessage],
  'invalid/named-custom-import': [importMessage],
  'valid/structural-schema': [],
})) {
  test('no-valibot-custom ' + fixture, async () => {
    expect(await runRule('no-valibot-custom/' + fixture, 'schema.ts', rule)).toEqual(expected);
  });
}
