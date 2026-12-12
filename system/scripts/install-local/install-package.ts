import { lstatSync } from 'node:fs';
import { readdir, copyFile, cp, mkdir, mkdtemp, rename, rm, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathExists } from '#system/process/files/files.js';
import { validateStandalonePackage } from '#system/distribution/validate-package.js';
import { installAnalyzers } from './install-analyzers.js';
import { runRequired } from '../run-required/run-required.js';
import { standalonePackageRoot } from '#system/distribution/standalone-runtime.js';

const packageEntries = new Set([
  'package.json',
  'standalone.json',
  'aqg',
  'dist',
  'docs',
  'node_modules',
  'LICENSE',
  'README.md',
  '.ready',
  '.DS_Store',
]);

/** Never replace an unrelated directory, even when the new distribution is valid. */
export async function assertInstallTarget(prefix: string): Promise<void> {
  const stat = lstatSync(prefix, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory())
    throw new Error('Expected an installation directory, not a file or symlink: ' + prefix);
  const entries = await readdir(prefix);
  if (entries.length === 0) return;
  try {
    await validateStandalonePackage(prefix);
  } catch (error) {
    throw new Error('Refusing to replace ' + prefix + '. Use a new directory. ' + String(error), {
      cause: error,
    });
  }
  const foreign = entries.find((entry) => !packageEntries.has(entry));
  if (foreign) throw new Error('Refusing to replace unrelated file: ' + join(prefix, foreign));
}

async function replacePackage(staged: string, prefix: string, workspace: string): Promise<void> {
  await validateStandalonePackage(staged);
  await assertInstallTarget(prefix);
  const previous = join(workspace, 'previous');
  const existing = await pathExists(prefix);
  if (existing) await rename(prefix, previous);
  try {
    if (existing) await assertInstallTarget(previous);
    await rename(staged, prefix);
  } catch (error) {
    if (existing) await rename(previous, prefix);
    throw error;
  }
  if (existing) await rm(previous, { recursive: true, force: true });
}

/** Stage, validate, and replace on the same filesystem; failed installs preserve the prefix. */
async function stagePackage(
  prefix: string,
  populate: (staged: string, workspace: string) => void | Promise<void>,
): Promise<void> {
  await assertInstallTarget(prefix);
  await mkdir(dirname(prefix), { recursive: true });
  const workspace = await mkdtemp(join(dirname(prefix), '.aqg-install-'));
  try {
    const staged = join(workspace, 'package');
    await populate(staged, workspace);
    await replacePackage(staged, prefix, workspace);
  } finally {
    // Preserve the original tree if rollback itself failed.
    if (!lstatSync(join(workspace, 'previous'), { throwIfNoEntry: false })) {
      await rm(workspace, { recursive: true, force: true });
    }
  }
}

export async function installPackageArchive(prefix: string, archive: string): Promise<void> {
  await stagePackage(prefix, async (staged, workspace) => {
    runRequired('tar', ['-xzf', archive, '-C', workspace], process.cwd(), false);
    if (!(await pathExists(join(staged, 'standalone.json')))) {
      const unpacked = join(workspace, 'unpacked');
      runRequired(join(staged, 'aqg'), ['extract', unpacked], process.cwd(), false);
      await rm(staged, { recursive: true });
      await rename(unpacked, staged);
    }
  });
}

export async function installBundledPackage(directory: string, source: string): Promise<void> {
  const prefix = resolve(directory);
  await stagePackage(prefix, async (staged, workspace) => {
    const child = relative(await realpath(source), await realpath(workspace));
    if (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`)) {
      throw new Error('install prefix must be outside the extracted AQG distribution');
    }
    await cp(source, staged, { recursive: true, dereference: true });
    if (standalonePackageRoot() !== undefined) {
      await installAnalyzers();
      await copyFile(process.execPath, join(staged, 'aqg'));
    }
  });
}
