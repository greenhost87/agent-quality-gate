import { accessSync, constants, statSync } from 'node:fs';
import { join } from 'node:path';
import packageJson from '#package' with { type: 'json' };
import { agentQualityGateHome } from '../config/agent-quality-gate-home.js';
import { releasePlatform } from '../distribution/platform.js';
import { standalonePackageRoot } from '../distribution/standalone-runtime.js';

declare const AQG_MANAGED_TOOLS: boolean;
export const managedTools =
  standalonePackageRoot() !== undefined ||
  (typeof AQG_MANAGED_TOOLS !== 'undefined' && AQG_MANAGED_TOOLS);

export const ANALYZERS = ['fallow', 'oxlint', 'tsrs'] as const;
export type Analyzer = (typeof ANALYZERS)[number];

export function analyzerVersion(name: Analyzer): string {
  return packageJson.devDependencies[name];
}

export function analyzerDirectory(name: Analyzer, home = agentQualityGateHome()): string {
  return join(home, 'tools', name, analyzerVersion(name), releasePlatform());
}

export function analyzerPackages(
  name: Analyzer,
  platform = releasePlatform(),
): readonly [string, ...string[]] {
  const target = platform.startsWith('linux-') ? platform + '-gnu' : platform;
  switch (name) {
    case 'fallow':
      return ['@fallow-cli/' + target];
    case 'oxlint':
      return ['oxlint', '@oxlint/binding-' + target];
    default:
      return ['@tsrs/' + target];
  }
}

export function analyzerExecutable(name: Analyzer, directory = analyzerDirectory(name)): string {
  const [pkg] = analyzerPackages(name);
  return join(directory, 'node_modules', pkg, name === 'oxlint' ? 'bin/oxlint' : name);
}

export function canRunAnalyzer(path: string, native = true): boolean {
  try {
    accessSync(path, native ? constants.X_OK : constants.R_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
