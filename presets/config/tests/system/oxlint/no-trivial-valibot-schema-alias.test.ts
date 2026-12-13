import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'config/no-trivial-valibot-schema-alias';
const messageFragment = 'Do not export trivial valibot schema alias';

async function expectAccepted(fixture: string) {
  const result = await runRule(
    `no-trivial-valibot-schema-alias/valid/${fixture}`,
    'schema.ts',
    rule,
  );
  expect(result).toEqual([]);
}

test('no-trivial-valibot-schema-alias reports each exported string, array and optional alias once', async () => {
  const result = await runRule(
    'no-trivial-valibot-schema-alias/invalid/exported-aliases',
    'schema.ts',
    rule,
  );
  const names = ['NameSchema', 'StringArraySchema', 'OptionalNameSchema'];
  expect(result).toHaveLength(names.length);
  for (const [index, name] of names.entries())
    expect(result[index]).toContain(messageFragment + ' "' + name + '"');
});

test('no-trivial-valibot-schema-alias allows non-exported local aliases', async () => {
  await expectAccepted('non-exported-alias');
});

test('no-trivial-valibot-schema-alias allows trivial builders inside exported domain objects', async () => {
  await expectAccepted('domain-object');
});

test('no-trivial-valibot-schema-alias allows exported pipe with constraints', async () => {
  await expectAccepted('non-empty-pipe');
});
