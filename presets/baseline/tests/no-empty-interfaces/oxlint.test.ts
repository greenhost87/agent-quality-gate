import { expect, test } from 'bun:test';
import {
  lintBaselineFixtures,
  packagedRulesFor,
} from 'agent-quality-gate/internal/presets/baseline/tests/support/run-oxlint.integration.ts';

const rule = 'aqg/no-empty-interfaces';
const emptyObjectType = 'typescript/no-empty-object-type';
const emptyObjectSetting = [
  'error',
  { allowInterfaces: 'always', allowObjectTypes: 'never' },
] as const;

test('AQG handles empty interfaces and TypeScript handles empty object types without duplicates', () => {
  const interfaces = ['empty-no-extends', 'empty-single-extends', 'empty-multi-extends'].map(
    (name) => 'invalid/' + name + '/source.ts',
  );
  const emptyObject = 'invalid/empty-object-type/source.ts';
  const nonEmpty = 'valid/non-empty/source.ts';
  const reports = lintBaselineFixtures(
    'no-empty-interfaces',
    [...interfaces, emptyObject, nonEmpty],
    {
      rules: { [rule]: 'error', [emptyObjectType]: emptyObjectSetting },
    },
  );
  for (const entry of interfaces) {
    expect(
      reports(entry).map((report) => report.code),
      entry,
    ).toEqual(['aqg(no-empty-interfaces)']);
    expect(reports(entry)[0]?.message).toContain('Do not declare empty interfaces.');
  }
  expect(reports(nonEmpty)).toEqual([]);
  expect(reports(emptyObject).map((report) => report.code)).toEqual([
    'typescript(no-empty-object-type)',
  ]);
});

test('assets keeps no-empty-object-type interface-always object-never', () => {
  for (const pattern of ['**/*.{js,jsx,mjs,cjs}', '**/*.{ts,tsx,mts,cts}']) {
    expect(packagedRulesFor(pattern)[emptyObjectType], pattern).toEqual(emptyObjectSetting);
  }
});
