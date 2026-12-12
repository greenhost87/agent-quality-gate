import { fallowConfigPathForProject } from '#system/config/project-artifacts.js';
import {
  TYPE_AWARE_OXLINT_TIMEOUT_HINT,
  TYPE_AWARE_OXLINT_TIMEOUT_MS,
} from '#system/config/tuning/tuning.js';
import { failedCheckResult, type CheckResult } from './check-result.js';
import { fallowToolRun } from './fallow/tool-run.js';
import {
  checkResultFromOxlintToolRun,
  oxlintToolRun,
  writeFallowConfig,
  type FallowConfigInputs,
} from './verify-tool-run.js';
import type { EphemeralProjectConfigPaths } from './ephemeral-project-configs.js';
import type { ToolRunner, VerifyRequest } from './execute-verify.js';

export async function runRequestedAutoFixes(
  request: VerifyRequest,
  run: ToolRunner,
  projectRoot: string,
  ephemeral: EphemeralProjectConfigPaths,
  typeAware: boolean,
  combinedCacheDir: string,
  fallowInputs: FallowConfigInputs,
  oxlintTargets?: readonly string[],
): Promise<CheckResult | undefined> {
  if (ephemeral.oxlintConfigPath !== undefined) {
    const fix = oxlintToolRun(
      ephemeral.oxlintConfigPath,
      fallowInputs.ignorePatterns,
      true,
      oxlintTargets,
    );
    const fixed = checkResultFromOxlintToolRun(
      await run({
        name: 'oxlint',
        args: fix.args,
        environment: fix.environment,
        cwd: projectRoot,
        timeoutMs: typeAware ? TYPE_AWARE_OXLINT_TIMEOUT_MS : undefined,
        timeoutMessage: typeAware ? TYPE_AWARE_OXLINT_TIMEOUT_HINT : undefined,
        failurePrefix: 'verify: failed to start ',
      }),
      new Set(request.ignoreOxlintRuleIds ?? []),
    );
    // Ordinary unfixed findings are handled by the later read-only lint pass.
    if ((fixed.failures?.length ?? 0) > 0) return fixed;
  }
  if (request.autoFix?.fallow === true) {
    // Fallow fix may edit its config; use a disposable copy, never the persistent verify config.
    const fixConfigPath = fallowConfigPathForProject(projectRoot);
    ephemeral.fallowConfigPaths.push(fixConfigPath);
    await writeFallowConfig(fixConfigPath, fallowInputs, true);
    const fixed = await run(
      fallowToolRun(
        projectRoot,
        fixConfigPath,
        ['fix', '--yes', '--no-create-config'],
        'json',
        combinedCacheDir,
      ),
    );
    if (fixed.exitCode !== 0) {
      return failedCheckResult(
        fixed.exitCode,
        `verify: fallow fix failed: ${fixed.stderr.trim() || fixed.stdout.trim() || `exit code ${String(fixed.exitCode)}`}`,
        { stdout: fixed.stdout, stderr: fixed.stderr },
      );
    }
  }
  return undefined;
}
