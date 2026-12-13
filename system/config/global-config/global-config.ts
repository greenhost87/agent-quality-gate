import { isAbsolute, join } from 'node:path';

import { YAML } from 'bun';
import * as v from 'valibot';

import { agentQualityGateHome } from '../agent-quality-gate-home.js';
import { invalidProjectRelativeEntries } from '../entries/entries.js';
import { findLinkedCheckoutProject } from '../linked-checkout/linked-checkout.js';
import {
  isPresetName,
  BaselinePresetSchema,
  IncludePathsSchema,
  PackagePolicySchema,
  LintOverridesSchema,
  TestRunnerSchema,
  type ProjectPolicy,
} from '../project-policy/project-policy.js';
import { packagedGlobalConfigTemplatePath } from '../packaged-assets/packaged-assets.js';
import { canonicalizePath, pathIsInside, selectDeepestRoot } from '#system/process/files/paths.js';
import { sqliteAliasWarning } from '#system/presets/database/database-selection.js';
import { isResolvablePresetName } from '#system/presets/preset-catalog.js';
import { pathExists, readTextFile, writeTextFile } from '#system/process/files/files.js';
import { collectPresetConflictWarnings } from './preset-conflict-warnings.ts';

const GLOBAL_CONFIG_TEMPLATE_PATH = packagedGlobalConfigTemplatePath();

const UnknownArraySchema = v.array(v.unknown());

const StringArraySchema = v.pipe(
  UnknownArraySchema,
  v.transform((items) =>
    items
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim()),
  ),
);

export function defaultGlobalConfigPath(): string {
  return join(agentQualityGateHome(), 'config.yaml');
}

function resolvePresetSections(input: LoosePresets): ResolvedPresetSections {
  const array = v.safeParse(UnknownArraySchema, input.presets);
  if (array.success) {
    return {
      presets: array.output.filter(
        (preset): preset is string => typeof preset === 'string' && isResolvablePresetName(preset),
      ),
      presetConfig: {},
    };
  }
  if (!isPlainObject(input.presets)) {
    return { presets: [], presetConfig: {} };
  }
  const presets: string[] = [];
  const presetConfig: Record<string, object> = {};
  for (const [name, config] of Object.entries(input.presets)) {
    if (name === 'playwright-scenarios' && isPlainObject(config) && config.enabled === false) {
      continue;
    }
    if (isResolvablePresetName(name)) {
      presets.push(name);
    }
    if (isPlainObject(config)) {
      presetConfig[name] = config;
    }
  }
  return { presets, presetConfig };
}

function nonEmptyStringArray(input: LooseStringArray): string[] | undefined {
  const parsed = v.safeParse(StringArraySchema, input.items ?? []);
  return parsed.success && parsed.output.length > 0 ? parsed.output : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return v.is(v.looseObject({}), value);
}

const AutoFixSchema = v.strictObject({
  oxlint: v.optional(v.boolean()),
  fallow: v.optional(v.boolean()),
});

function projectFromRaw(raw: ProjectRaw, root: string, entries: string[]): GlobalProject {
  const ignorePatterns = nonEmptyStringArray({ items: raw.ignorePatterns });
  const presetSections = resolvePresetSections(raw);
  const project: GlobalProject = {
    root: canonicalizePath(root),
    ...v.parse(PackagePolicySchema, raw),
    entries,
    presets: presetSections.presets,
    presetConfig: presetSections.presetConfig,
    warnings: [],
    ...(raw.autoFix === undefined ? {} : { autoFix: raw.autoFix }),
    ...(ignorePatterns === undefined ? {} : { ignorePatterns }),
    ...(raw.baselinePreset === undefined ? {} : { baselinePreset: raw.baselinePreset }),
    ...(raw.testRunner === undefined ? {} : { testRunner: raw.testRunner }),
    uiInventory: raw.uiInventory,
    ...(raw.includePaths === undefined ? {} : { includePaths: raw.includePaths }),
    ...(raw.lintOverrides === undefined ? {} : { lintOverrides: raw.lintOverrides }),
  };
  project.warnings = collectPresetConflictWarnings(project);
  if (project.presets.includes('database-sqlite')) project.warnings.push(sqliteAliasWarning);
  return project;
}

const ProjectSchemaRaw = v.looseObject({
  ...PackagePolicySchema.entries,
  root: v.optional(v.string()),
  entries: v.optional(v.array(v.unknown())),
  presets: v.optional(v.union([UnknownArraySchema, v.looseObject({})])),
  ignorePatterns: v.optional(v.array(v.unknown())),
  baselinePreset: v.optional(BaselinePresetSchema),
  testRunner: v.optional(TestRunnerSchema),
  uiInventory: v.optional(v.boolean()),
  includePaths: v.optional(IncludePathsSchema),
  lintOverrides: v.optional(LintOverridesSchema),
  intrinsicInteractions: v.optional(v.never()),
  lifecycleCallbacks: v.optional(v.never()),
  actionCompatibility: v.optional(v.never()),
  presetConfig: v.optional(v.never()),
  autoFix: v.optional(AutoFixSchema),
});

function isMergeableObject(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && !v.is(UnknownArraySchema, value);
}

function mergeObjects(defaults: object, overrides: object): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...defaults };
  for (const [key, overrideValue] of Object.entries(overrides)) {
    const defaultValue = merged[key];
    merged[key] =
      isMergeableObject(defaultValue) && isMergeableObject(overrideValue)
        ? mergeObjects(defaultValue, overrideValue)
        : overrideValue;
  }
  return merged;
}

function mergeProjectDefaults(defaults: object, project: object): Record<string, unknown> {
  const sharedFields: Record<string, unknown> = { ...defaults };
  delete sharedFields.root;
  return mergeObjects(sharedFields, project);
}

const VerifySettingsSchema = v.looseObject({
  lintGroups: v.optional(v.array(v.unknown())),
  boundaryPluginPriority: v.optional(v.array(v.unknown())),
  agentRunLogs: v.optional(v.unknown()),
});

const GlobalQualityGateConfigSchema = v.looseObject({
  projectDefaults: v.optional(v.unknown()),
  projects: v.optional(v.array(v.unknown()), []),
  verify: v.optional(VerifySettingsSchema),
});

type ConfigInput = v.InferOutput<typeof GlobalQualityGateConfigSchema>;

function validateProject(
  parsed: v.InferOutput<typeof ProjectSchemaRaw>,
  path: string,
  errors?: string[],
): GlobalProject | undefined {
  const { root } = parsed;
  if (root === undefined || !isAbsolute(root)) {
    errors?.push(path + '.root: expected an absolute path');
    return undefined;
  }
  const entries = nonEmptyStringArray({ items: parsed.entries });
  if (entries === undefined || invalidProjectRelativeEntries(entries) !== undefined) {
    errors?.push(path + '.entries: expected a non-empty list of project-relative globs');
    return undefined;
  }
  return projectFromRaw(parsed, root, entries);
}

function normalizeConfig(raw: ConfigInput, errors?: string[]): GlobalQualityGateConfig {
  const projects: GlobalProject[] = [];
  const roots = new Set<string>();
  const defaults = isMergeableObject(raw.projectDefaults) ? raw.projectDefaults : {};
  for (const [index, item] of raw.projects.entries()) {
    const path = 'projects[' + String(index) + ']';
    if (!isMergeableObject(item)) {
      errors?.push(path + ': expected a mapping');
      continue;
    }
    const parsed = v.safeParse(ProjectSchemaRaw, mergeProjectDefaults(defaults, item));
    if (!parsed.success) {
      errors?.push(...parsed.issues.map((issue) => formatConfigIssue(issue, path)));
      continue;
    }
    const project = validateProject(parsed.output, path, errors);
    if (!project) continue;
    const key = join(project.root, project.scope ?? '');
    if (roots.has(key)) {
      errors?.push(path + ': duplicate project root or scope');
      continue;
    }
    roots.add(key);
    projects.push(project);
  }
  const warnings = projects.flatMap((project) => project.warnings);
  const verify = raw.verify === undefined ? undefined : parseVerifySettings(raw.verify);
  return raw.verify === undefined ? { projects, warnings } : { projects, warnings, verify };
}

function parseVerifySettings(raw: VerifySettingsRaw): VerifySettings | undefined {
  const lintGroups = nonEmptyStringArray({ items: raw.lintGroups });
  const boundaryPluginPriority = nonEmptyStringArray({ items: raw.boundaryPluginPriority });
  const agentRunLogs = typeof raw.agentRunLogs === 'boolean' ? raw.agentRunLogs : undefined;
  if (
    lintGroups === undefined &&
    boundaryPluginPriority === undefined &&
    agentRunLogs === undefined
  ) {
    return undefined;
  }
  return {
    ...(lintGroups === undefined ? {} : { lintGroups }),
    ...(boundaryPluginPriority === undefined ? {} : { boundaryPluginPriority }),
    ...(agentRunLogs === undefined ? {} : { agentRunLogs }),
  };
}

export async function createGlobalQualityGateConfig(
  configPath = defaultGlobalConfigPath(),
): Promise<string | undefined> {
  if (await pathExists(configPath)) {
    return undefined;
  }
  try {
    await writeTextFile(configPath, await readTextFile(GLOBAL_CONFIG_TEMPLATE_PATH));
  } catch (error) {
    if (await pathExists(configPath)) {
      return undefined;
    }
    throw error;
  }
  return configPath;
}

const cliPresetName = v.pipe(v.string(), v.check(isPresetName));
const cliPolicy = v.looseObject({
  entries: v.optional(v.array(v.pipe(v.string(), v.trim(), v.nonEmpty()))),
  presets: v.optional(
    v.union([v.array(cliPresetName), v.record(cliPresetName, v.looseObject({}))]),
  ),
  ignorePatterns: v.optional(v.array(v.string())),
});
const CliConfigSchema = v.looseObject({
  projects: v.array(cliPolicy),
  projectDefaults: v.optional(cliPolicy),
});

function validatePresetNames(
  policy: v.InferOutput<typeof cliPolicy>,
  label: string,
  errors: string[],
): void {
  if (policy.presetConfig !== undefined)
    errors.push(label + '.presetConfig: move options to presets.<name>');
  const presets = policy.presets;
  const isList = v.is(v.array(v.string()), presets);
  const names = isList ? presets : Object.keys(isMergeableObject(presets) ? presets : {});
  for (const [index, name] of names.entries()) {
    if (isResolvablePresetName(name)) continue;
    const hint =
      name === 'module-placement'
        ? '. Use presets.layout.placement.'
        : name === 'packages'
          ? '. Use presets.layout.packages.'
          : '';
    const path = isList ? '[' + String(index) + ']' : configPathKey(name);
    errors.push(label + '.presets' + path + ': unknown preset' + hint);
  }
}

function configPathKey(key: string | number | undefined): string {
  if (typeof key === 'number') return '[' + String(key) + ']';
  return typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u.test(key)
    ? '.' + key
    : '.<key>';
}

type ConfigIssue =
  | v.InferIssue<typeof ProjectSchemaRaw>
  | v.InferIssue<typeof GlobalQualityGateConfigSchema>
  | v.InferIssue<typeof CliConfigSchema>;

function formatConfigIssue(issue: ConfigIssue, prefix = ''): string {
  const parts = (issue.path ?? []).map(({ key }) =>
    configPathKey(typeof key === 'number' || typeof key === 'string' ? key : undefined),
  );
  const path = prefix + parts.join('');
  const keyIssue = issue.path?.at(-1)?.origin === 'key';
  let reason = 'invalid value';
  if (issue.type === 'strict_object' && keyIssue) reason = 'unknown key';
  else if (keyIssue && issue.input === undefined) reason = 'required key';
  else if (issue.type === 'never') reason = 'unsupported option';
  else if (issue.type === 'check') reason = 'invalid option';
  else if (issue.expected) reason = 'expected ' + issue.expected;
  return (path.replace(/^\./u, '') || 'configuration') + ': ' + reason;
}

export class ConfigValidationError extends Error {
  constructor(issues: string[]) {
    super(issues.join('\n'));
  }
}

export function parseCliConfig(text: string): GlobalQualityGateConfig {
  let raw: unknown;
  try {
    raw = YAML.parse(text);
  } catch {
    throw new ConfigValidationError(['configuration: invalid YAML']);
  }
  const input = v.safeParse(CliConfigSchema, raw);
  if (!input.success)
    throw new ConfigValidationError(input.issues.map((issue) => formatConfigIssue(issue)));
  const settings = v.safeParse(GlobalQualityGateConfigSchema, raw);
  if (!settings.success)
    throw new ConfigValidationError(settings.issues.map((issue) => formatConfigIssue(issue)));
  const errors: string[] = [];
  if (input.output.projectDefaults)
    validatePresetNames(input.output.projectDefaults, 'projectDefaults', errors);
  for (const [index, project] of input.output.projects.entries())
    validatePresetNames(project, 'projects[' + String(index) + ']', errors);
  const config = normalizeConfig(settings.output, errors);
  if (errors.length) throw new ConfigValidationError(errors);
  return config;
}

export function normalizeGlobalQualityGateConfig(value: object): GlobalQualityGateConfig {
  const result = v.safeParse(GlobalQualityGateConfigSchema, value);
  return result.success ? normalizeConfig(result.output) : { projects: [], warnings: [] };
}

export async function readGlobalQualityGateConfig(
  configPath = defaultGlobalConfigPath(),
): Promise<GlobalQualityGateConfig> {
  if (!(await pathExists(configPath))) {
    return { projects: [], warnings: [] };
  }
  try {
    const raw = YAML.parse(await readTextFile(configPath));
    return isPlainObject(raw)
      ? normalizeGlobalQualityGateConfig(raw)
      : { projects: [], warnings: [] };
  } catch {
    return { projects: [], warnings: [] };
  }
}

export function findProjectForCwd(
  cwd: string,
  projects: readonly GlobalProject[],
): GlobalProject | undefined {
  const resolvedCwd = canonicalizePath(cwd);
  return (
    selectDeepestRoot(projects, (project) => pathIsInside(project.root, resolvedCwd)) ??
    findLinkedCheckoutProject(resolvedCwd, projects)
  );
}

export type LooseStringArray = {
  items?: readonly unknown[];
};

export type LoosePresets = {
  presets?: unknown;
};

type ResolvedPresetSections = {
  presets: string[];
  presetConfig: Record<string, object>;
};

export interface ProjectRaw extends ProjectPolicy {
  root?: string;
  entries?: readonly unknown[];
  presets?: unknown;
  ignorePatterns?: readonly unknown[];
  autoFix?: v.InferOutput<typeof AutoFixSchema>;
}

export interface GlobalProject extends ProjectPolicy {
  root: string;
  entries: string[];
  presets: string[];
  ignorePatterns?: string[];
  autoFix?: { oxlint?: boolean; fallow?: boolean };
  presetConfig: Record<string, object>;
  /** Soft config warnings (e.g. packages + playwright allowlist conflicts). */
  warnings: string[];
}

export type VerifySettings = {
  /** Ordered oxlint output group ids; first non-empty group gates the run. */
  lintGroups?: string[];
  /** Plugin order inside the `boundaries` group expansion. */
  boundaryPluginPriority?: string[];
  /** Write full agent-facing verify output under the AQG home directory. Defaults to true. */
  agentRunLogs?: boolean;
};

export type VerifySettingsRaw = {
  lintGroups?: readonly unknown[];
  boundaryPluginPriority?: readonly unknown[];
  agentRunLogs?: unknown;
};

export type GlobalQualityGateConfig = {
  projects: GlobalProject[];
  /** Gate-wide verify tuning shared by every configured project. */
  verify?: VerifySettings;
  /** Flattened soft warnings from every project (also on each `GlobalProject.warnings`). */
  warnings: string[];
};
