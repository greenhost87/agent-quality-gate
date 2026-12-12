import * as v from 'valibot';

import { TEST_COLOCATION_POLICIES, isTestFile } from './scan-test-colocation.ts';
import type { TestColocationGateConfig } from './scan-test-colocation.ts';

function isExactProjectPath(path: string): boolean {
  return (
    !/[:\\*?[\]{}]/u.test(path) &&
    path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..')
  );
}

const ExactProjectPath = v.pipe(v.string(), v.check(isExactProjectPath));
const TestColocationSchema = v.variant('policy', [
  v.object({
    policy: v.literal(TEST_COLOCATION_POLICIES[0]),
    directory: v.optional(v.never()),
    allowedTestFiles: v.optional(v.never()),
  }),
  v.object({
    policy: v.literal(TEST_COLOCATION_POLICIES[1]),
    directory: v.optional(ExactProjectPath),
    allowedTestFiles: v.optional(v.array(v.pipe(ExactProjectPath, v.check(isTestFile)))),
  }),
]);

export function parseTestColocation(raw: object): {
  config?: TestColocationGateConfig;
  invalid?: true;
} {
  const parsed = v.safeParse(TestColocationSchema, raw);
  return parsed.success ? { config: parsed.output } : { invalid: true };
}
