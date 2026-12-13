import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/database/oxlint/dao-boundaries.ts';

const run = fixtureRuleRunner(plugin, resolve(import.meta.dir, '../../../.quality-fixtures'));

export async function runRule(
  fixture: string,
  entry: string,
  rule: 'database/dao-boundaries' | 'database/test-database-boundaries',
  driver?: string,
) {
  return run(
    fixture,
    entry,
    rule,
    rule === 'database/test-database-boundaries'
      ? [
          {
            infrastructureImports: [
              'pg',
              '@testcontainers/postgresql',
              'testcontainers',
              'node-pg-migrate',
            ],
          },
        ]
      : driver
        ? [{ driver }]
        : [],
  );
}
