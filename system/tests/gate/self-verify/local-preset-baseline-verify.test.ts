import { Glob } from 'bun';
import { describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { presetTestPaths } from '#system/scripts/self-verify/test-quality.ts';
import { readJsonFile } from '#system/process/files/files.ts';
import * as v from 'valibot';

import {
  LOCAL_PRESET_PACKAGE_VERIFY_PRESETS,
  localPresetPackageVerifyRequest,
} from '#system/scripts/self-verify/preset-baseline-verify.ts';

const REPO_ROOT = join(import.meta.dir, '..', '..', '..', '..');

describe('local preset package verify', () => {
  it('checks both database test suites and profiles the same paths as the unit command', async () => {
    const { scripts } = await readJsonFile(
      join(REPO_ROOT, 'presets/database/package.json'),
      v.object({ scripts: v.object({ test: v.string() }) }),
    );
    const profile = presetTestPaths('database', 'profile');
    expect(profile).toContain('sqlite/tests');
    expect(scripts.test).toEndWith(' ' + profile.join(' '));
    const lint = presetTestPaths('database', 'lint');
    for (const path of profile) {
      expect(lint.some((directory) => path === directory || path.startsWith(directory + '/'))).toBe(
        true,
      );
    }
  });

  it('applies the package rules to its tests', async () => {
    const request = await localPresetPackageVerifyRequest(REPO_ROOT, 'database');
    expect(request.projectRoot).toBe(join(REPO_ROOT, 'presets', 'database'));
    expect(request.presets).toEqual([...LOCAL_PRESET_PACKAGE_VERIFY_PRESETS]);
    expect(request.skipPresetProjectChecks).toBe(true);
    expect(request.ignoreOxlintRuleIds).toBeUndefined();
    expect(request.okLabel).toBe('preset package database');
    expect(request.entries).toContain('payload/**/*.ts');
    expect(request.entries).toContain('examples/**/*.ts');
    expect(request.entries).toContain('sqlite/examples/**/*.ts');
    const sqlite = request.lintOverrides?.find((override) =>
      override.files.includes('sqlite/**/*.ts'),
    );
    expect(sqlite?.rules).toMatchObject({
      'database/dao-boundaries': 'off',
      'database/test-database-boundaries': 'off',
      'database/sqlite-boundaries': 'error',
      'database/sqlite-test-boundaries': 'error',
    });
    expect(request.ignorePatterns).toContain('.quality-fixtures/**');
    const source = 'tests/system/oxlint/dao-boundaries.test.ts';
    const patterns = [
      ...(request.ignorePatterns ?? []),
      ...(request.lintOverrides?.flatMap((override) => override.files) ?? []),
    ];
    expect(patterns.filter((pattern) => new Glob(pattern).match(source))).toEqual([]);
  });
});
