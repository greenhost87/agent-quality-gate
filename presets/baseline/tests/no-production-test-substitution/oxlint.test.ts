import { expect, test } from 'bun:test';
import { lintBaselineFixtures } from '../support/run-oxlint.integration.ts';

test('rejects real module replacements and mutations but allows external boundaries and local bindings', () => {
  const invalid = 'invalid/tests/behavior.test.ts';
  const aliases = 'mutations/tests/aliases.test.ts';
  const mutations = 'mutations/tests/behavior.test.ts';
  const escaped = 'invalid/tests/escaped.test.ts';
  const valid = 'valid/tests/behavior.test.ts';
  const runtime = 'runtime/source.ts';
  const reports = lintBaselineFixtures(
    'no-production-test-substitution',
    [invalid, aliases, mutations, escaped, valid, runtime],
    {
      rules: { 'aqg/no-production-test-substitution': 'error' },
    },
  );
  expect(reports(valid)).toEqual([]);
  expect(reports(runtime)).toEqual([]);
  const messages = reports(invalid).map((report) => report.message);
  expect(messages).toHaveLength(10);
  expect(messages.join('\n')).toContain('Do not replace production code in tests');
  expect(messages.join('\n')).toContain('statically known external');
  expect(reports(mutations)).toHaveLength(4);
  expect(
    reports(aliases)
      .map((report) => report.labels?.[0]?.span.line)
      .sort(),
  ).toEqual([4, 5, 6, 7]);
  expect(reports(escaped)[0]?.message).toContain('Do not replace production code in tests');
});
