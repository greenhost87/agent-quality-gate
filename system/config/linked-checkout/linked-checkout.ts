import { existsSync, realpathSync, statSync, type Stats } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import type { GlobalProject } from '../global-config/global-config.js';
import { readTextFileSync } from '#system/process/files/files.js';
import { canonicalizePath, pathIsInside, selectDeepestRoot } from '#system/process/files/paths.js';
import { runCapturedProcessSync } from '#system/process/run-command/run-command.js';

type Checkout = { commonDir: string; gitDir: string; toplevel: string };

function readTrimmedFile(path: string): string | undefined {
  try {
    const contents = readTextFileSync(path).trim();
    return contents.length > 0 ? contents : undefined;
  } catch {
    return undefined;
  }
}

function gitDirFromPointerFile(gitFile: string): string | undefined {
  const contents = readTrimmedFile(gitFile);
  if (contents === undefined) {
    return undefined;
  }
  const match = /^gitdir:\s*(.+)$/m.exec(contents);
  const pointer = match?.[1]?.trim();
  if (pointer === undefined || pointer.length === 0) {
    return undefined;
  }
  return canonicalizePath(isAbsolute(pointer) ? pointer : resolve(dirname(gitFile), pointer));
}

function commonDirForGitDir(gitDir: string): string {
  const relativeCommon = readTrimmedFile(join(gitDir, 'commondir'));
  if (relativeCommon === undefined) {
    return canonicalizePath(gitDir);
  }
  return canonicalizePath(resolve(gitDir, relativeCommon));
}

function checkoutAtGitPath(toplevel: string, gitPath: string): Checkout | undefined {
  let gitStat: Stats;
  try {
    gitStat = statSync(gitPath);
  } catch {
    return undefined;
  }
  if (gitStat.isDirectory()) {
    const gitDir = canonicalizePath(gitPath);
    return { commonDir: gitDir, gitDir, toplevel };
  }
  if (!gitStat.isFile()) {
    return undefined;
  }
  const gitDir = gitDirFromPointerFile(gitPath);
  if (gitDir === undefined || !existsSync(gitDir)) {
    return undefined;
  }
  return { commonDir: commonDirForGitDir(gitDir), gitDir, toplevel };
}

function discoverGitCheckout(start: string): Checkout | undefined {
  let current = canonicalizePath(start);
  let previous = '';
  while (current !== previous) {
    const checkout = checkoutAtGitPath(current, join(current, '.git'));
    if (checkout !== undefined) {
      return checkout;
    }
    previous = current;
    current = dirname(current);
  }
  return undefined;
}

export function projectRegistrationLocation(cwd: string): { root: string; scope?: string } {
  const current = canonicalizePath(cwd);
  const checkout = discoverGitCheckout(current);
  if (!checkout) return { root: current };
  let root = checkout.toplevel;
  if (checkout.gitDir !== checkout.commonDir) {
    const { exitCode, stdout } = runCapturedProcessSync({
      command: 'git',
      args: ['worktree', 'list', '--porcelain', '-z'],
      cwd: current,
    });
    const [main, ...fields] = stdout.split('\0', 4);
    if (exitCode !== 0 || !main?.startsWith('worktree ') || fields.includes('bare'))
      throw new Error('Cannot identify the main Git checkout for registration.');
    root = canonicalizePath(main.slice('worktree '.length));
    if (discoverGitCheckout(root)?.commonDir !== checkout.commonDir)
      throw new Error('Cannot identify the main Git checkout for registration.');
  }
  const scope = relative(checkout.toplevel, current);
  return scope ? { root, scope } : { root };
}

export function resolveLinkedCheckoutRoot(cwd: string, configuredRoot: string): string {
  const canonicalRoot = canonicalizePath(configuredRoot);
  const cwdCheckout = discoverGitCheckout(cwd);
  if (cwdCheckout === undefined || cwdCheckout.toplevel === canonicalRoot) {
    return canonicalRoot;
  }
  const rootCheckout = discoverGitCheckout(canonicalRoot);
  if (rootCheckout === undefined || cwdCheckout.commonDir !== rootCheckout.commonDir) {
    return canonicalRoot;
  }
  return join(cwdCheckout.toplevel, relative(rootCheckout.toplevel, canonicalRoot));
}

export function isConfiguredWorkspaceRoot(
  candidate: string,
  projects: readonly GlobalProject[],
): boolean {
  const canonicalCandidate = canonicalizePath(candidate);
  return projects.some((project) => {
    const root = resolveLinkedCheckoutRoot(canonicalCandidate, project.root);
    return (
      root === canonicalCandidate ||
      (project.scope !== undefined && join(root, project.scope) === canonicalCandidate)
    );
  });
}

export function findLinkedCheckoutProject(
  cwd: string,
  projects: readonly GlobalProject[],
): GlobalProject | undefined {
  const cwdCheckout = discoverGitCheckout(cwd);
  if (cwdCheckout === undefined) {
    return undefined;
  }
  return selectDeepestRoot(projects, (project) => {
    const rootCheckout = discoverGitCheckout(project.root);
    if (rootCheckout === undefined || cwdCheckout.commonDir !== rootCheckout.commonDir) {
      return false;
    }
    if (!pathIsInside(rootCheckout.toplevel, project.root)) {
      return false;
    }
    const mappedRoot = join(cwdCheckout.toplevel, relative(rootCheckout.toplevel, project.root));
    return pathIsInside(mappedRoot, cwd);
  });
}

/** At a repository root run all its scopes. Inside a package use the deepest matching scope. */
export function selectedPackages(
  cwd: string,
  project: GlobalProject,
  projects: readonly GlobalProject[],
) {
  const checkout = resolveLinkedCheckoutRoot(cwd, project.root);
  const siblings = projects.filter((item) => item.root === project.root);
  const packages = siblings.map((item) => ({
    project: item,
    root: join(checkout, item.scope ?? ''),
  }));
  const current = canonicalizePath(cwd);
  const nested = selectDeepestRoot(
    packages,
    (item) => item.root !== checkout && pathIsInside(item.root, current),
  );
  return { checkout, packages: nested === undefined ? packages : [nested] };
}

export function scopeError({
  project,
  root,
}: {
  project: GlobalProject;
  root: string;
}): string | undefined {
  if (project.scope === undefined) return undefined;
  try {
    if (realpathSync(root) === root && statSync(root).isDirectory()) return undefined;
  } catch {
    // A missing or inaccessible scope cannot be verified.
  }
  return 'Invalid scope. Expected an existing directory without symlinks: ' + root;
}
