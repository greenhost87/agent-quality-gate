import { isAbsolute } from 'node:path';
import * as v from 'valibot';

import {
  applyConfiguredRule,
  type OxlintRuleSetting,
  type CheckHint,
  type Diagnostic,
} from 'agent-quality-gate/shared/preset';

function canonicalExternalOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) &&
      url.origin === value &&
      url.username === '' &&
      url.password === '' &&
      !/[*?{}]/u.test(value)
    );
  } catch {
    return false;
  }
}

function projectRelativeDirectory(value: string): boolean {
  return (
    (value.length === 0 || !isAbsolute(value)) &&
    !value.includes('\\') &&
    (value.length === 0 ||
      value
        .split('/')
        .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..'))
  );
}

function projectRelativeConfig(value: string): boolean {
  return (
    projectRelativeDirectory(value) &&
    !value.includes(':') &&
    !value.includes('\0') &&
    /\.[cm]?[jt]s$/u.test(value)
  );
}

const ConfigSchema = v.object({
  e2eDirectory: v.optional(v.pipe(v.string(), v.check(projectRelativeDirectory)), ''),
  configPath: v.optional(
    v.pipe(
      v.string(),
      v.check(projectRelativeConfig, 'Use a scope-relative Playwright configuration file path'),
    ),
  ),
  externalMockOrigins: v.optional(
    v.array(v.pipe(v.string(), v.check(canonicalExternalOrigin))),
    [],
  ),
  processRunnerImports: v.optional(v.array(v.pipe(v.string(), v.minLength(1))), []),
});

const HINT_RULE_IDS = new Set([
  'playwright/e2e-runner',
  'playwright/e2e-black-box',
  'playwright/config',
]);

export function hintsForDiagnostics(diagnostics: readonly Diagnostic[]): CheckHint[] {
  return diagnostics.some((diagnostic) => HINT_RULE_IDS.has(diagnostic.ruleId ?? ''))
    ? [
        {
          kind: 'document',
          id: 'playwright-e2e',
          body: `# playwright-e2e\n\nUse Playwright end-to-end tests for user-visible behavior. Keep tests black-box, configure baseURL and webServer, and mock only canonical external origins.\n`,
        },
      ]
    : [];
}

export function parsePresetConfig(raw: object | undefined): PlaywrightGateConfig | undefined {
  const result = v.safeParse(ConfigSchema, raw);
  return result.success ? result.output : undefined;
}

export function validatePresetConfig(raw: object): string | undefined {
  const parsed = v.safeParse(ConfigSchema, raw);
  if (parsed.success) return undefined;
  const field = v.getDotPath(parsed.issues[0]) ?? 'option';
  return field === 'configPath'
    ? 'configPath must be a scope-relative configuration file path'
    : field + ' is invalid';
}

export function applyConfiguredRules(
  rules: Record<string, OxlintRuleSetting>,
  config: object,
): void {
  const parsed = parsePresetConfig(config);
  if (parsed === undefined) {
    return;
  }
  const options = {
    e2eDirectory: parsed.e2eDirectory,
    externalMockOrigins: [...parsed.externalMockOrigins],
    processRunnerImports: [...parsed.processRunnerImports],
  };
  const { configPath } = parsed;
  applyConfiguredRule(rules, 'playwright/e2e-runner', {
    ...options,
    ...(configPath === undefined ? {} : { configPath }),
  });
  if (configPath !== undefined) {
    applyConfiguredRule(rules, 'playwright/config', { configPath });
  }
  applyConfiguredRule(rules, 'playwright/e2e-black-box', options);
  applyConfiguredRule(rules, 'playwright/external-network-only', options);
}

export type PlaywrightGateConfig = v.InferOutput<typeof ConfigSchema>;
