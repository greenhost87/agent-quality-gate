import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'config/no-valibot-custom';
const customMessage =
  'Do not use valibot custom schemas. Prefer structural schemas (object, union, lazy, pipe + check).';
const importMessage =
  'Do not import custom from valibot. Prefer structural schemas (object, union, lazy, pipe + check).';

async function violations(fixture: string) {
  return runRule(`no-valibot-custom/invalid/${fixture}`, 'schema.ts', rule);
}

test('no-valibot-custom reports each namespace v.custom call once', async () => {
  expect(await violations('namespace-custom')).toEqual([customMessage, customMessage]);
});

test('no-valibot-custom rejects named custom() calls', async () => {
  expect(await violations('named-custom-call')).toEqual([importMessage, customMessage]);
});

test('no-valibot-custom rejects importing custom even without a call', async () => {
  expect(await violations('named-custom-import')).toEqual([importMessage]);
});

test('no-valibot-custom allows a field named custom validated by pipe and check', async () => {
  const result = await runRule('no-valibot-custom/valid/structural-schema', 'schema.ts', rule);
  expect(result).toEqual([]);
});
