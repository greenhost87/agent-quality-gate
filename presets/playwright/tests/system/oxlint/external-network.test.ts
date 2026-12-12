import { expect, test } from 'bun:test';
import { runRule } from './run-rule.ts';
import {
  applyConfiguredRules,
  parsePresetConfig,
} from 'agent-quality-gate/internal/presets/playwright/gate-config.ts';
import type { OxlintRuleSetting } from 'agent-quality-gate/shared/oxlint';

const rule = 'playwright/external-network-only';
const options = {
  externalMockOrigins: ['https://payments.example.com', 'wss://payments.example.com'],
};

test('rejects application, ambiguous and detached interception', async () => {
  const result = await runRule('external-network/invalid', 'tests/e2e/orders.pw.ts', rule, options);
  expect(result).toHaveLength(9);
});

test('allows only trusted explicit external origins including HAR and websocket routing', async () => {
  const result = await runRule('external-network/valid', 'tests/e2e/orders.pw.ts', rule, options);
  expect(result).toEqual([]);
});

test('default policy allows no substitutions', async () => {
  const result = await runRule('external-network/valid', 'tests/e2e/orders.pw.ts', rule);
  expect(result).toHaveLength(4);
});

test('trusted config maps valid origins and rejects wildcard hosts', () => {
  const rules: Record<string, OxlintRuleSetting> = { [rule]: 'error' };
  applyConfiguredRules(rules, options);
  expect(rules[rule]).toEqual([
    'error',
    {
      e2eDirectory: '',
      externalMockOrigins: options.externalMockOrigins,
      processRunnerImports: [],
    },
  ]);
  expect(parsePresetConfig({ externalMockOrigins: ['https://*.example.com'] })).toBeUndefined();
  expect(
    parsePresetConfig({ externalMockOrigins: ['https://payments.example.com/path'] }),
  ).toBeUndefined();
});
