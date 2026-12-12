import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { lintFixtureFiles } from 'agent-quality-gate/testing/oxlint';

export function lintBaselineFixtures(
  fixture: string,
  entries: string[],
  config: {
    rules?: Record<string, unknown>;
    overrides?: object[];
    jsPlugins?: object[];
  },
) {
  const workspace = mkdtempSync(join(tmpdir(), 'baseline-oxlint-'));
  try {
    const path = join(workspace, 'oxlint.json');
    writeFileSync(
      path,
      JSON.stringify({
        categories: { correctness: 'off' },
        plugins: ['typescript'],
        jsPlugins: [{ name: 'aqg', specifier: resolve(import.meta.dir, '../../oxlint/index.ts') }],
        ...config,
      }),
    );
    return lintFixtureFiles(
      resolve(import.meta.dir, '../../.quality-fixtures', fixture),
      path,
      entries,
    );
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}
