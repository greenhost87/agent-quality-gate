import { Glob } from 'bun';
import { describe, expect, it } from 'bun:test';
import { join } from 'node:path';

import {
  LOCAL_PRESET_PACKAGE_VERIFY_PRESETS,
  localPresetPackageVerifyRequest,
} from '#system/scripts/self-verify/preset-baseline-verify.ts';
import type { Diagnostic } from '#system/gate/run/check-result.ts';
import { filterIgnoredOxlintDiagnostics } from '#system/gate/run/oxlint/diagnostics.ts';

const REPO_ROOT = join(import.meta.dir, '..', '..', '..', '..');

describe('local preset package verify', () => {
  it('applies the package rules to its tests', async () => {
    const request = await localPresetPackageVerifyRequest(REPO_ROOT, 'database');
    expect(request.projectRoot).toBe(join(REPO_ROOT, 'presets', 'database'));
    expect(request.presets).toEqual([...LOCAL_PRESET_PACKAGE_VERIFY_PRESETS]);
    expect(request.skipPresetProjectChecks).toBe(true);
    expect(request.ignoreOxlintRuleIds).toBeUndefined();
    expect(request.okLabel).toBe('preset package database');
    expect(request.entries).toContain('payload/**/*.ts');
    expect(request.entries).toContain('examples/**/*.ts');
    expect(request.ignorePatterns).toContain('.quality-fixtures/**');
    const source = 'tests/system/oxlint/dao-boundaries.test.ts';
    const patterns = [
      ...(request.ignorePatterns ?? []),
      ...(request.lintOverrides?.flatMap((override) => override.files) ?? []),
    ];
    expect(patterns.filter((pattern) => new Glob(pattern).match(source))).toEqual([]);
  });

  it('does not apply the incompatible PostgreSQL preset to the SQLite package', async () => {
    const request = await localPresetPackageVerifyRequest(REPO_ROOT, 'database-sqlite');
    expect(request.presets).not.toContain('database');
    expect(request.presets).toContain('database-sqlite');
    expect(request.presets).toContain('config');
    expect(request.ignoreOxlintRuleIds).toBeUndefined();
  });
});

describe('filterIgnoredOxlintDiagnostics', () => {
  it('drops ignored rule diagnostics and reports when nothing remains', () => {
    const mixed: Diagnostic[] = [
      {
        source: 'oxlint',
        ruleId: 'database/dao-boundaries',
        severity: 'error',
        message: 'dao boundary',
        location: { path: 'src/a.ts', line: 1, column: 1 },
      },
      {
        source: 'oxlint',
        ruleId: 'aqg/no-class',
        severity: 'error',
        message: 'class found',
        location: { path: 'src/b.ts', line: 1, column: 1 },
      },
    ];
    const filtered = filterIgnoredOxlintDiagnostics(mixed, new Set(['database/dao-boundaries']));
    expect(filtered.diagnostics).toHaveLength(1);
    expect(filtered.diagnostics[0]?.ruleId).toBe('aqg/no-class');
    expect(filtered.hasRemainingIssues).toBe(true);

    const onlyOwn = filterIgnoredOxlintDiagnostics(
      [
        {
          source: 'oxlint',
          ruleId: 'database/dao-boundaries',
          severity: 'error',
          message: 'dao boundary',
          location: { path: 'src/a.ts', line: 1, column: 1 },
        },
      ],
      new Set(['database/dao-boundaries']),
    );
    expect(onlyOwn.hasRemainingIssues).toBe(false);
  });
});
