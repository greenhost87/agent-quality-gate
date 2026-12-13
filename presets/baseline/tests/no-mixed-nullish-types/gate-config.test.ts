import { expect, it } from 'bun:test';

import {
  applyConfiguredRules,
  parsePresetConfig,
} from 'agent-quality-gate/internal/presets/baseline/gate-config.ts';
import type { OxlintRuleSetting } from 'agent-quality-gate/shared/oxlint';

for (const { rule, config, initial, configured } of [
  {
    rule: 'aqg/no-mixed-nullish-types',
    config: { noMixedNullishTypes: false },
    initial: 'error',
    configured: 'off',
  },
  {
    rule: 'aqg/no-nullish-except-undefined',
    config: { noNullishExceptUndefined: true },
    initial: 'off',
    configured: 'error',
  },
] as const) {
  it('applies the explicit flag for ' + rule, () => {
    expect(parsePresetConfig(config)).toEqual({ maxInlineParameterObjectMembers: -1, ...config });
    const rules: Record<string, OxlintRuleSetting> = { [rule]: initial };
    applyConfiguredRules(rules, config);
    expect(rules[rule]).toBe(configured);
  });
  it('keeps the default for ' + rule, () => {
    expect(parsePresetConfig({})).toBeUndefined();
    const rules: Record<string, OxlintRuleSetting> = { [rule]: initial };
    applyConfiguredRules(rules, {});
    expect(rules[rule]).toBe(initial);
  });
}
