import { isAbsolute } from 'node:path';
import * as v from 'valibot';

const ScenarioIdSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/u, 'use a dotted or dashed lowercase scenario id'),
);

const ProjectPathSchema = v.pipe(
  v.string(),
  v.check(
    (value) =>
      value.length > 0 &&
      !isAbsolute(value) &&
      !value.includes('\\') &&
      value
        .split('/')
        .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..'),
  ),
);

const ConfigSchema = v.object({
  scenarioDirectory: v.optional(ProjectPathSchema, 'tests/e2e'),
  helperPath: v.optional(ProjectPathSchema, 'tests/support/aqg-scenario.helpers.ts'),
  requiredScenarios: v.optional(
    v.pipe(
      v.array(ScenarioIdSchema),
      v.minLength(1),
      v.check((ids) => new Set(ids).size === ids.length, 'scenario ids must be unique'),
    ),
  ),
});

export type PlaywrightScenariosConfig = v.InferOutput<typeof ConfigSchema>;

export function parsePresetConfig(raw: object | undefined): PlaywrightScenariosConfig | undefined {
  const result = v.safeParse(ConfigSchema, raw ?? {});
  return result.success ? result.output : undefined;
}

type RuleSetting =
  | string
  | readonly [string, object]
  | { severity: string; options?: object; phase?: string };

export function applyConfiguredRules(
  rules: Partial<Record<string, RuleSetting>>,
  config: object,
): void {
  const parsed = parsePresetConfig(config);
  const ruleId = 'playwright-scenarios/scenario-contract';
  const setting = rules[ruleId];
  if (parsed === undefined || setting === undefined) {
    return;
  }
  const options = {
    helperPath: parsed.helperPath,
    scenarioDirectory: parsed.scenarioDirectory,
  };
  if (typeof setting === 'string') {
    rules[ruleId] = [setting, options];
    return;
  }
  if ('severity' in setting) {
    rules[ruleId] = {
      severity: setting.severity,
      ...(setting.phase === undefined ? {} : { phase: setting.phase }),
      options,
    };
    return;
  }
  rules[ruleId] = [setting[0], options];
}

export function resolveManagedFileDestination(destination: string, config: object): string {
  const parsed = parsePresetConfig(config);
  if (parsed === undefined) {
    return destination;
  }
  if (destination === 'tests/support/aqg-scenario.helpers.ts') {
    return parsed.helperPath;
  }
  if (destination === 'tests/e2e/auth.example.scenario.pw.ts') {
    return `${parsed.scenarioDirectory}/auth.example.scenario.pw.ts`;
  }
  return destination;
}
