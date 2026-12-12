import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { parsePresetManifest } from 'agent-quality-gate/shared/verify';
import packageJson from '../package.json' with { type: 'json' };

const presetRoot = resolve(import.meta.dir, '..');
const manifest = await parsePresetManifest(resolve(presetRoot, 'manifest.json'));

test('checks the examples against the minimum Playwright version declared by the preset', () => {
  const minimum = manifest.dependencies.find(
    (dependency) => dependency.name === '@playwright/test',
  );
  expect(minimum?.version).toBe(packageJson.dependencies['@playwright/test']);
  expect(manifest.requires).toEqual(['playwright']);
});

test('stages target-visible guidance while managing only the support helper', async () => {
  expect(manifest.files).toEqual([
    {
      destination: 'tests/support/aqg-scenario.helpers.ts',
      source: 'examples/tests/support/aqg-scenario.helpers.ts',
    },
    {
      destination: 'tests/e2e/auth.example.scenario.pw.ts',
      source: 'examples/tests/e2e/auth.example.scenario.pw.ts',
      exampleOnly: true,
    },
  ]);
});
