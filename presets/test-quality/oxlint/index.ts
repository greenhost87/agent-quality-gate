import { definePlugin, eslintCompatPlugin } from '@oxlint/plugins';
import { noUnitIo, noTestInstall } from './resources.ts';
import { noDuplicateCase, noTrivialAssertion } from './assertions.ts';

export default eslintCompatPlugin(
  definePlugin({
    meta: { name: 'test-quality' },
    rules: {
      'no-unit-io': noUnitIo,
      'no-test-install': noTestInstall,
      'no-trivial-assertion': noTrivialAssertion,
      'no-duplicate-case': noDuplicateCase,
    },
  }),
);
