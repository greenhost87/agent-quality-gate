import { formatPrefixedViolations } from 'agent-quality-gate/shared/preset';
import type { CheckResult } from 'agent-quality-gate/shared/preset';

const TEST_FILE_PATTERN = /\.(?:test|spec|bench|pw)\.(?:[cm]?[jt]sx?)$/u;

const AQG_TOP_LEVEL_SUPPORT_REASON = 'AQG shared test helpers belong under system/tests/support/';
const AQG_OWNER_TESTS_REASON =
  'test and bench files must live under adapters/*/tests, system/tests/*, presets/*/tests, or presets/*/examples/tests';

const AQG_OWNER_TEST_PATH_PATTERNS = [
  /^system\/tests\//u,
  /^adapters\/[^/]+\/tests\//u,
  /^presets\/[^/]+\/tests\//u,
  /^presets\/[^/]+\/examples\/tests\//u,
] as const;

export const TEST_COLOCATION_POLICIES = ['aqg-repository', 'application'] as const;

export type TestColocationPolicy = (typeof TEST_COLOCATION_POLICIES)[number];

export type TestColocationGateConfig = { policy: 'aqg-repository' } | ApplicationTestColocation;

type ApplicationTestColocation = {
  policy: 'application';
  directory?: string;
  allowedTestFiles?: readonly string[];
};

export type TestColocationViolation = {
  path: string;
  reason: string;
};

export function isTestFile(relativePath: string): boolean {
  const separator = relativePath.lastIndexOf('/');
  return TEST_FILE_PATTERN.test(relativePath.slice(separator + 1));
}

function isInDirectory(relativePath: string, directory: string): boolean {
  return relativePath.startsWith(`${directory}/`);
}

function isAllowedAqgOwnerTestPath(relativePath: string): boolean {
  return AQG_OWNER_TEST_PATH_PATTERNS.some((pattern) => pattern.test(relativePath));
}

function violationForAqgRepositoryPath(relativePath: string): TestColocationViolation | undefined {
  if (isTestFile(relativePath) && !isAllowedAqgOwnerTestPath(relativePath)) {
    return { path: relativePath, reason: AQG_OWNER_TESTS_REASON };
  }
  if (isInDirectory(relativePath, 'tests')) {
    return { path: relativePath, reason: AQG_TOP_LEVEL_SUPPORT_REASON };
  }
  return undefined;
}

function violationForApplicationPath(
  relativePath: string,
  config: ApplicationTestColocation,
): TestColocationViolation | undefined {
  const directory = config.directory ?? 'tests';
  const inside = isInDirectory(relativePath, directory);
  if (isTestFile(relativePath)) {
    if (inside || config.allowedTestFiles?.includes(relativePath)) return undefined;
    return { path: relativePath, reason: `test and bench files must live under ${directory}/` };
  }
  const support = `${directory}/support`;
  const setup = `${directory}/setup`;
  if (!inside || isInDirectory(relativePath, support) || isInDirectory(relativePath, setup)) {
    return undefined;
  }
  return {
    path: relativePath,
    reason: `${directory === 'tests' ? 'top-level ' : ''}${directory}/ may only hold helpers under ${support}/ or ${setup}/`,
  };
}

export function colocationListIgnorePatterns(
  ignorePatterns: readonly string[],
  policy: TestColocationPolicy,
): readonly string[] {
  if (policy !== 'aqg-repository') {
    return ignorePatterns;
  }
  return ignorePatterns.filter(
    (pattern) => pattern !== 'presets/**/*' && pattern !== 'system/tests/**',
  );
}

export function findTestColocationViolationsFromRelativePaths(
  relativePaths: readonly string[],
  config: TestColocationGateConfig,
): TestColocationViolation[] {
  const violations: TestColocationViolation[] = [];
  for (const relativePath of relativePaths) {
    const violation =
      config.policy === 'application'
        ? violationForApplicationPath(relativePath, config)
        : violationForAqgRepositoryPath(relativePath);
    if (violation !== undefined) {
      violations.push(violation);
    }
  }
  violations.sort((left, right) => left.path.localeCompare(right.path));
  return violations;
}

export function rejectMisplacedTestsFromRelativePaths(
  relativePaths: readonly string[],
  config: TestColocationGateConfig = { policy: 'aqg-repository' },
): CheckResult {
  const violations = findTestColocationViolationsFromRelativePaths(relativePaths, config);
  return formatPrefixedViolations(
    'layout/test-colocation',
    violations.map((violation) => `${violation.path}: ${violation.reason}`),
  );
}
