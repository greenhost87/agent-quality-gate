import { expect, test } from 'bun:test';

import { runRule } from '../support/run-rule.ts';

const rule = 'aqg/no-class';
const enabled = { suffixes: ['Error', 'Element'] };
const forbidden =
  'Classes are banned unless the superclass or class name ends with a configured suffix.';

async function expectRejected(fixture: string) {
  const result = await runRule(`no-class/invalid/${fixture}`, 'source.ts', rule, [enabled]);
  expect(result).toContain(forbidden);
}

async function expectAllowed(fixture: string) {
  const result = await runRule(`no-class/valid/${fixture}`, 'source.ts', rule, [enabled]);
  expect(result).toEqual([]);
}

test('no-class rejects classes that extend non-suffix bases when enabled', async () => {
  await expectRejected('extends-other');
});

test('no-class rejects class expressions when enabled', async () => {
  await expectRejected('class-expression');
});

test('no-class allows Error subclasses when enabled', async () => {
  await expectAllowed('error-subclass');
});

test('no-class allows HTMLElement subclasses when enabled', async () => {
  await expectAllowed('element-subclass');
});

test('no-class allows transitive *Error chains when enabled', async () => {
  await expectAllowed('transitive-error');
});

test('no-class ignores declare class when enabled', async () => {
  await expectAllowed('declare-class');
});
