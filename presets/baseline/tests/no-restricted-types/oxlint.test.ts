import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { packagedAssetsDirectory, readOxlintConfig } from 'agent-quality-gate/shared/verify';
import { lintBaselineFixtures } from 'agent-quality-gate/internal/presets/baseline/tests/support/run-oxlint.integration.ts';

const rule = 'eslint-js/no-restricted-syntax';
const message = 'Do not use Pick, Omit, Partial, or NonNullable. Write the explicit object shape.';
test('packaged utility-type selector rejects only unqualified references in aliases, extends and implements', () => {
  const config = readOxlintConfig(packagedAssetsDirectory());
  const tsOverride = config.overrides?.find((entry) => {
    const files = (entry as { files?: string[] }).files;
    return files?.includes('**/*.{ts,tsx,mts,cts}');
  }) as { rules?: Record<string, unknown> } | undefined;
  expect(tsOverride?.rules?.['typescript/no-restricted-types']).toBeUndefined();
  const cases = {
    'invalid/unqualified-utilities/source.ts': 6,
    'invalid/shadowed-pick/source.ts': 1,
    'valid/qualified-forms/source.ts': 0,
  };
  const reports = lintBaselineFixtures('no-restricted-types', Object.keys(cases), {
    jsPlugins: [
      { name: 'eslint-js', specifier: resolve('node_modules/oxlint-plugin-eslint/index.js') },
    ],
    rules: { [rule]: tsOverride?.rules?.[rule] },
  });
  for (const [entry, expected] of Object.entries(cases)) {
    expect(
      reports(entry).map((report) => report.message),
      entry,
    ).toEqual(Array.from({ length: expected }, () => message));
  }
});
