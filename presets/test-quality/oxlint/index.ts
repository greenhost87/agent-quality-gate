import { definePlugin, eslintCompatPlugin } from '@oxlint/plugins';
import { noUnitIo, noTestInstall } from './resources.ts';
import { noDuplicateCase, noTrivialAssertion, requireExpectMatcher } from './assertions.ts';

export default eslintCompatPlugin(
  definePlugin({
    meta: { name: 'test-quality' },
    rules: {
      'require-expect-matcher': requireExpectMatcher,
      'no-unit-io': noUnitIo,
      'no-test-install': noTestInstall,
      'no-trivial-assertion': noTrivialAssertion,
      'no-duplicate-case': noDuplicateCase,
    },
  }),
);
