import { expect, test } from 'bun:test';
import { copyFile, cp, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolvePresetContract, runCapturedProcess } from 'agent-quality-gate/shared/verify';

const root = resolve(import.meta.dir, '../..');
const fixture = join(root, '.quality-fixtures/driver-runtime');

async function installProject(cwd: string, driver: string) {
  const contract = await resolvePresetContract(['database'], false, { database: { driver } });
  for (const file of contract.files) {
    if (file.exampleOnly) continue;
    const destination = join(cwd, file.destination);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(file.absoluteSource, destination);
  }
  await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'));
  await cp(join(root, 'migrations'), join(cwd, 'migrations'), { recursive: true });
  await cp(join(fixture, 'failed-migrations'), join(cwd, 'failed-migrations'), { recursive: true });
  await mkdir(join(cwd, 'system/database/runtime'));
  await copyFile(
    join(fixture, driver + '.dao.ts'),
    join(cwd, 'system/database/runtime/runtime.dao.ts'),
  );
  await copyFile(join(fixture, 'runtime.test.ts'), join(cwd, 'tests/runtime.test.ts'));
  await copyFile(join(fixture, 'tsconfig.json'), join(cwd, 'tsconfig.json'));
}

test.each(['pg', 'postgres.js'])(
  'managed %s pool, migrations and template restore',
  async (driver) => {
    const cwd = await mkdtemp(join(tmpdir(), 'aqg-postgres-'));
    try {
      await installProject(cwd, driver);
      const types = await runCapturedProcess({
        command: join(root, 'node_modules/.bin/tsc'),
        args: ['--noEmit'],
        cwd,
      });
      expect(types.exitCode, types.stdout + types.stderr).toBe(0);
      const result = await runCapturedProcess({
        command: 'bun',
        args: ['tests/setup/testDatabase.bootstrap.ts', 'bun', 'test', 'tests/runtime.test.ts'],
        cwd,
      });
      expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
  120_000,
);
