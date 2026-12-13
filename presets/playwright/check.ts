import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, posix, relative, sep } from 'node:path';

import {
  checkResultFromDiagnostics,
  type CheckResult,
  type PresetCheckModule,
  readProjectPackageJson,
} from 'agent-quality-gate/shared/preset';
import { hintsForDiagnostics, parsePresetConfig } from './gate-config.ts';

const PLAYWRIGHT_PACKAGE = '@playwright/test';
const CONFIG_BASENAMES = [
  'playwright.config.ts',
  'playwright.config.mts',
  'playwright.config.js',
  'playwright.config.mjs',
  'playwright.config.cts',
  'playwright.config.cjs',
] as const;
const DEPENDENCY_SECTIONS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const;

function sectionHasPlaywright(section: object | undefined): boolean {
  return section !== undefined && PLAYWRIGHT_PACKAGE in section;
}

async function packageJsonHasPlaywright(projectRoot: string): Promise<boolean> {
  const parsed = await readProjectPackageJson(projectRoot);
  if (parsed === undefined) {
    return false;
  }
  return DEPENDENCY_SECTIONS.some((section) => sectionHasPlaywright(parsed[section]));
}

async function projectUsesPlaywright(projectRoot: string, e2eDirectory: string): Promise<boolean> {
  return (
    (await packageJsonHasPlaywright(projectRoot)) ||
    (e2eDirectory.length > 0 && existsSync(join(projectRoot, e2eDirectory)))
  );
}

function hasScopedConfigFile(projectRoot: string, configPath: string): boolean {
  try {
    const configFile = realpathSync(join(projectRoot, configPath));
    const fromRoot = relative(realpathSync(projectRoot), configFile);
    return (
      fromRoot.length > 0 &&
      fromRoot !== '..' &&
      !fromRoot.startsWith('..' + sep) &&
      !isAbsolute(fromRoot) &&
      statSync(configFile).isFile()
    );
  } catch {
    return false;
  }
}

function missingConfigMessage(configPath: string | undefined, e2eDirectory: string): string {
  if (configPath !== undefined) {
    return `add ${configPath} within the scope with use.baseURL and webServer`;
  }
  const nestedConfig = posix.join(posix.dirname(e2eDirectory), 'playwright.config.ts');
  const rootMessage = 'add playwright.config.ts with use.baseURL and webServer';
  return nestedConfig === 'playwright.config.ts'
    ? rootMessage
    : `${rootMessage}, or set presets.playwright.configPath to ${nestedConfig}`;
}

async function playwrightPreflight(
  projectRoot: string,
  presetConfig?: object,
): Promise<CheckResult | undefined> {
  const { e2eDirectory = '', configPath } = parsePresetConfig(presetConfig) ?? {};
  const candidates = configPath === undefined ? CONFIG_BASENAMES : [configPath];
  if (
    (configPath === undefined && !(await projectUsesPlaywright(projectRoot, e2eDirectory))) ||
    candidates.some((candidate) => hasScopedConfigFile(projectRoot, candidate))
  ) {
    return undefined;
  }
  const diagnostics = [
    {
      source: 'playwright',
      ruleId: 'playwright/config',
      severity: 'error' as const,
      message: missingConfigMessage(configPath, e2eDirectory),
    },
  ];
  return checkResultFromDiagnostics(diagnostics, { hints: hintsForDiagnostics(diagnostics) });
}

const checkModule: PresetCheckModule = {
  preflight: playwrightPreflight,
};

export const preflight = checkModule.preflight;
export const runToolChecks = checkModule.runToolChecks;
