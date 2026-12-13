import type { OxlintRuleSetting } from 'agent-quality-gate/shared/oxlint';
import { expect, test } from 'bun:test';

import {
  applyConfiguredRules,
  parsePresetConfig,
  resolveManagedFileDestination,
} from '../gate-config.ts';

test('accepts empty config and optional trusted settings', () => {
  expect(parsePresetConfig({})).toEqual({
    helperPath: 'tests/support/aqg-scenario.helpers.ts',
    scenarioDirectory: 'tests/e2e',
  });
  expect(
    parsePresetConfig({
      requiredScenarios: ['auth.login-success', 'checkout.payment-declined'],
    }),
  ).toEqual({
    helperPath: 'tests/support/aqg-scenario.helpers.ts',
    scenarioDirectory: 'tests/e2e',
    requiredScenarios: ['auth.login-success', 'checkout.payment-declined'],
  });
});

test('applies configured project paths to lint and managed files', () => {
  const config = {
    scenarioDirectory: 'specs/ui',
    helperPath: 'specs/support/scenario.ts',
  };
  const rules: Record<string, OxlintRuleSetting> = {
    'playwright-scenarios/scenario-contract': 'error',
  };
  applyConfiguredRules(rules, config);
  expect(rules).toEqual({
    'playwright-scenarios/scenario-contract': [
      'error',
      {
        helperPath: 'specs/support/scenario.ts',
        scenarioDirectory: 'specs/ui',
      },
    ],
  });
  expect(resolveManagedFileDestination('tests/support/aqg-scenario.helpers.ts', config)).toBe(
    'specs/support/scenario.ts',
  );
  expect(resolveManagedFileDestination('tests/e2e/auth.example.scenario.pw.ts', config)).toBe(
    'specs/ui/auth.example.scenario.pw.ts',
  );
});

test('rejects duplicate, informal, empty, and relative trusted settings', () => {
  expect(parsePresetConfig({ requiredScenarios: [] })).toBeUndefined();
  expect(
    parsePresetConfig({ requiredScenarios: ['auth.login-success', 'auth.login-success'] }),
  ).toBeUndefined();
  expect(parsePresetConfig({ requiredScenarios: ['Login works'] })).toBeUndefined();
});
