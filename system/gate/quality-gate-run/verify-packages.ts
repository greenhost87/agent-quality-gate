import { isAbsolute, join } from 'node:path';
import type { GlobalProject } from '#system/config/global-config/global-config.js';
import { scopeError } from '#system/config/linked-checkout/linked-checkout.js';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';
import {
  mergeCheckResults,
  opaqueCheckResult,
  type DiagnosticLocation,
} from '../run/check-result.js';
import type { VerifyResult } from '../run/execute-verify.js';

type Selection = { checkout: string; packages: { root: string; project: GlobalProject }[] };

async function packageWarnings(root: string, project: GlobalProject) {
  const warnings = [...project.warnings];
  const result = await runCapturedProcess({
    command: 'git',
    args: ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '-q', '--', '.aqg/'],
    cwd: root,
    timeoutMs: 3000,
  });
  if (result.exitCode === 1 && result.error === undefined)
    warnings.push('Add .aqg/ to .gitignore in ' + root);
  return warnings;
}

function relativeResult(result: VerifyResult, scope: string) {
  function locate<T extends DiagnosticLocation>(location: T): T {
    return isAbsolute(location.path) ? location : { ...location, path: join(scope, location.path) };
  }
  return {
    ...result,
    diagnostics: result.diagnostics.map((item) => ({
      ...item,
      location: item.location && locate(item.location),
      groupLocation: item.groupLocation && locate(item.groupLocation),
      related: item.related?.map(locate),
    })),
    opaqueText: result.opaqueText && scope + ': ' + result.opaqueText,
  };
}

export async function verifyPackages(
  selection: Selection,
  verify: (project: GlobalProject, root: string) => Promise<VerifyResult>,
  collectAll = false,
) {
  const results: VerifyResult[] = [];
  const warnings: string[] = [];
  for (const target of selection.packages) {
    const error = scopeError(target);
    if (error) return { projectRoot: selection.checkout, result: opaqueCheckResult(2, error) };
  }
  for (const { root, project } of selection.packages) {
    warnings.push(...(await packageWarnings(root, project)));
    const result = await verify(project, root);
    if (selection.packages.length === 1) {
      return { projectRoot: root, result: withWarnings(result, warnings) };
    }
    const scoped = project.scope ? relativeResult(result, project.scope) : result;
    if (!collectAll && result.exitCode !== 0)
      return { projectRoot: selection.checkout, result: withWarnings(scoped, warnings) };
    results.push(scoped);
  }
  return {
    projectRoot: selection.checkout,
    result: withWarnings(mergeCheckResults(...results), warnings),
  };
}
function withWarnings(result: VerifyResult, warnings: string[]): VerifyResult {
  if (!warnings.length) return result;
  return { ...result, statusStderr: [...warnings, result.statusStderr ?? ''].join('\n') };
}
