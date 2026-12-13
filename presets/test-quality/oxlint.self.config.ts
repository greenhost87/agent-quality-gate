import config from './oxlint.config.ts';

// AQG checks repeated cases and dependency-only assertions in integration suites too.
export default {
  ...config,
  overrides: config.overrides.map((override) => ({
    ...override,
    rules: {
      ...override.rules,
      'test-quality/no-duplicate-case': ['error', 'all'],
      'test-quality/no-trivial-assertion': ['error', 'all'],
    },
  })),
};
