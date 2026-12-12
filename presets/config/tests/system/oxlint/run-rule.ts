import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/config/oxlint/index.ts';

export const runRule = fixtureRuleRunner(
  plugin,
  resolve(import.meta.dir, '../../../.quality-fixtures'),
);
