import { gte, minVersion, validRange } from 'semver';
import * as v from 'valibot';

import type {
  PresetDependencyResult,
  PresetDependencyViolation,
  PresetIgnoreScriptsViolation,
  PresetProjectDependency,
} from './preset-contract.types.js';
import type { PresetDependencySection } from './preset-contract.types.js';
import {
  packageJsonDependencySection,
  type ProjectPackageJson,
} from './read-project-package-json.js';

function dependencyVersionIsAccepted(dependency: PresetProjectDependency, actual: string): boolean {
  if (!actual.trim() || !validRange(actual)) return false;
  const minimum = minVersion(actual);
  return (
    minimum !== null &&
    (gte(minimum, dependency.version) || dependency.compatibleVersions?.includes(actual) === true)
  );
}

function supportedVersions(dependency: PresetProjectDependency): string[] {
  return [dependency.version, ...(dependency.compatibleVersions ?? [])];
}

function formattedSupportedVersions(dependency: PresetProjectDependency): string {
  return supportedVersions(dependency).join(' or ');
}

function verifyIgnoreScripts(
  packageJson: ProjectPackageJson | undefined,
  required: readonly string[],
): PresetIgnoreScriptsViolation[] {
  if (required.length === 0) {
    return [];
  }
  if (packageJson === undefined || !Object.hasOwn(packageJson, 'ignoreScripts')) {
    return [{ required: [...required], actual: undefined, reason: 'missing-field' }];
  }
  const parsed = v.safeParse(v.array(v.string()), packageJson.ignoreScripts);
  if (!parsed.success) {
    return [{ required: [...required], actual: undefined, reason: 'invalid-field' }];
  }
  const missing = required.filter((name) => !parsed.output.includes(name));
  if (missing.length > 0) {
    return [{ required: missing, actual: parsed.output, reason: 'missing-entries' }];
  }
  return [];
}

/** Read-only package.json check. Never mutates the project package.json. */
export function verifyPresetDependencies(
  packageJson: ProjectPackageJson | undefined,
  dependencies: readonly PresetProjectDependency[],
  ignoreScripts: readonly string[] = [],
): PresetDependencyResult {
  const violations: PresetDependencyViolation[] = [];

  for (const dependency of dependencies) {
    const requiredVersion = formattedSupportedVersions(dependency);
    const section = packageJsonDependencySection(packageJson, dependency.section);
    if (section === undefined) {
      violations.push({
        name: dependency.name,
        section: dependency.section,
        requiredVersion,
        actualRange: undefined,
        reason: 'missing-section',
      });
      continue;
    }
    const actual = section[dependency.name];
    if (actual === undefined) {
      violations.push({
        name: dependency.name,
        section: dependency.section,
        requiredVersion,
        actualRange: undefined,
        reason: 'missing-dependency',
      });
      continue;
    }
    if (!dependencyVersionIsAccepted(dependency, actual)) {
      violations.push({
        name: dependency.name,
        section: dependency.section,
        requiredVersion,
        actualRange: actual,
        reason: 'incompatible-range',
      });
    }

    const oppositeSection: PresetDependencySection =
      dependency.section === 'devDependencies' ? 'dependencies' : 'devDependencies';
    const oppositeObject = packageJsonDependencySection(packageJson, oppositeSection);
    const oppositeRange = oppositeObject?.[dependency.name];
    if (oppositeRange !== undefined) {
      violations.push({
        name: dependency.name,
        section: dependency.section,
        requiredVersion,
        actualRange: oppositeRange,
        reason: 'leaked-section',
      });
    }
  }

  const ignoreScriptsViolations = verifyIgnoreScripts(packageJson, ignoreScripts);
  return {
    ok: violations.length === 0 && ignoreScriptsViolations.length === 0,
    violations,
    ignoreScriptsViolations,
  };
}

export function formatDependencyViolations(
  violations: readonly PresetDependencyViolation[],
): string {
  return violations
    .map((violation) => {
      if (violation.reason === 'missing-section') {
        return `preset dependency ${violation.name}@${violation.requiredVersion} requires package.json "${violation.section}"`;
      }
      if (violation.reason === 'missing-dependency') {
        return `preset dependency ${violation.name}@${violation.requiredVersion} is missing from package.json "${violation.section}"`;
      }
      if (violation.reason === 'leaked-section') {
        const oppositeSection =
          violation.section === 'devDependencies' ? 'dependencies' : 'devDependencies';
        return `preset dependency ${violation.name} belongs in "${violation.section}" but also appears in "${oppositeSection}"`;
      }
      return `preset dependency ${violation.name}@${violation.requiredVersion} is incompatible with declared range "${violation.actualRange ?? ''}" in "${violation.section}"`;
    })
    .join('\n');
}

export function formatIgnoreScriptsViolations(
  violations: readonly PresetIgnoreScriptsViolation[],
): string {
  return violations
    .map((violation) => {
      const required = violation.required.join(', ');
      if (violation.reason === 'missing-field') {
        return `preset package.json "ignoreScripts" is missing; required entries: ${required}`;
      }
      if (violation.reason === 'invalid-field') {
        return `preset package.json "ignoreScripts" must be an array of package names; required entries: ${required}`;
      }
      return `preset package.json "ignoreScripts" is missing required entries: ${required}`;
    })
    .join('\n');
}
