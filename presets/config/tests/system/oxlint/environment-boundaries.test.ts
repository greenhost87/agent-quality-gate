import { expect, test } from 'bun:test';
import { runRule } from './run-rule.ts';

const rule = 'config/environment-boundaries';
const errorMessage = 'Access environment variables only through system/config/environment.ts.';

async function expectAccess(fixture: string, entry: string, count = 1) {
  const result = await runRule(
    `environment-boundaries/${count === 0 ? 'valid' : 'invalid'}/${fixture}`,
    entry,
    rule,
  );
  expect(result).toEqual(Array.from({ length: count }, () => errorMessage));
}

test('environment boundaries report each process.env access outside the environment module', async () => {
  const entry = 'system/orders/service.ts';
  await Promise.all([
    expectAccess('process-env-read', entry, 2),
    expectAccess('process-env-assign', entry),
    expectAccess('process-env-delete', entry),
    expectAccess('process-bracket-env', entry),
  ]);
});

test('environment boundaries reject destructuring env in declarations and assignments', async () => {
  await expectAccess('destructure-env', 'tests/setup.ts', 2);
});

test('environment boundaries allow process.env access inside the environment module', async () => {
  await expectAccess('env-module', 'system/config/environment.ts', 0);
});
