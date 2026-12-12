import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

test('allows direct scenario declarations through the managed helper', async () => {
  const result = await runRule('scenario-contract/valid');
  expect(result).toEqual([]);
});

test('allows the raw Playwright runner in ordinary specs', async () => {
  const result = await runRule('scenario-contract/valid-ordinary', 'health.pw.ts');
  expect(result).toEqual([]);
});

test('requires managed scenarios to use the scenario filename lane', async () => {
  const result = await runRule('scenario-contract/invalid/scenario-placement', 'auth.pw.ts');
  expect(result.join('\n')).toContain('must be declared in tests/e2e/**/*.scenario.pw.ts');
});

test.each([
  ['direct-runner', 'not the raw Playwright test runner'],
  ['invalid-call', 'lowercase.dotted-id'],
  ['skipped', 'Do not call scenario methods'],
  ['reserved-metadata', 'AQG phase metadata is reserved'],
  ['fake-helper', 'must import the managed scenario helper'],
])('rejects %s', async (fixture, message) => {
  const result = await runRule(`scenario-contract/invalid/${fixture}`);
  expect(result.join('\n')).toContain(message);
});
