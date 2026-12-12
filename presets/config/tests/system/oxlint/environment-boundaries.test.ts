import { expect, test } from 'bun:test';
import { runRule } from './run-rule.ts';

const rule = 'config/environment-boundaries';
const errorMessage = 'Access environment variables only through system/config/environment.ts.';

async function expectRejected(fixture: string, entry: string, count = 1) {
  const result = await runRule(`environment-boundaries/invalid/${fixture}`, entry, rule);
  expect(result).toEqual(Array(count).fill(errorMessage));
}

test('environment boundaries report each process.env access outside the environment module', async () => {
  const entry = 'system/orders/service.ts';
  await Promise.all([
    expectRejected('process-env-read', entry, 2),
    expectRejected('process-env-assign', entry),
    expectRejected('process-env-delete', entry),
    expectRejected('process-bracket-env', entry),
  ]);
});

test('environment boundaries reject destructuring env in declarations and assignments', async () => {
  await expectRejected('destructure-env', 'tests/setup.ts', 2);
});

test('environment boundaries allow process.env access inside the environment module', async () => {
  const result = await runRule(
    'environment-boundaries/valid/env-module',
    'system/config/environment.ts',
    rule,
  );
  expect(result).toEqual([]);
});
