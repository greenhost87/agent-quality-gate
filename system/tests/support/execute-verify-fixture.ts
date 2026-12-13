import { join } from 'node:path';

import { afterAll, afterEach } from 'bun:test';

import {
  executeVerify,
  type ToolRunner,
  type VerifyResult,
} from '#system/gate/run/execute-verify.js';
import { writeTextFile } from '#system/process/files/files.js';
import { readFixture } from './fixture-files.js';
import { writeNodeNextProjectScaffold } from './project-files.integration.js';
import { runTestCommand } from './run-command.js';
import {
  makeTrackedTempDirectory,
  removeTrackedTempDirectories,
} from './tracked-temp-directories.integration.js';

const GATE_ROOT = join(import.meta.dir, '../../gate');
export const EXECUTE_VERIFY_REPO_ROOT = join(GATE_ROOT, '../..');
export const EXECUTE_VERIFY_FIXTURES_ROOT = join(
  import.meta.dir,
  '../gate/.quality-fixtures/execute-verify',
);
export const EXECUTE_VERIFY_FIXTURE_ENTRIES = ['src/index.ts'] as const;

/** Run executeVerify against the `database` preset scenario. */
export async function executeVerifyDatabasePreset(
  projectRoot: string,
  run: ToolRunner,
): Promise<VerifyResult> {
  return await executeVerify(
    {
      projectRoot,
      entries: [...EXECUTE_VERIFY_FIXTURE_ENTRIES],
      presets: ['database'],
      skipPresetProjectChecks: true,
    },
    run,
  );
}

export type ExecuteVerifyProjectBundle = {
  sharedCleanProject: () => Promise<string>;
  runVerifyWithLauncher: (cwd: string, run: ToolRunner) => Promise<VerifyResult>;
};

/** Create a clean fixture project and run verify with the given launcher. */
export async function runCleanProjectVerify(
  projects: ExecuteVerifyProjectBundle,
  run: ToolRunner,
): Promise<{ cwd: string; result: VerifyResult }> {
  const cwd = await projects.sharedCleanProject();
  const result = await projects.runVerifyWithLauncher(cwd, run);
  return { cwd, result };
}

export function useExecuteVerifyProjects(): {
  createTypeScriptProject: (indexFixture: string) => Promise<string>;
  sharedCleanProject: () => Promise<string>;
  makeTempDirectory: (prefix: string) => Promise<string>;
  runVerifyWithLauncher: (cwd: string, run: ToolRunner) => Promise<VerifyResult>;
  initializeGitRepository: (cwd: string) => Promise<void>;
  runCommand: (
    command: string,
    args: readonly string[],
    cwd: string,
  ) => Promise<{ exitCode: number; stderr: string; stdout: string }>;
} {
  const tempDirectories: string[] = [];

  afterEach(async () => {
    await removeTrackedTempDirectories(tempDirectories);
  });

  async function makeTempDirectory(prefix: string): Promise<string> {
    return await makeTrackedTempDirectory(tempDirectories, prefix);
  }

  const sharedDirectories: string[] = [];
  afterAll(async () => removeTrackedTempDirectories(sharedDirectories));
  let clean: Promise<string> | undefined;

  // Only for cases that leave the source tree unchanged. AQG owns the generated configs.
  async function sharedCleanProject(): Promise<string> {
    return (clean ??= createTypeScriptProject('clean-function/src/index.ts', sharedDirectories));
  }

  async function createTypeScriptProject(
    indexFixture: string,
    directories = tempDirectories,
  ): Promise<string> {
    const source = await readFixture(EXECUTE_VERIFY_FIXTURES_ROOT, indexFixture);
    const cwd = await makeTrackedTempDirectory(directories, 'quality-gate-project-');
    await writeNodeNextProjectScaffold(cwd, 'quality-gate-fixture');
    await writeTextFile(join(cwd, 'src', 'index.ts'), source);
    return cwd;
  }

  async function runVerifyWithLauncher(cwd: string, run: ToolRunner): Promise<VerifyResult> {
    return await executeVerify(
      {
        projectRoot: cwd,
        entries: EXECUTE_VERIFY_FIXTURE_ENTRIES,
        skipPresetProjectChecks: true,
      },
      run,
    );
  }

  async function runCommand(
    command: string,
    args: readonly string[],
    cwd: string,
  ): Promise<{ exitCode: number; stderr: string; stdout: string }> {
    return await runTestCommand(command, args, cwd);
  }

  async function initializeGitRepository(cwd: string): Promise<void> {
    for (const args of [
      ['init', '--quiet', '--template='],
      ['add', '.'],
      [
        '-c',
        'user.name=Test User',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--quiet',
        '-m',
        'Initial',
      ],
    ]) {
      const result = await runCommand('git', args, cwd);
      if (result.exitCode !== 0) {
        throw new Error(result.stderr);
      }
    }
  }

  return {
    createTypeScriptProject,
    sharedCleanProject,
    makeTempDirectory,
    runVerifyWithLauncher,
    initializeGitRepository,
    runCommand,
  };
}
