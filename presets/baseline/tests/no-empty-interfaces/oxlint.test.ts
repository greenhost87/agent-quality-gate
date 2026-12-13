import { expect, test } from 'bun:test';
import { packagedAssetsDirectory, readOxlintConfig } from 'agent-quality-gate/shared/verify';
import { lintBaselineFixtures } from 'agent-quality-gate/internal/presets/baseline/tests/support/run-oxlint.integration.ts';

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
  const config = readOxlintConfig(packagedAssetsDirectory());
  const expected = [...emptyObjectSetting];
  const jsOverride = config.overrides?.find((entry) => {
    const files = (entry as { files?: string[] }).files;
    return files?.includes('**/*.{js,jsx,mjs,cjs}');
  }) as { rules?: Record<string, unknown> } | undefined;
  const tsOverride = config.overrides?.find((entry) => {
    const files = (entry as { files?: string[] }).files;
    return files?.includes('**/*.{ts,tsx,mts,cts}');
  }) as { rules?: Record<string, unknown> } | undefined;
  expect(jsOverride?.rules?.[emptyObjectType]).toEqual(expected);
  expect(tsOverride?.rules?.[emptyObjectType]).toEqual(expected);
});
