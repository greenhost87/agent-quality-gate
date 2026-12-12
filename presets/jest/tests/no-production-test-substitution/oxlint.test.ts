import { write } from 'bun';
import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { lintFixtureFiles } from 'agent-quality-gate/testing/oxlint';
import manifest from 'agent-quality-gate/internal/presets/jest/manifest.json';

const presetRoot = resolve(import.meta.dir, '../..');
const fixtureRoot = join(presetRoot, '.quality-fixtures/no-production-test-substitution');

test('Jest overrides apply substitution checks and globals only to test files', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jest-oxlint-'));
  const configPath = join(workspace, 'oxlint.json');
  try {
    await write(
      configPath,
      JSON.stringify({
        categories: { correctness: 'off' },
        jsPlugins: manifest.oxlint.plugins.map(({ name, specifier }) => ({
          name,
          specifier: join(presetRoot, specifier),
        })),
        overrides: [
          ...manifest.oxlint.overrides,
          { files: ['globals.test.js', 'runtime.cjs'], rules: { 'no-undef': 'error' } },
        ],
      }),
    );
    const reports = lintFixtureFiles(fixtureRoot, configPath, [
      '__tests__/commonjs.test.cjs',
      'esm.spec.mjs',
      '__tests__/boundaries.cjs',
      'other-runners.test.mjs',
      'globals.test.js',
      'runtime.cjs',
    ]);
    for (const [entry, external, production] of [
      ['__tests__/commonjs.test.cjs', 5, 7],
      ['esm.spec.mjs', 1, 3],
    ] as const) {
      const messages = reports(entry).map((report) => report.message);
      expect(
        messages.filter((message) => message.includes('statically known external')),
        entry,
      ).toHaveLength(external);
      expect(
        messages.filter((message) => message.includes('Do not replace production code in tests')),
        entry,
      ).toHaveLength(production);
    }
    expect(reports('__tests__/boundaries.cjs')).toEqual([]);
    expect(reports('other-runners.test.mjs')).toEqual([]);
    expect(reports('globals.test.js')).toEqual([]);
    expect(reports('runtime.cjs').map((report) => report.code)).toEqual(['eslint(no-undef)']);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
