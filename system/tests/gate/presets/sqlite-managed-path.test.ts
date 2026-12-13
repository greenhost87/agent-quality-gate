import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { preparePresetChecks } from '#system/gate/run/preset-preflight.ts';
import { streamResultFromVerifyResult } from '#system/gate/public-verify/verify-streams.ts';
import { writeTextFile } from '#system/process/files/files.ts';
import { runTestCommand } from '#system/tests/support/run-command.ts';

import {
  cleanupPresetVerificationProjects,
  configDependencies,
  createProject,
} from './preset-verification-project.integration.ts';

afterEach(cleanupPresetVerificationProjects);

const defaultSetup = 'tests/setup/testDatabase.ts';
const configuredSetup = 'cli/src/tests/setup/testDatabase.ts';

test('SQLite preflight refreshes and enforces the configured setup file', async () => {
  const projectRoot = await createProject({ dependencies: configDependencies });
  const presets = ['database'];
  const settings = {
    config: { environmentPath: 'cli/src/system/config/environment.ts' },
    database: {
      engine: 'sqlite',
      databaseDirectory: 'cli/src/platform/database',
      testDatabasePath: configuredSetup,
    },
  };
  const missing = await preparePresetChecks(projectRoot, presets, settings);
  if (!('exitCode' in missing)) {
    expect.unreachable('verify should reject a missing configured setup file');
  }
  expect(streamResultFromVerifyResult(missing).stderr).toContain(`${configuredSetup} (missing)`);
  expect(existsSync(join(projectRoot, '.aqg', 'database-sqlite', defaultSetup))).toBe(false);

  const sync = await runTestCommand(
    'bun',
    ['.aqg/database-sqlite/scripts/sync-database-sqlite-managed.ts'],
    projectRoot,
  );
  expect(sync.stderr).toBe('');
  expect(sync.exitCode).toBe(0);

  const prepared = await preparePresetChecks(projectRoot, ['database-sqlite'], {
    config: settings.config,
    'database-sqlite': {
      databaseDirectory: settings.database.databaseDirectory,
      testDatabasePath: configuredSetup,
    },
  });
  if ('exitCode' in prepared) {
    expect.unreachable(streamResultFromVerifyResult(prepared).stderr);
  }
  expect(prepared.managedFilePaths.has(configuredSetup)).toBe(true);
  expect(prepared.managedFilePaths.has(defaultSetup)).toBe(false);

  await writeTextFile(join(projectRoot, configuredSetup), 'export {};\n');
  const drift = await preparePresetChecks(projectRoot, presets, settings);
  if (!('exitCode' in drift)) {
    expect.unreachable('verify should reject managed setup content drift');
  }
  expect(streamResultFromVerifyResult(drift).stderr).toContain(`${configuredSetup} (modified)`);
});
