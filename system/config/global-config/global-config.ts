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

function hasInvalidProjectOptionShapes(raw: ProjectRaw): boolean {
  const presetsInvalid =
    raw.presets !== undefined &&
    !v.safeParse(UnknownArraySchema, raw.presets).success &&
    !isPlainObject(raw.presets);
  const autoFixInvalid =
    raw.autoFix !== undefined && !v.safeParse(AutoFixSchema, raw.autoFix).success;
  return presetsInvalid || autoFixInvalid;
}

function projectFromRaw(raw: ProjectRaw): GlobalProject | null {
  if (raw.root === undefined || !isAbsolute(raw.root)) {
    return null;
  }
  const entries = nonEmptyStringArray({ items: raw.entries });
  if (entries === undefined || invalidProjectRelativeEntries(entries) !== undefined) {
    return null;
  }
  const ignorePatterns = nonEmptyStringArray({ items: raw.ignorePatterns });
  if (hasInvalidProjectOptionShapes(raw)) return null;
  const presetSections = resolvePresetSections(raw);
  const autoFix = v.safeParse(AutoFixSchema, raw.autoFix);
  const project: GlobalProject = {
    root: canonicalizePath(raw.root),
    ...v.parse(PackagePolicySchema, raw),
    entries,
    presets: presetSections.presets,
    presetConfig: presetSections.presetConfig,
    warnings: [],
    ...(autoFix.success ? { autoFix: autoFix.output } : {}),
    ...(ignorePatterns === undefined ? {} : { ignorePatterns }),
    ...(raw.baselinePreset === undefined ? {} : { baselinePreset: raw.baselinePreset }),
    ...(raw.testRunner === undefined ? {} : { testRunner: raw.testRunner }),
    uiInventory: raw.uiInventory,
    ...(raw.includePaths === undefined ? {} : { includePaths: raw.includePaths }),
    ...(raw.lintOverrides === undefined ? {} : { lintOverrides: raw.lintOverrides }),
  };
  project.warnings = collectPresetConflictWarnings(project);
  return project;
}

const ProjectSchemaRaw = v.looseObject({
  ...PackagePolicySchema.entries,
  root: v.optional(v.string()),
  entries: v.optional(v.array(v.unknown())),
  presets: v.optional(v.unknown()),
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
  autoFix: v.optional(v.unknown()),
});

const ProjectSchema = v.pipe(
  ProjectSchemaRaw,
  v.transform((raw): GlobalProject | null => projectFromRaw(raw)),
);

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

const GlobalQualityGateConfigSchema = v.pipe(
  v.looseObject({
    projectDefaults: v.optional(v.unknown()),
    projects: v.optional(v.array(v.unknown()), []),
    verify: v.optional(VerifySettingsSchema),
  }),
  v.transform((raw): GlobalQualityGateConfig => {
    const projects: GlobalProject[] = [];
    const roots = new Set<string>();
    const projectDefaults = isMergeableObject(raw.projectDefaults) ? raw.projectDefaults : {};
    for (const item of raw.projects) {
      if (!isMergeableObject(item)) {
        continue;
      }
      const parsed = v.safeParse(ProjectSchema, mergeProjectDefaults(projectDefaults, item));
      if (!parsed.success) {
        continue;
      }
      const project = parsed.output;
      if (project === null || roots.has(join(project.root, project.scope ?? ''))) {
        continue;
      }
      roots.add(join(project.root, project.scope ?? ''));
      projects.push(project);
    }
    const warnings = projects.flatMap((project) => project.warnings);
    if (raw.verify === undefined) {
      return { projects, warnings };
    }
    return { projects, warnings, verify: parseVerifySettings(raw.verify) };
  }),
);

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
function validatePresetNames(policy: v.InferOutput<typeof cliPolicy>, label: string): void {
  if (policy.presetConfig !== undefined)
    throw new Error('Unsupported presetConfig in ' + label + '. Move options to presets.<name>.');
  const presets = policy.presets;
  const names = v.is(v.array(v.string()), presets)
    ? presets
    : Object.keys(isMergeableObject(presets) ? presets : {});
  for (const name of names) {
    if (isResolvablePresetName(name)) continue;
    const hint =
      name === 'module-placement'
        ? '. Use presets.layout.placement.'
        : name === 'packages'
          ? '. Use presets.layout.packages.'
          : '';
    throw new Error('Unknown preset "' + name + '" in ' + label + hint);
  }
}

export function parseCliConfig(text: string): GlobalQualityGateConfig {
  const raw = YAML.parse(text);
  const input = v.parse(
    v.looseObject({ projects: v.array(cliPolicy), projectDefaults: v.optional(cliPolicy) }),
    raw,
  );
  if (input.projectDefaults) validatePresetNames(input.projectDefaults, 'projectDefaults');
  for (const project of input.projects) validatePresetNames(project, String(project.root));
  const config = v.parse(GlobalQualityGateConfigSchema, raw);
  if (input.projects.length !== config.projects.length)
    throw new Error('Invalid or duplicate project. Check root, entries and project options.');
  return config;
}

export function normalizeGlobalQualityGateConfig(value: object): GlobalQualityGateConfig {
  const result = v.safeParse(GlobalQualityGateConfigSchema, value);
  return result.success ? result.output : { projects: [], warnings: [] };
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
  autoFix?: unknown;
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
