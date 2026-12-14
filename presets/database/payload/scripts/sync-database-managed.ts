/**
 * Run after verify with bun .aqg/database/scripts/sync-database-managed.ts [project-root].
 * Only the files selected by the latest verification belong to this sync.
 */
import { lstatSync } from 'node:fs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import * as v from 'valibot';

const SyncPlan = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(
    v.object({
      preset: v.picklist(['config', 'database']),
      destination: v.pipe(
        v.string(),
        v.check(
          (path) =>
            !isAbsolute(path) &&
            !path.includes('\\') &&
            !path.includes('\0') &&
            path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
        ),
      ),
    }),
  ),
  v.minLength(1),
);

function checkPath(root: string, path: string, required: boolean): void {
  for (let cursor = path; cursor !== root; cursor = dirname(cursor)) {
    const stats = lstatSync(cursor, { throwIfNoEntry: false });
    if (!stats && !required) continue;
    if (cursor === path ? !stats?.isFile() : !stats?.isDirectory()) {
      throw new Error(`Missing or unsafe path ${cursor}`);
    }
  }
}

async function sync(projectRoot: string): Promise<void> {
  const planPath = join(projectRoot, '.aqg/database/managed-files.json');
  checkPath(projectRoot, planPath, true);
  const files = v.parse(SyncPlan, await readFile(planPath, 'utf8'));
  const copies = files.map(({ preset, destination }) => {
    const source = join(projectRoot, '.aqg', preset, destination);
    const target = join(projectRoot, destination);
    checkPath(projectRoot, source, true);
    checkPath(projectRoot, target, false);
    return { source, target, destination };
  });

  for (const { source, target, destination } of copies) {
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
    console.log('[database sync] copied %s', destination);
  }
}

if (import.meta.main) {
  try {
    await sync(resolve(process.argv[2] ?? process.cwd()));
  } catch (error) {
    console.error(
      '[database sync] %s. Run verify to refresh .aqg',
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  }
}
