import * as v from 'valibot';

import {
  applyConfiguredRule,
  type OxlintRuleSetting,
  type CheckHint,
  type Diagnostic,
} from 'agent-quality-gate/shared/preset';

import * as sqlite from './sqlite/sqlite-paths.ts';

export function hintsForDiagnostics(diagnostics: readonly Diagnostic[]): CheckHint[] {
  return diagnostics.some(
    (diagnostic) =>
      diagnostic.ruleId === 'database/dao-boundaries' ||
      diagnostic.ruleId === 'database/test-database-boundaries',
  )
    ? [
        {
          kind: 'document',
          id: 'database-boundary',
          body: `# database-boundary\n\nUse an already production-reachable module for Arrange and observation. Do not create or expand a DAO solely for a test. Keep query-result handling in the DAO and define empty-list semantics before dynamic SQL.\n`,
        },
      ]
    : [];
}

const PostgresConfigSchema = v.object({
  driver: v.optional(v.picklist(['bun-sql', 'pg', 'postgres.js'])),
  infrastructureImports: v.optional(v.array(v.pipe(v.string(), v.minLength(1))), []),
});

type DatabaseGateConfig =
  | v.InferOutput<typeof PostgresConfigSchema>
  | ({ engine: 'sqlite' } & sqlite.SqlitePaths);

function isSqlite(config: object): boolean {
  return 'engine' in config && config.engine === 'sqlite';
}

export function resolveManagedFileDestination(destination: string, config: object): string {
  return isSqlite(config) ? sqlite.resolveManagedFileDestination(destination, config) : destination;
}

export function parsePresetConfig(raw: object | undefined): DatabaseGateConfig | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (isSqlite(raw)) return { engine: 'sqlite', ...sqlite.parseSqlitePaths(raw) };
  const parsed = v.safeParse(PostgresConfigSchema, raw);
  return parsed.success ? parsed.output : undefined;
}

export function applyConfiguredRules(
  rules: Record<string, OxlintRuleSetting>,
  config: object,
): void {
  const parsed = parsePresetConfig(config);
  if (parsed === undefined) return;
  if ('engine' in parsed) {
    const { databaseDirectory, testDatabasePath } = parsed;
    if (databaseDirectory === undefined && testDatabasePath === undefined) return;
    const paths = { databaseDirectory, testDatabasePath };
    applyConfiguredRule(rules, 'database/sqlite-boundaries', paths);
    applyConfiguredRule(rules, 'database/sqlite-test-boundaries', paths);
  } else {
    if (parsed.driver !== undefined) {
      applyConfiguredRule(rules, 'database/dao-boundaries', { driver: parsed.driver });
    }
    applyConfiguredRule(rules, 'database/test-database-boundaries', {
      infrastructureImports: [...parsed.infrastructureImports],
    });
  }
}
