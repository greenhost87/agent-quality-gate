import { expect, test } from 'bun:test';
import { lintBaselineFixtures } from '../support/run-oxlint.integration.ts';

test('Oxlint disable directives cannot suppress the AQG diagnostic', () => {
  const invalid = [
    'disable-next-line',
    'blanket-disable',
    'self-disable-rule',
    'disable-line',
    'disable-line-self',
    'disable-next-line-on-last',
  ].map((name) => 'invalid/' + name + '/source.ts');
  const valid = ['clean', 'eslint-disable-only', 'enable-only'].map(
    (name) => 'valid/' + name + '/source.ts',
  );
  const reports = lintBaselineFixtures('no-oxlint-disable-directives', [...valid, ...invalid], {
    rules: { 'aqg/no-oxlint-disable-directives': 'error' },
  });
  for (const entry of invalid) {
    expect(
      reports(entry).map((report) => report.code),
      entry,
    ).toContain('aqg(no-oxlint-disable-directives)');
    expect(reports(entry)[0]?.message, entry).toContain('Inline lint directives are forbidden');
  }
  for (const entry of valid) expect(reports(entry), entry).toEqual([]);
});
