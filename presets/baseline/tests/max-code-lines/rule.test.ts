import { expect, it } from 'bun:test';
import { lintBaselineFixtures } from '../support/run-oxlint.integration.ts';

const cases = [
  { entry: 'empty.ts', count: 0 },
  { entry: 'imports.ts', count: 5 },
  { entry: 'component.tsx', count: 7 },
  { entry: 'line-endings.ts', count: 4 },
];

it('counts code lines at the limit and one line above, excluding comments and imports', () => {
  for (const delta of [0, 1]) {
    const files = cases.filter(({ count }) => count >= delta);
    const reports = lintBaselineFixtures(
      'max-code-lines',
      files.map((file) => file.entry),
      {
        overrides: files.map(({ entry, count }) => ({
          files: [entry],
          rules: { 'aqg/max-code-lines': ['error', { max: count - delta }] },
        })),
      },
    );
    for (const { entry, count } of files) {
      if (delta === 0) expect(reports(entry), entry).toEqual([]);
      else expect(reports(entry)[0]?.message, entry).toBe(`${count} of ${count - 1}`);
    }
  }
});
