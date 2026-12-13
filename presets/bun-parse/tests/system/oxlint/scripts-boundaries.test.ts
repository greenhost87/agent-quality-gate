import { testRuleFixtures } from 'agent-quality-gate/internal/presets/_shared/tests/rule-fixtures.ts';

import { runRule } from './run-rule.ts';

const rule = 'bun-parse/scripts-boundaries';

testRuleFixtures(runRule, rule, [
  {
    messages: [
      'Configured script directories are CLI-only; move shared parse helpers to production modules.',
    ],
    entries: {
      'alias-import': 'app/load.ts',
      'relative-import': 'app/load.ts',
      'export-from': 'app/load.ts',
      'dynamic-import': 'app/load.ts',
    },
  },
  {
    messages: [],
    entries: {
      'scripts-internal': 'scripts/load-config.ts',
      'non-scripts': 'app/load.ts',
      'tests-import': 'tests/load.test.ts',
    },
  },
]);
