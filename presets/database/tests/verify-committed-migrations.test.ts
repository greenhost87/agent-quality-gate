import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTextFile, writeTextFile, runCapturedProcess } from 'agent-quality-gate/shared/verify';

import { expect, test } from 'bun:test';

import {
  captureCommittedMigrationDiff,
  formatCommittedMigrationViolations,
  RESTORED_MIGRATION_DIFF_RELATIVE_PATH,
  restoreCommittedMigrations,
  verifyCommittedMigrations,
  writeCommittedMigrationDiff,
} from 'agent-quality-gate/internal/presets/_shared/database-preflight/verify-committed-migrations.ts';

async function runGit(args: readonly string[], cwd: string): Promise<string> {
  const result = await runCapturedProcess({ command: 'git', args, cwd });
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.exitCode !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
  return result.stdout;
}

async function commitMigrations(root: string): Promise<void> {
  await runGit(['add', '--', 'migrations'], root);
  await runGit(
    [
      '-c',
      'user.name=Test User',
      '-c',
      'user.email=test@example.com',
      '-c',
      'core.autocrlf=false',
      'commit',
      '--quiet',
      '-m',
      'add migrations',
    ],
    root,
  );
}

test('protects committed migrations and saves their diff before restoring them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aqg-committed-migrations-'));
  const original = 'export const up = () => {};\n';
  const modified = 'migrations/001_initial.js';
  const staged = 'migrations/002_staged.js';
  const deleted = 'migrations/helpers/003_nested.js';
  const paths = [modified, staged, deleted];
  try {
    for (const path of paths) await writeTextFile(join(root, path), original);
    expect(await verifyCommittedMigrations(root)).toEqual({ ok: true, violations: [] });
    await runGit(['init', '--quiet', '--template=', '-b', 'main'], root);
    expect(await verifyCommittedMigrations(root)).toEqual({ ok: true, violations: [] });
    await commitMigrations(root);

    const added = 'migrations/004_new.js';
    await writeTextFile(join(root, added), original);
    await writeTextFile(join(root, 'src/index.ts'), 'export const value = 1;\n');
    expect(await verifyCommittedMigrations(root)).toEqual({ ok: true, violations: [] });

    await writeTextFile(join(root, modified), 'export const up = () => 1;\n');
    await writeTextFile(join(root, staged), 'export const up = () => 2;\n');
    await runGit(['add', '--', staged, added], root);
    await rm(join(root, deleted));

    const result = await verifyCommittedMigrations(root);
    if (!result.ok) throw new Error(result.error);
    expect(result.violations).toEqual(paths.map((path) => ({ path })));
    expect(formatCommittedMigrationViolations(result.violations)).toContain(
      'database-committed-migration:migrations/helpers/003_nested.js',
    );

    const diff = await captureCommittedMigrationDiff(root, paths);
    expect(await writeCommittedMigrationDiff(root, diff)).toBe(
      RESTORED_MIGRATION_DIFF_RELATIVE_PATH,
    );
    expect(await restoreCommittedMigrations(root, paths)).toEqual({ ok: true });
    const saved = await readTextFile(join(root, RESTORED_MIGRATION_DIFF_RELATIVE_PATH));
    expect(saved).toContain('+export const up = () => 1;');
    expect(saved).toContain('+export const up = () => 2;');
    const stagedPaths = await runGit(['diff', '--cached', '--name-only', '--', 'migrations'], root);
    expect(stagedPaths.trim()).toBe(added);
    for (const path of [...paths, added])
      expect(await readTextFile(join(root, path))).toBe(original);
    expect(await verifyCommittedMigrations(root)).toEqual({ ok: true, violations: [] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
