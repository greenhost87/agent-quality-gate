import { describe, expect, it } from 'bun:test';

import type { OxlintRuleSetting } from 'agent-quality-gate/shared/oxlint';
import {
  applyConfiguredRules,
  parsePresetConfig,
  resolveManagedFileDestination,
} from 'agent-quality-gate/internal/presets/database-sqlite/gate-config.ts';

const CUSTOM_DATABASE_DIRECTORY = 'src/server/database';
const CUSTOM_TEST_DATABASE_PATH = 'src/tests/setup/testDatabase.ts';

describe('database-sqlite preset gate config', () => {
  it('parses a project-relative database directory', () => {
    expect(parsePresetConfig({ databaseDirectory: CUSTOM_DATABASE_DIRECTORY })).toEqual({
      databaseDirectory: CUSTOM_DATABASE_DIRECTORY,
    });
  });

  it('rejects unsafe database directories', () => {
    expect(parsePresetConfig({ databaseDirectory: '/tmp/database' })).toBeUndefined();
    expect(parsePresetConfig({ databaseDirectory: '../database' })).toBeUndefined();
    expect(parsePresetConfig({ databaseDirectory: 'src\\database' })).toBeUndefined();
  });

  it('parses the setup path independently and rejects unsafe or renamed setup files', () => {
    expect(parsePresetConfig({ testDatabasePath: CUSTOM_TEST_DATABASE_PATH })).toEqual({
      testDatabasePath: CUSTOM_TEST_DATABASE_PATH,
    });
    for (const testDatabasePath of [
      '/tmp/testDatabase.ts',
      '../testDatabase.ts',
      'src\\testDatabase.ts',
      'src/setup.ts',
    ]) {
      expect(
        parsePresetConfig({ databaseDirectory: CUSTOM_DATABASE_DIRECTORY, testDatabasePath }),
      ).toEqual({ databaseDirectory: CUSTOM_DATABASE_DIRECTORY });
    }
  });

  it('configures both rules and relocates the selected managed files', () => {
    const rules: Record<string, OxlintRuleSetting> = {
      'database-sqlite/boundaries': { severity: 'error', phase: 'boundaries' },
      'database-sqlite/test-boundaries': { severity: 'error', phase: 'boundaries' },
    };
    const config = {
      databaseDirectory: CUSTOM_DATABASE_DIRECTORY,
      testDatabasePath: CUSTOM_TEST_DATABASE_PATH,
    };

    applyConfiguredRules(rules, config);

    expect(rules['database-sqlite/boundaries']).toEqual({
      severity: 'error',
      phase: 'boundaries',
      options: config,
    });
    expect(rules['database-sqlite/test-boundaries']).toEqual({
      severity: 'error',
      phase: 'boundaries',
      options: config,
    });
    expect(resolveManagedFileDestination('system/database/connection.ts', config)).toBe(
      'src/server/database/connection.ts',
    );
    expect(resolveManagedFileDestination('tests/setup/testDatabase.ts', config)).toBe(
      CUSTOM_TEST_DATABASE_PATH,
    );
    expect(resolveManagedFileDestination('tests/setup/testDatabase.ts', {})).toBe(
      'tests/setup/testDatabase.ts',
    );
    expect(
      resolveManagedFileDestination('system/database/migrate.ts', {
        testDatabasePath: CUSTOM_TEST_DATABASE_PATH,
      }),
    ).toBe('system/database/migrate.ts');
  });
});
