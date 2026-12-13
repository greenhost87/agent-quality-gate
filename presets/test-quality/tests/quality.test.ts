import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { lintFixtureFiles } from 'agent-quality-gate/testing/oxlint';

test('Bun and Vitest rules respect suite boundaries, import aliases, shadowing and nested suites', () => {
  const fixtures = ['bun.test.ts', 'vitest.spec.ts', 'vitest.integration.test.ts'];
  const diagnostics = lintFixtureFiles(
    resolve(import.meta.dir, '../.quality-fixtures'),
    resolve(import.meta.dir, '../oxlint.config.ts'),
    fixtures,
  );
  const codes = (path: string) =>
    diagnostics(path)
      .map((report) => report.code)
      .sort();
  const matcher = 'test-quality(require-expect-matcher)';
  const io = 'test-quality(no-unit-io)';
  const install = 'test-quality(no-test-install)';
  const trivial = 'test-quality(no-trivial-assertion)';
  expect(codes('bun.test.ts')).toEqual([
    'test-quality(no-duplicate-case)',
    install,
    trivial,
    io,
    io,
    matcher,
  ]);
  expect(codes('vitest.spec.ts')).toEqual([trivial, trivial, trivial, io, io, matcher]);
  expect(codes('vitest.integration.test.ts')).toEqual([install, trivial, matcher]);
});
