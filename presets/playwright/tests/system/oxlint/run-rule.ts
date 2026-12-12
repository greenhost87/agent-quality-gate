import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/playwright/oxlint/playwright.ts';

const run = fixtureRuleRunner(plugin, resolve(import.meta.dir, '../../../.quality-fixtures'));

export function runRule(
  fixture: string,
  entry: string,
  rule: string,
  options?: { externalMockOrigins: string[] },
) {
  const boundaryOptions =
    rule === 'playwright/config'
      ? options
      : {
          e2eDirectory: 'tests/e2e',
          externalMockOrigins: [],
          processRunnerImports: [],
          ...options,
        };
  return run(fixture, entry, rule, boundaryOptions ? [boundaryOptions] : []);
}
