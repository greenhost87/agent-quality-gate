import { expect, test } from 'bun:test';

import { runRule } from '../support/run-rule.ts';

const rule = 'aqg/no-class';
const enabled = { suffixes: ['Error', 'Element'] };
const forbidden =
  'Classes are banned unless the superclass or class name ends with a configured suffix.';

test.each(['extends-other', 'class-expression'])('no-class rejects %s', async (fixture) => {
  const result = await runRule(`no-class/invalid/${fixture}`, 'source.ts', rule, [enabled]);
  expect(result).toContain(forbidden);
});
test.each(['error-subclass', 'element-subclass', 'transitive-error', 'declare-class'])(
  'no-class allows %s',
  async (fixture) => {
    const result = await runRule(`no-class/valid/${fixture}`, 'source.ts', rule, [enabled]);
    expect(result).toEqual([]);
  },
);
