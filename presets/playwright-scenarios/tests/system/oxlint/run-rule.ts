import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/playwright-scenarios/oxlint/playwright-scenarios.ts';

const run = fixtureRuleRunner(plugin, resolve(import.meta.dir, '../../../.quality-fixtures'));

export async function runRule(fixture: string, sourceName = 'auth.scenario.pw.ts') {
  return run(fixture, 'tests/e2e/' + sourceName, 'playwright-scenarios/scenario-contract');
}
