import { mkdir, symlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { verifyManagedPresetFiles } from '#system/presets/reconcile-preset-files.ts';
import {
  verifyPresetDependencies,
  formatDependencyViolations,
  formatIgnoreScriptsViolations,
} from '#system/presets/verify-preset-dependencies.ts';

import { afterEach, describe, expect, it } from 'bun:test';
import { format } from 'oxfmt';

import { homeInstalledPresetRoot } from '#system/config/agent-quality-gate-home.ts';
import { onlyOxlint } from '../run/verify-phases-helpers.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { preparePresetChecks } from '#system/gate/run/preset-preflight.ts';
import { runActivePresetPreflights } from '#system/presets/load-preset-check.ts';
import { writeJsonProjectFile } from '#system/tests/support/project-files.ts';
import { resolvePresetContract } from '#system/presets/preset-catalog.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { streamResultFromVerifyResult } from '#system/gate/public-verify/verify-streams.ts';
import {
  cleanupPresetVerificationProjects,
  configDependencies,
  createProject,
  databaseDevDependencies,
  databaseIgnoreScripts,
  makeTempDirectory,
} from './preset-verification-project.js';

useIsolatedAgentQualityGateHome();

afterEach(async () => {
  await cleanupPresetVerificationProjects();
});

async function expectRejectedMessage<T>(promise: Promise<T>, message: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof Error)) {
      expect.unreachable('expected Error');
    }
    expect(error.message).toContain(message);
    return;
  }
  expect.unreachable(`expected rejection containing ${message}`);
}

describe('preset verification', () => {
  it('rejects dependency cycles and reloads a corrected manifest on the next run', async () => {
    const writeManifest = async (name: string, requires: string[]) =>
      writeTextFile(
        join(homeInstalledPresetRoot(name), 'manifest.json'),
        JSON.stringify({ name, requires, files: [], dependencies: [] }),
      );
    await writeManifest('outer', ['inner']);
    await writeManifest('inner', ['outer']);
    await expectRejectedMessage(resolvePresetContract(['outer']), 'cyclic preset dependency');

    await writeManifest('inner', ['config']);
    const result = await resolvePresetContract(['outer', 'config', 'inner']);
    expect(result.names).toEqual(['baseline', 'config', 'inner', 'outer']);
  });

  it('resolves database transitively to include config and keeps baseline by default', async () => {
    const database = await resolvePresetContract(['database']);
    expect(database.names).toEqual(['baseline', 'config', 'database']);
    expect(database.ignoreScripts).toEqual(['ssh2', 'cpu-features']);
    expect(database.files.some((file) => file.destination === 'system/config/environment.ts')).toBe(
      true,
    );
    expect(
      database.files.some((file) => file.destination === 'system/database/connection.ts'),
    ).toBe(true);
    expect(database.plugins.some((plugin) => plugin.name === 'aqg')).toBe(true);
    expect(database.rules['aqg/console-format-placeholders']).toBe('error');

    const config = await resolvePresetContract(['config']);
    expect(config.names).toEqual(['baseline', 'config']);
    expect(config.files.some((file) => file.destination === 'system/database/connection.ts')).toBe(
      false,
    );

    expect((await resolvePresetContract([])).names).toEqual(['baseline']);
    expect((await resolvePresetContract(['baseline'])).names).toEqual(['baseline']);
    expect((await resolvePresetContract([])).rules['aqg/no-inline-multiline-test-data']).toBe(
      'error',
    );
    await expectRejectedMessage(resolvePresetContract(['unknown']), 'unknown preset');
    await expectRejectedMessage(resolvePresetContract(['packages']), 'unknown preset');
    await expectRejectedMessage(resolvePresetContract(['module-placement']), 'unknown preset');
    await expectRejectedMessage(resolvePresetContract(['test-colocation']), 'unknown preset');
    await expectRejectedMessage(
      resolvePresetContract(['database', 'database-sqlite']),
      'mutually exclusive database drivers',
    );
  });

  it('drops the shipped baseline without removing other presets or their dependencies', async () => {
    const bare = await resolvePresetContract(['baseline'], false);
    expect(bare.names).toEqual([]);
    expect(bare.plugins).toEqual([]);
    expect(bare.rules).toEqual({});
    expect(bare.overrides).toEqual([]);
    expect((await resolvePresetContract(['database'], false)).names).toEqual([
      'config',
      'database',
    ]);
    await expectRejectedMessage(resolvePresetContract([], 'not-installed'), 'unknown preset');
  });

  it('reports database dependencies declared in the wrong section', async () => {
    const { dependencies } = await resolvePresetContract(['database']);
    const result = verifyPresetDependencies(
      {
        dependencies: { ...configDependencies, ...databaseDevDependencies },
        devDependencies: databaseDevDependencies,
      },
      dependencies,
    );
    expect(formatDependencyViolations(result.violations)).toContain(
      'belongs in "devDependencies" but also appears in "dependencies"',
    );
  });

  it('requires the database preset script exclusions', async () => {
    const { dependencies, ignoreScripts } = await resolvePresetContract(['database']);
    const result = verifyPresetDependencies(
      {
        dependencies: configDependencies,
        devDependencies: databaseDevDependencies,
      },
      dependencies,
      ignoreScripts,
    );
    const message = formatIgnoreScriptsViolations(result.ignoreScriptsViolations);
    expect(message).toContain('ignoreScripts');
    expect(message).toContain('ssh2');
    expect(message).toContain('cpu-features');
  });

  it('accepts project formatting of managed files and examples but rejects changed code', async () => {
    const cwd = await makeTempDirectory('managed-config-');
    const { files } = await resolvePresetContract(['config']);
    const destination = 'system/config/environment.ts';
    const managedPath = join(cwd, destination);
    const examplePath = join(cwd, '.aqg', 'config', destination);
    const check = () => verifyManagedPresetFiles(cwd, files);

    expect(await check()).toMatchObject({
      ok: true,
      mismatches: [{ destination, reason: 'missing' }],
    });
    expect(existsSync(managedPath)).toBe(false);
    const original = await readTextFile(examplePath);
    const changed = original.replace('NODE_ENV', 'OTHER_ENV');
    await writeTextFile(managedPath, changed);
    await writeTextFile(examplePath, changed);

    expect(await check()).toMatchObject({
      ok: true,
      mismatches: [{ destination, reason: 'modified' }],
    });
    expect(await readTextFile(managedPath)).toBe(changed);
    expect(await readTextFile(examplePath)).toBe(original);

    const formatted = await format(managedPath, original, {
      semi: false,
      singleQuote: false,
      useTabs: true,
      printWidth: 65,
      endOfLine: 'crlf',
    });
    expect(formatted.code).not.toBe(original);
    await writeTextFile(managedPath, formatted.code);
    await writeTextFile(examplePath, formatted.code);

    expect(await check()).toEqual({ ok: true, mismatches: [] });
    expect(await readTextFile(managedPath)).toBe(formatted.code);
    expect(await readTextFile(examplePath)).toBe(formatted.code);
  });

  it('points database managed-file mismatches to the integration test example', async () => {
    const cwd = await createProject({
      dependencies: configDependencies,
      devDependencies: databaseDevDependencies,
      ignoreScripts: databaseIgnoreScripts,
    });

    const result = await preparePresetChecks(cwd, ['database'], {});
    expect(result).toMatchObject({
      exitCode: 1,
      opaqueText: expect.stringContaining(
        'hint:database-examples — .aqg/database/database-examples.md',
      ),
    });
  });

  it('refuses symlink destinations, symlink parents, and non-file destinations', async () => {
    const { files } = await resolvePresetContract(['config']);
    const cwd = await makeTempDirectory('managed-links-');
    const target = join(cwd, 'system/config/environment.ts');
    await mkdir(join(cwd, 'system/config'), { recursive: true });
    const outside = await makeTempDirectory('managed-outside-');
    await writeTextFile(join(outside, 'source.ts'), 'export {};');
    await symlink(join(outside, 'source.ts'), target);
    expect(await verifyManagedPresetFiles(cwd, files)).toMatchObject({
      ok: false,
      error: expect.stringContaining('symlink'),
    });

    const directory = await makeTempDirectory('managed-directory-');
    await mkdir(join(directory, 'system/config/environment.ts'), { recursive: true });
    expect(await verifyManagedPresetFiles(directory, files)).toMatchObject({
      ok: false,
      error: expect.stringContaining('non-file'),
    });

    const parentLinkProject = await makeTempDirectory('managed-parent-');
    await mkdir(join(outside, 'config'));
    await symlink(outside, join(parentLinkProject, 'system'));
    const external = join(outside, 'config/environment.ts');
    const refused = { ok: false, error: expect.stringContaining('symlink parent') };
    expect(await verifyManagedPresetFiles(parentLinkProject, files)).toMatchObject(refused);
    expect(existsSync(external)).toBe(false);
    await writeTextFile(external, '// tampered');
    expect(await verifyManagedPresetFiles(parentLinkProject, files)).toMatchObject(refused);
    expect(await readTextFile(external)).toBe('// tampered');

    const partialProject = await makeTempDirectory('managed-partial-');
    const { files: databaseFiles } = await resolvePresetContract(['database']);
    await mkdir(join(outside, 'setup'));
    await symlink(outside, join(partialProject, 'tests'));
    expect(await verifyManagedPresetFiles(partialProject, databaseFiles)).toMatchObject({
      ok: false,
      error: expect.stringContaining('symlink parent'),
    });
    expect(existsSync(join(partialProject, 'system', 'config', 'environment.ts'))).toBe(false);
    expect(existsSync(join(partialProject, 'system', 'database', 'connection.ts'))).toBe(false);
    expect(existsSync(join(outside, 'setup', 'testDatabase.ts'))).toBe(false);
  });

  it('skips oxlint and fallow when preflight fails', async () => {
    const cwd = await createProject({
      fixtureCase: 'debugger-with-export',
    });

    const result = await executeVerify(
      { projectRoot: cwd, entries: ['src/index.ts'], presets: ['database'] },
      async () => {
        throw new Error('analyzers must not start after preflight failure');
      },
    );

    expect(result.exitCode).toBe(1);
    expect(streamResultFromVerifyResult(result).stdout).toBe('');
    expect(streamResultFromVerifyResult(result).stderr).toContain('preset dependency check failed');
    expect(streamResultFromVerifyResult(result).stderr).toContain('is missing');
  });

  it('enforces preset oxlint rules only when the preset is active', async () => {
    const projectRoot = await createProject({
      fixtureCase: 'env-token',
      devDependencies: { '@types/bun': '1.4.0' },
    });
    const request = { projectRoot, entries: ['src/index.ts'], skipPresetProjectChecks: true };
    const active = await executeVerify({ ...request, presets: ['config'] }, onlyOxlint);
    expect(active.exitCode).toBe(1);
    expect(active.diagnostics).toContainEqual(
      expect.objectContaining({
        ruleId: 'config/environment-boundaries',
        location: expect.objectContaining({ path: 'src/index.ts' }),
      }),
    );
    const inactive = await resolvePresetContract([]);
    expect(inactive.rules['config/environment-boundaries']).toBeUndefined();
  });

  it('reports only unsafe concurrent test scripts when database policy is active', async () => {
    const projectRoot = await makeTempDirectory('aqg-script-policy-');
    await writeJsonProjectFile(projectRoot, 'package.json', {
      scripts: {
        test: 'bun test --concurrent',
        'test:message': 'echo bun test --concurrent',
      },
    });
    const database = await resolvePresetContract(['database']);
    const rejected = await runActivePresetPreflights(projectRoot, database.activated);
    expect(rejected?.diagnostics).toMatchObject([
      {
        ruleId: 'database-concurrent-script',
        message: expect.stringMatching(/\ndatabase-concurrent-script:test$/u),
      },
    ]);

    const config = await resolvePresetContract(['config']);
    expect(await runActivePresetPreflights(projectRoot, config.activated)).toBeUndefined();
  });
});
