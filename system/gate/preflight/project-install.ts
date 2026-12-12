import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import {
  packageJsonDependencySection,
  type ProjectPackageJson,
} from '#system/presets/read-project-package-json.js';
import { opaqueCheckResult, type CheckResult } from '../run/check-result.js';

const REQUIRED_INSTALL_SECTIONS = ['dependencies', 'devDependencies'] as const;

function missingInstalledProjectDependencies(
  projectRoot: string,
  packageJson: ProjectPackageJson | undefined,
): string[] {
  const declared = new Set(
    REQUIRED_INSTALL_SECTIONS.flatMap((section) =>
      Object.keys(packageJsonDependencySection(packageJson, section) ?? {}),
    ),
  );
  const require = createRequire(join(projectRoot, 'package.json'));
  return [...declared]
    .filter((name) =>
      (require.resolve.paths(name) ?? []).every(
        (modulesPath) => !existsSync(join(modulesPath, name, 'package.json')),
      ),
    )
    .sort();
}

export function verifyProjectDependenciesInstalled(
  projectRoot: string,
  packageJson: ProjectPackageJson | undefined,
): CheckResult | undefined {
  const missing = missingInstalledProjectDependencies(projectRoot, packageJson);
  if (missing.length === 0) {
    return undefined;
  }
  const command = [
    ['package-lock.json', 'npm ci'],
    ['pnpm-lock.yaml', 'pnpm install'],
    ['bun.lock', 'bun install'],
    ['bun.lockb', 'bun install'],
  ].find(([lock]) => lock !== undefined && existsSync(join(projectRoot, lock)))?.[1];
  return opaqueCheckResult(
    1,
    `verify: project dependencies are not installed\nmissing from node_modules: ${missing.join(', ')}\ninstall them with your project's package manager in ${projectRoot}${command ? ' (' + command + ')' : ''} before verify\n`,
  );
}
