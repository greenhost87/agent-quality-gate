import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { PresetPolicy } from '#system/config/project-policy/project-policy.js';
import { PackagePolicySchema } from '#system/config/project-policy/project-policy.js';
import { canonicalizePath } from '#system/process/files/paths.js';
import { loadPresetGateConfigModule } from '#system/presets/load-preset-gate-config.js';
import type {
  PresetOxlintOverride,
  ResolvedPresetContract,
} from '#system/presets/preset-contract.types.js';
import {
  applyConfiguredRule,
  type OxlintRuleSetting,
} from '#system/presets/write-oxlint-config.js';
import { opaqueCheckResult } from './check-result.js';
import * as v from 'valibot';

async function allowedBoundaryRules(contract: ResolvedPresetContract) {
  const allowed = new Set<string>();
  for (const preset of contract.activated) {
    const config = await loadPresetGateConfigModule(preset);
    for (const name of config?.boundaryRules ?? []) allowed.add(name);
  }
  return allowed;
}
function configureTests(
  policy: PresetPolicy,
  rules: Record<string, OxlintRuleSetting>,
  overrides: PresetOxlintOverride[],
  prefix: string,
) {
  const testDirectories = policy.testDirectories ?? [];
  if (testDirectories.length || policy.testRunner === 'vitest') {
    applyConfiguredRule(rules, 'aqg/no-inline-multiline-test-data', { testDirectories });
    applyConfiguredRule(rules, 'aqg/no-production-test-substitution', {
      testDirectories,
      vitest: policy.testRunner === 'vitest',
    });
  }
  const extensions = '.{js,jsx,ts,tsx,cjs,mjs,cts,mts}';
  const additional = testDirectories.map((dir) => prefix + '/' + dir + '/**/*' + extensions);
  if (policy.testRunner === 'vitest') {
    overrides.push({
      files: [
        prefix + '/**/*.{test,spec,pw}' + extensions,
        prefix + '/**/{test,tests,spec,specs,__tests__,e2e}/**/*' + extensions,
        ...additional,
      ],
      globals: { vi: 'readonly' },
      rules: {},
    });
  }
  for (const override of overrides) {
    if (
      Object.hasOwn(override.rules, 'aqg-jest/no-production-test-substitution') ||
      Object.hasOwn(override.rules, 'test-quality/no-unit-io')
    ) {
      override.files.push(...additional);
    }
  }
}

export async function projectOverrides(
  projectRoot: string,
  policy: PresetPolicy,
  contract: ResolvedPresetContract,
  rules: Record<string, OxlintRuleSetting>,
  overrides: PresetOxlintOverride[],
) {
  if (!v.is(PackagePolicySchema, policy))
    return opaqueCheckResult(
      2,
      'Invalid package policy. Use exact relative paths for boundaryFiles and testDirectories.',
    );
  const root = canonicalizePath(projectRoot);
  const prefix = root.replace(/[\\!*?[\]{}]/gu, '\\$&');
  configureTests(policy, rules, overrides, prefix);
  const result: PresetOxlintOverride[] = (policy.lintOverrides ?? []).map((override) => ({
    ...override,
    files: override.files.map((file) => prefix + '/' + file.replace(/^\.\//u, '')),
  }));
  if (!policy.boundaryFiles) return result;
  const allowed = await allowedBoundaryRules(contract);
  for (const [id, files] of Object.entries(policy.boundaryFiles)) {
    if (!allowed.has(id))
      return opaqueCheckResult(2, 'No active preset permits boundaryFiles for ' + id);
    for (const file of files) {
      const path = join(root, file);
      if (canonicalizePath(path) !== path || !statSync(path, { throwIfNoEntry: false })?.isFile())
        return opaqueCheckResult(2, 'Expected existing boundary file without symlinks: ' + file);
    }
    result.push({ files: files.map((file) => prefix + '/' + file), rules: { [id]: 'off' } });
  }
  return result;
}
