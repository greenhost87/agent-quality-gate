import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/bun-parse/oxlint/index.ts';

const run = fixtureRuleRunner(plugin, resolve(import.meta.dir, '../../../.quality-fixtures'));

export type RuleOptions = { mode: 'typeof-only' | 'off' };
export async function runRule(
  fixture: string,
  entry: string,
  rule:
    | 'bun-parse/no-raw-json-parse'
    | 'bun-parse/no-handmade-json-types'
    | 'bun-parse/no-typeof-object'
    | 'bun-parse/scripts-boundaries',
  options?: RuleOptions,
) {
  return run(
    fixture,
    entry,
    rule,
    rule === 'bun-parse/scripts-boundaries'
      ? [{ scriptDirectories: ['scripts'] }]
      : options
        ? [options]
        : [],
  );
}
