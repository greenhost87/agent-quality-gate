import { mkdir, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writeTextFile } from '#system/process/files/files.ts';
import { readFixture } from '#system/tests/support/fixture-files.ts';
import {
  writeJsonProjectFile,
  writeNodeNextTypeScriptConfig,
} from '#system/tests/support/project-files.integration.ts';
import {
  makeTrackedTempDirectory,
  removeTrackedTempDirectories,
} from '#system/tests/support/tracked-temp-directories.integration.ts';

const tempDirectories: string[] = [];
const FIXTURES_ROOT = join(
  import.meta.dir,
  '../../../../system/tests/gate/.quality-fixtures',
  'verification',
);

export const configDependencies = {
  valibot: '1.4.2',
};
export const databaseDevDependencies = {
  '@testcontainers/postgresql': '12.0.4',
  testcontainers: '12.0.4',
};
export const databaseIgnoreScripts = ['ssh2', 'cpu-features'] as const;

export async function makeTempDirectory(prefix: string): Promise<string> {
  return await makeTrackedTempDirectory(tempDirectories, prefix);
}

export async function cleanupPresetVerificationProjects(): Promise<void> {
  await removeTrackedTempDirectories(tempDirectories);
}

export async function createProject(options: CreateProjectOptions): Promise<string> {
  const cwd = await makeTempDirectory('aqg-preset-project-');
  await mkdir(join(cwd, 'src'));
  await writeJsonProjectFile(cwd, 'package.json', {
    name: 'preset-fixture',
    private: true,
    type: 'module',
    ...(options.scripts ? { scripts: options.scripts } : {}),
    ...(options.ignoreScripts === undefined ? {} : { ignoreScripts: [...options.ignoreScripts] }),
    dependencies: options.dependencies ?? {},
    devDependencies: options.devDependencies ?? {},
  });
  await writeNodeNextTypeScriptConfig(cwd, {
    include: ['src/**/*.ts', 'system/**/*.ts'],
    ...(options.devDependencies?.['@types/bun'] ? { types: ['bun'] } : {}),
  });
  const fixtureCase = options.fixtureCase ?? 'export-value';
  const source = await readFixture(FIXTURES_ROOT, fixtureCase, 'src/index.ts');
  await writeTextFile(join(cwd, 'src', 'index.ts'), source);
  for (const name of Object.keys({ ...options.dependencies, ...options.devDependencies })) {
    const target = join(cwd, 'node_modules', name);
    await mkdir(dirname(target), { recursive: true });
    await symlink(join(import.meta.dir, '../../../../node_modules', name), target);
  }
  return cwd;
}

export type CreateProjectOptions = {
  fixtureCase?: 'debugger-with-export' | 'export-value' | 'env-token';
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  ignoreScripts?: readonly string[];
  scripts?: Record<string, string>;
};
