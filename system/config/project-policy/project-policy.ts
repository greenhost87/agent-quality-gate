import * as v from 'valibot';

import { invalidProjectRelativeEntries } from '../entries/entries.js';

export const BaselinePresetSchema = v.union([
  v.literal(false),
  v.pipe(v.string(), v.check(isPresetName)),
]);

export function isPresetName(name: string): boolean {
  return name.trim() === name && /^[^/\\]+$/u.test(name) && name !== '.' && name !== '..';
}

export const TestRunnerSchema = v.picklist(['bun', 'jest', 'vitest']);

export function invalidIncludePaths(paths: readonly string[]): string | undefined {
  if (
    invalidProjectRelativeEntries(paths) !== undefined ||
    paths.some((path) => path.trim() !== path || /[!*?[\]{}]/u.test(path) || path.includes('\0'))
  ) {
    return 'includePaths must be a non-empty list of project-relative files or directories, not globs';
  }
  return undefined;
}

export const IncludePathsSchema = v.pipe(
  v.array(v.string()),
  v.check((paths) => invalidIncludePaths(paths) === undefined),
);

const SeveritySchema = v.picklist(['error', 'warn', 'off']);
const LintOverrideSchema = v.strictObject({
  files: v.pipe(
    v.array(v.string()),
    v.check((files) => invalidProjectRelativeEntries(files) === undefined),
  ),
  rules: v.record(
    v.string(),
    v.union([SeveritySchema, v.tuple([SeveritySchema, v.looseObject({})])]),
  ),
});

export const LintOverridesSchema = v.array(LintOverrideSchema);

export type LintOverride = v.InferOutput<typeof LintOverrideSchema>;
export type TestRunner = v.InferOutput<typeof TestRunnerSchema>;

const ExactPath = v.pipe(
  v.string(),
  v.check(
    (path) =>
      invalidIncludePaths([path]) === undefined &&
      !path.split('/').some((part) => part === '' || part === '.') &&
      !/[()|]/u.test(path),
  ),
);
const Globs = v.pipe(v.array(v.pipe(v.string(), v.nonEmpty())), v.minLength(1));
const CloneLength = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const FallowDuplicatesSchema = v.strictObject({
  ignore: v.optional(Globs),
  ignoreDefaults: v.optional(v.boolean()),
  ignoreSymlinks: v.optional(v.boolean()),
  mode: v.optional(v.picklist(['strict', 'mild', 'weak', 'semantic'])),
  near: v.optional(v.boolean()),
  minTokens: v.optional(CloneLength),
  minLines: v.optional(CloneLength),
  minOccurrences: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(2))),
});
const FallowRuleSetting = v.optional(v.picklist(['error', 'off']));
const FallowPolicySchema = v.strictObject({
  production: v.optional(v.strictObject({ ignore: Globs })),
  duplicates: v.optional(FallowDuplicatesSchema),
  ignoreDependencies: v.optional(
    v.array(v.pipe(v.string(), v.regex(/^[^\s*?[\]{}]+$/u, 'Use an exact package name'))),
  ),
  rules: v.optional(
    v.strictObject({
      'duplicate-exports': FallowRuleSetting,
      'unused-dependencies': FallowRuleSetting,
      'unused-dev-dependencies': FallowRuleSetting,
      'unused-optional-dependencies': FallowRuleSetting,
      'unlisted-dependencies': FallowRuleSetting,
      'type-only-dependencies': FallowRuleSetting,
      'test-only-dependencies': FallowRuleSetting,
    }),
  ),
  ignoreExports: v.optional(
    v.array(
      v.strictObject({
        file: v.pipe(v.string(), v.nonEmpty()),
        exports: v.pipe(
          Globs,
          v.check((names) => !names.includes('*')),
        ),
      }),
    ),
  ),
  overrides: v.optional(
    v.array(v.strictObject({ files: Globs, rules: v.record(v.string(), v.literal('error')) })),
  ),
  workspaces: v.optional(v.strictObject({ patterns: Globs })),
});
export type FallowPolicy = v.InferOutput<typeof FallowPolicySchema>;
export type FallowDuplicatesPolicy = v.InferOutput<typeof FallowDuplicatesSchema>;
export const PackagePolicySchema = v.object({
  scope: v.optional(ExactPath),
  testDirectories: v.optional(v.array(ExactPath)),
  boundaryFiles: v.optional(v.record(v.string(), v.pipe(v.array(ExactPath), v.minLength(1)))),
  fallow: v.optional(FallowPolicySchema),
});
export type PackagePolicy = v.InferOutput<typeof PackagePolicySchema>;

export interface PresetPolicy extends PackagePolicy {
  baselinePreset?: string | false;
  testRunner?: TestRunner;
  /** Ordered Oxlint rule settings for matching file globs. */
  lintOverrides?: readonly LintOverride[];
}

export interface ProjectPolicy extends PresetPolicy {
  uiInventory?: boolean;
  /** Positive selection of project-relative files or directories. */
  includePaths?: readonly string[];
}
