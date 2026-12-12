import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';

import type { PresetProjectDependency } from '#system/presets/preset-contract.types.ts';
import {
  formatDependencyViolations,
  verifyPresetDependencies,
} from '#system/presets/verify-preset-dependencies.ts';
import { parsePresetManifest } from '#system/presets/parse-preset-manifest.ts';

const dependency: PresetProjectDependency = {
  name: 'valibot',
  version: '1.4.2',
  compatibleVersions: ['1.3.8'],
  section: 'dependencies',
};

function checkVersion(valibot: string) {
  return verifyPresetDependencies({ dependencies: { valibot } }, [dependency]);
}

describe('preset dependency compatible versions', () => {
  it('accepts the minimum, newer ranges and explicitly supported older releases', () => {
    for (const version of ['1.4.2', '^1.6.0', '1.3.8']) {
      expect(checkVersion(version).ok).toBe(true);
    }
  });

  it('reports the preset requirement when the declared range allows older versions', () => {
    const result = checkVersion('^1.3.0');
    expect(result.ok).toBe(false);
    expect(formatDependencyViolations(result.violations)).toContain(
      'preset dependency valibot@1.4.2 or 1.3.8 is incompatible',
    );
  });

  it('preserves version exceptions and Fallow contributions in preset manifests', async () => {
    const manifest = await parsePresetManifest(
      join(import.meta.dir, '../.quality-fixtures/preset-contributions/manifest.json'),
    );
    expect(manifest.dependencies[0]?.compatibleVersions).toEqual(['1.3.8']);
    expect(manifest.fallow).toEqual({
      rules: { 'custom-rule': 'error' },
      checkKeys: ['custom_findings'],
    });
  });
});
