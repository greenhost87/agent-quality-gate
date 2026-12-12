import { realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';

import { invalidIncludePaths } from '#system/config/project-policy/project-policy.js';
import { withDuplicationHint } from './fallow/hygiene-list-diagnostics.js';
import { checkIsToolFailure, failedCheckResult, type CheckResult } from './check-result.js';

export type SourceScope = {
  targets: string[];
  contains: (path: string) => boolean;
};

function isOutside(path: string): boolean {
  return isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`);
}

async function resolveSourceScope(
  projectRoot: string,
  paths: readonly string[],
): Promise<SourceScope> {
  const error = invalidIncludePaths(paths);
  if (error !== undefined) throw new Error(error);
  const root = await realpath(projectRoot);
  const targets = await Promise.all(
    paths.map(async (path) => {
      const absolute = resolve(projectRoot, path);
      const canonical = await realpath(absolute).catch(() => undefined);
      if (canonical === undefined) throw new Error(`includePaths target "${path}" does not exist`);
      const fromRoot = relative(root, canonical);
      if (isOutside(fromRoot))
        throw new Error(`includePaths target "${path}" resolves outside the project`);
      const info = await stat(canonical);
      if (!info.isFile() && !info.isDirectory()) {
        throw new Error(`includePaths target "${path}" must be a file or directory`);
      }
      return { path: fromRoot, directory: info.isDirectory() };
    }),
  );
  return {
    targets: [...new Set(targets.map(({ path }) => (path.length === 0 ? '.' : `.${sep}${path}`)))],
    contains(path) {
      const absolute = resolve(projectRoot, path);
      const relativePath = relative(projectRoot, absolute);
      const file = isOutside(relativePath) ? relative(root, absolute) : relativePath;
      return (
        !isOutside(file) &&
        targets.some(
          (target) =>
            file === target.path ||
            (target.directory &&
              (target.path.length === 0 || file.startsWith(`${target.path}${sep}`))),
        )
      );
    },
  };
}

export async function prepareVerifySourceScope(
  projectRoot: string,
  paths: readonly string[] | undefined,
  fallowAutoFix: boolean,
): Promise<{ scope?: SourceScope } | { result: CheckResult }> {
  if (paths === undefined) return {};
  if (fallowAutoFix) {
    return {
      result: failedCheckResult(2, 'verify: autoFix.fallow cannot be used with includePaths'),
    };
  }
  try {
    return { scope: await resolveSourceScope(projectRoot, paths) };
  } catch (error) {
    return {
      result: failedCheckResult(
        2,
        `verify: ${error instanceof Error ? error.message : String(error)}`,
      ),
    };
  }
}

/** Limit source-owned findings without changing the graph, project checks, or tool failures. */
export function scopeSourceFindings(
  result: CheckResult,
  scope: SourceScope | undefined,
): CheckResult {
  if (scope === undefined || checkIsToolFailure(result) || result.diagnostics.length === 0) {
    return result;
  }
  const diagnostics = result.diagnostics.filter(
    ({ location, related }) =>
      location === undefined ||
      [location, ...(related ?? [])].some(
        ({ path }) =>
          basename(path) === 'package.json' ||
          basename(path) === 'pnpm-workspace.yaml' ||
          scope.contains(path),
      ),
  );
  if (diagnostics.length === result.diagnostics.length) return result;
  return withDuplicationHint({
    ...result,
    diagnostics,
    hints: result.hints?.filter(
      (hint) => hint.kind !== 'builtin' || hint.id !== 'code-duplication',
    ),
    exitCode: diagnostics.some((diagnostic) => diagnostic.severity === 'error')
      ? result.exitCode
      : 0,
  });
}
