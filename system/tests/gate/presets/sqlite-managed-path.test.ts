import { existsSync } from 'node:fs';
import { symlink, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { preparePresetChecks } from '#system/gate/run/preset-preflight.ts';
import { streamResultFromVerifyResult } from '#system/gate/public-verify/verify-streams.ts';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { runTestCommand } from '#system/tests/support/run-command.ts';

import {
  cleanupPresetVerificationProjects,
  configDependencies,
  createProject,
  databaseDevDependencies,
  databaseIgnoreScripts,
} from './preset-verification-project.integration.ts';

afterEach(cleanupPresetVerificationProjects);

const syncScript = '.aqg/database/scripts/sync-database-managed.ts';
const defaultSetup = 'tests/setup/testDatabase.ts';
const configuredSetup = 'cli/src/tests/setup/testDatabase.ts';
const databaseDirectory = 'cli/src/platform/database';
const settings = {
  config: { environmentPath: 'src/env.ts' },
  database: {
    engine: 'sqlite',
    databaseDirectory,
    testDatabasePath: configuredSetup,
  },
};

async function createSqliteProject() {
  const root = await createProject({ dependencies: configDependencies });
  const result = await preparePresetChecks(root, ['database'], settings);
  if (!('exitCode' in result)) expect.unreachable();
  expect(streamResultFromVerifyResult(result).stderr).toContain(`${configuredSetup} (missing)`);
  return root;
}

async function verifiedPaths(root: string, config: Record<string, object>) {
  const result = await preparePresetChecks(root, ['database'], config);
  if ('exitCode' in result) expect.unreachable(streamResultFromVerifyResult(result).stderr);
  return result.managedFilePaths;
}

async function expectSyncFailure(root: string, destination: string) {
  const result = await runTestCommand('bun', [syncScript], root);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(destination);
}

async function syncFiles(projectRoot: string) {
  const result = await runTestCommand('bun', [syncScript], projectRoot);
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
}

test('SQLite preflight refreshes and enforces the configured setup file', async () => {
  const projectRoot = await createSqliteProject();
  expect(existsSync(join(projectRoot, '.aqg', 'database', defaultSetup))).toBe(false);

  await syncFiles(projectRoot);
  expect(existsSync(join(projectRoot, 'src/env.ts'))).toBe(true);

  const paths = await verifiedPaths(projectRoot, settings);
  expect(paths.has(configuredSetup)).toBe(true);
  expect(paths.has(defaultSetup)).toBe(false);

  await writeTextFile(join(projectRoot, configuredSetup), 'export {};\n');
  const drift = await preparePresetChecks(projectRoot, ['database'], settings);
  if (!('exitCode' in drift)) {
    expect.unreachable('verify should reject managed setup content drift');
  }
  expect(streamResultFromVerifyResult(drift).stderr).toContain(`${configuredSetup} (modified)`);
});

test('SQLite sync leaves former destinations alone after reverting to default paths', async () => {
  const root = await createSqliteProject();
  await syncFiles(root);

  const former = [
    databaseDirectory + '/connection.ts',
    databaseDirectory + '/migrate.ts',
    configuredSetup,
    'src/env.ts',
  ];
  for (const path of former) await writeTextFile(join(root, path), 'export {};\n');
  const defaults = { database: { engine: 'sqlite' } };
  const missing = await preparePresetChecks(root, ['database'], defaults);
  if (!('exitCode' in missing)) expect.unreachable();
  expect(streamResultFromVerifyResult(missing).stderr).toContain(
    'system/database/connection.ts (missing)',
  );
  await syncFiles(root);
  for (const path of former) expect(await readTextFile(join(root, path))).toBe('export {};\n');
  const paths = await verifiedPaths(root, defaults);
  expect(paths.has(defaultSetup)).toBe(true);
});

test('sync checks every source before overwriting a destination', async () => {
  const root = await createSqliteProject();
  await writeTextFile(join(root, 'src/env.ts'), 'export {};\n');
  await unlink(join(root, '.aqg/database', configuredSetup));
  await expectSyncFailure(root, configuredSetup);
  expect(await readTextFile(join(root, 'src/env.ts'))).toBe('export {};\n');
  expect(existsSync(join(root, databaseDirectory, 'connection.ts'))).toBe(false);
});

test('sync refuses a destination that became a symlink after verification', async () => {
  const root = await createSqliteProject();
  const original = join(root, 'src/index.ts');
  const contents = await readTextFile(original);
  await symlink(original, join(root, settings.config.environmentPath));
  await expectSyncFailure(root, settings.config.environmentPath);
  expect(await readTextFile(original)).toBe(contents);
});

test('PostgreSQL sync includes the driver, bootstrap, SQL fixture and renamed environment helper', async () => {
  const root = await createProject({
    dependencies: configDependencies,
    devDependencies: databaseDevDependencies,
    ignoreScripts: databaseIgnoreScripts,
  });
  const config = { config: settings.config };
  await preparePresetChecks(root, ['database'], config);
  await syncFiles(root);
  const paths = await verifiedPaths(root, config);
  expect(paths.has('system/database/driver.ts')).toBe(true);
  expect(paths.has('tests/setup/testDatabase.bootstrap.ts')).toBe(true);
  expect(paths.has('tests/setup/fixtures/terminate-database-connections.sql')).toBe(true);
  expect(paths.has('src/env.ts')).toBe(true);
  expect(existsSync(join(root, 'database-examples.md'))).toBe(false);
});
