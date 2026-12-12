import { lstat, readdir, rmdir, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { oxlintConfigDirectory } from '#system/config/project-artifacts.js';

async function ignoreFilesystemCodes(
  run: () => Promise<void>,
  ignoredCodes: readonly string[],
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      typeof error.code === 'string' &&
      ignoredCodes.includes(error.code)
    ) {
      return;
    }
    throw error;
  }
}

const scratchNames = {
  oxlint: /^[a-z0-9]+-([a-z0-9]{8,})-[a-f0-9]{1,8}\.config\.ts$/u,
  fallow: /^(?:sample-check-)?[a-z0-9]+-([a-z0-9]{8,})-[a-f0-9]{1,8}(?:\.out)?\.json$/u,
};

async function cleanDirectory(root: string, name: keyof typeof scratchNames, owned: Set<string>) {
  const directory = join(root, name);
  await ignoreFilesystemCodes(async () => {
    if (!(await lstat(directory)).isDirectory()) return;
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const path = join(directory, entry.name);
      const timestamp = scratchNames[name].exec(entry.name)?.[1];
      if (!owned.has(path) && (!timestamp || Date.now() - Number.parseInt(timestamp, 36) < 600_000))
        continue;
      await ignoreFilesystemCodes(async () => unlink(path), ['ENOENT']);
    }
    await ignoreFilesystemCodes(async () => rmdir(directory), ['ENOTEMPTY']);
  }, ['ENOENT']);
}

export async function removeEphemeralProjectConfigs(
  projectRoot: string,
  paths: EphemeralProjectConfigPaths,
): Promise<void> {
  const root = resolve(projectRoot, '.aqg');
  const owned = new Set(paths.fallowConfigPaths);
  const fix = paths.oxlintConfigPath;
  if (fix && dirname(fix) === oxlintConfigDirectory(projectRoot)) {
    await ignoreFilesystemCodes(async () => unlink(fix), ['ENOENT']);
  } else if (fix) owned.add(fix);
  await ignoreFilesystemCodes(async () => {
    if (!(await lstat(root)).isDirectory()) return;
    await Promise.all([
      cleanDirectory(root, 'fallow', owned),
      cleanDirectory(root, 'oxlint', owned),
    ]);
  }, ['ENOENT']);
}

export type EphemeralProjectConfigPaths = {
  oxlintConfigPath?: string;
  fallowConfigPaths: string[];
};
