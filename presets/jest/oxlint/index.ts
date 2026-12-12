import { definePlugin, eslintCompatPlugin } from '@oxlint/plugins';

import noProductionTestSubstitution from './no-production-test-substitution.ts';

export default eslintCompatPlugin(
  definePlugin({
    meta: { name: 'aqg-jest' },
    rules: { 'no-production-test-substitution': noProductionTestSubstitution },
  }),
);
