import { describe, expect, it } from 'bun:test';

import { applyConfiguredRule } from '#system/presets/write-oxlint-config.ts';
import type { OxlintRuleSetting } from '#system/presets/write-oxlint-config.ts';

describe('applyConfiguredRule', () => {
  const options = { allowed: ['a.ts'] };
  const cases: [string, OxlintRuleSetting, OxlintRuleSetting][] = [
    ['applies options to string severity as a tuple', 'error', ['error', options]],
    [
      'keeps phase when applying options to object form',
      { severity: 'error', phase: 'boundaries' },
      { severity: 'error', phase: 'boundaries', options },
    ],
    ['replaces tuple options and keeps severity', ['warn', { stale: true }], ['warn', options]],
  ];
  for (const [title, setting, expected] of cases) {
    it(title, () => {
      const rules: Record<string, OxlintRuleSetting> = { 'example/rule': setting };
      applyConfiguredRule(rules, 'example/rule', options);
      expect(rules['example/rule']).toEqual(expected);
    });
  }
  it('no-ops when the rule is missing', () => {
    const rules: Record<string, OxlintRuleSetting> = {};
    applyConfiguredRule(rules, 'example/rule', { allowed: ['a.ts'] });
    expect(rules).toEqual({});
  });
});
