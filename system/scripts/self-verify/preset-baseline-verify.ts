import { join } from 'node:path';

import * as v from 'valibot';
import { readJsonFile } from '#system/process/files/files.ts';
import {
  LintOverridesSchema,
  type LintOverride,
} from '#system/config/project-policy/project-policy.js';
import { executeVerify } from '#system/gate/run/execute-verify.js';
import type { ToolRunner, VerifyRequest } from '#system/gate/run/execute-verify.js';
import { parsePresetManifest } from '#system/presets/parse-preset-manifest.js';
import { oxlintRuleIdsFromManifest } from '#system/presets/write-oxlint-config.js';
import { runLocalPresetSteps } from '#system/gate/public-verify/preset-verify-result.js';
import {
  streamResultFromVerifyResult,
  type StreamResult,
} from '#system/gate/public-verify/verify-streams.js';
import { withLocalPresetExecutionRoot } from './local-preset-root.js';
import { ensurePresetDependencies, LOCAL_REPOSITORY_PRESET_NAMES } from './preset-pack-run.js';
import { listPresetPackageNames, resolveProjectRoot } from './repo-walk.js';

const PRESETS_DIRECTORY = 'presets';

/** Optional presets activated when self-checking each in-repo preset package. */
export const LOCAL_PRESET_PACKAGE_VERIFY_PRESETS = [
  'bun-parse',
  'config',
  'database',
  'layout',
  'playwright',
] as const;

const PRESET_PACKAGE_ENTRIES = [
  'check.ts',
  'gate-config.ts',
  '*.ts',
  'payload/**/*.ts',
  'examples/**/*.ts',
  'oxlint/**/*.{ts,mjs}',
] as const;

const PRESET_PACKAGE_IGNORE_PATTERNS = [
  '.quality-fixtures/**',
  'fixture/**',
  'migrations/**',
] as const;

const PRESET_PACKAGE_FALLOW_IGNORE_DEPENDENCIES = [
  '@testcontainers/postgresql',
  'agent-quality-gate',
  'testcontainers',
  '@oxlint/plugins',
  'oxc-parser',
  'valibot',
] as const;

export function listLocalPresetPackageNames(projectRoot: string): string[] {
  const root = resolveProjectRoot(projectRoot);
  return listPresetPackageNames(join(root, PRESETS_DIRECTORY)).filter((name) =>
    LOCAL_REPOSITORY_PRESET_NAMES.has(name),
  );
}

export async function localPresetPackageVerifyRequest(
  projectRoot: string,
  presetName: string,
  executionRoot?: string,
): Promise<VerifyRequest> {
  const root = resolveProjectRoot(projectRoot);
  const packageRoot = executionRoot ?? join(root, PRESETS_DIRECTORY, presetName);
  // The package lint task checks rule implementations and installation templates
  // in their native context. Keep the package rules enabled for all tests.
  const implementationFiles =
    presetName === 'baseline'
      ? ['gate-config.ts', 'oxlint/**/*.ts']
      : presetName === 'config' || presetName === 'database'
        ? ['payload/**/*.ts']
        : [];
  const overrides: LintOverride[] = [];
  if (implementationFiles.length > 0) {
    const manifest = await parsePresetManifest(join(packageRoot, 'manifest.json'));
    overrides.push({
      files: implementationFiles,
      rules: Object.fromEntries(
        oxlintRuleIdsFromManifest(manifest).map((id) => [id, 'off' as const]),
      ),
    });
  }
  const entries: string[] = [...PRESET_PACKAGE_ENTRIES];
  if (presetName === 'database') {
    entries.push('sqlite/payload/**/*.ts', 'sqlite/examples/**/*.ts');
    const config = await readJsonFile(
      join(packageRoot, 'oxlint.json'),
      v.object({ overrides: LintOverridesSchema }),
    );
    overrides.push(...config.overrides);
  }
  return {
    projectRoot: packageRoot,
    entries,
    lintOverrides: [
      ...overrides,
      {
        files: ['check.ts', 'gate-config.ts'],
        rules: {
          'eslint-js/no-restricted-syntax': [
            'error',
            {
              selector: 'ExportNamedDeclaration[source], ExportAllDeclaration[source]',
              message: 'Do not re-export from another module.',
            },
          ],
        },
      },
    ],
    ignorePatterns: [...PRESET_PACKAGE_IGNORE_PATTERNS],
    fallowIgnoreDependencies: [...PRESET_PACKAGE_FALLOW_IGNORE_DEPENDENCIES],
    presets: [...LOCAL_PRESET_PACKAGE_VERIFY_PRESETS],
    skipPresetProjectChecks: true,
    presetConfig: {
      baseline: { maxInlineParameterObjectMembers: 3 },
    },
    okLabel: `preset package ${presetName}`,
  };
}

export async function verifyLocalPresetPackages(
  projectRoot: string,
  run?: ToolRunner,
): Promise<StreamResult> {
  const root = resolveProjectRoot(projectRoot);
  return runLocalPresetSteps(
    listLocalPresetPackageNames(root),
    async (presetName) =>
      withLocalPresetExecutionRoot(
        join(root, PRESETS_DIRECTORY),
        presetName,
        async (presetRoot) => {
          const sourceRoot = join(root, PRESETS_DIRECTORY, presetName);
          if (presetRoot !== sourceRoot) {
            const installFailure = await ensurePresetDependencies(presetRoot, presetName, 'verify');
            if (installFailure !== null) {
              return installFailure;
            }
          }
          return streamResultFromVerifyResult(
            await executeVerify(
              await localPresetPackageVerifyRequest(root, presetName, presetRoot),
              run,
            ),
          );
        },
      ),
    (presetName) => `verify: local preset "${presetName}" failed package verify\n`,
  );
}
