import { expect, test } from 'bun:test';
import { preflight } from '../check.ts';

test('preflight reports invalid scenario settings before analysis', () => {
  expect(preflight('.', { requiredScenarios: [] })).toMatchObject({
    exitCode: 1,
    diagnostics: [{ ruleId: 'playwright-scenarios/config' }],
  });
});
