import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { canonicalizePath } from '#system/process/files/paths.js';
import { standalonePackageRoot } from '#system/distribution/standalone-runtime.js';
import type { VerifyResult } from '../run/execute-verify.js';
import { failedCheckResult } from '../run/check-result.js';

export async function logInternalFailure(error: Error | string): Promise<void> {
  try {
    const home = agentQualityGateHome();
    await mkdir(home, { recursive: true, mode: 0o700 });
    const details = error instanceof Error ? (error.stack ?? error.message) : error;
    await writeFile(
      join(home, 'aqg-internal-failure.log'),
      '[' + new Date().toISOString() + '] ' + details + '\n',
      { mode: 0o600 },
    );
  } catch {
    // A failure to write the private log must not expose the original exception.
  }
}

export function containsPrivatePath(text: string, configPath?: string) {
  const runtime = standalonePackageRoot();
  const home = resolve(agentQualityGateHome());
  const config = configPath ?? join(home, 'config.yaml');
  const paths = [
    home,
    canonicalizePath(home),
    config,
    canonicalizePath(config),
    runtime,
    runtime && process.execPath,
    import.meta.dir.replace(/\/system\/gate\/quality-gate-run$/u, ''),
  ];
  return paths.some((path) => path && (text.includes(path) || text.includes(encodeURI(path))));
}

// Raw process output can include command lines, plugin paths and code frames.
// Filter before any client renders the result or writes hints and overflow to the project.
export async function publicVerifyResult(
  result: VerifyResult,
  configPath?: string,
): Promise<VerifyResult> {
  if (
    result.exitCode === 0 &&
    !result.opaqueText &&
    !result.failures?.length &&
    !result.diagnostics.length &&
    !result.statusStderr &&
    !result.hints?.length
  )
    return result;
  const captured = result.failures?.some((f) => f.stdout !== undefined || f.stderr !== undefined);
  if (captured) {
    // Keep the cause visible even when the analyzer produced a large partial report.
    const failures = result.failures?.map((failure) => {
      const { stdout } = failure;
      if (!stdout || stdout.length <= 4096) return failure;
      return { ...failure, stdout: stdout.slice(0, 2048) + '\n…\n' + stdout.slice(-2048) };
    });
    await logInternalFailure(JSON.stringify({ exitCode: result.exitCode, failures }));
  } else {
    const details = JSON.stringify(result);
    if (!containsPrivatePath(details, configPath)) return result;
    await logInternalFailure(details);
  }
  const failure = failedCheckResult(
    3,
    'Verification unavailable. Ask the owner to check the AQG internal failure log.',
  );
  // Audits can return source findings alongside a tool failure.
  if (
    !result.diagnostics.length ||
    containsPrivatePath(JSON.stringify(result.diagnostics), configPath)
  )
    return failure;
  return { ...failure, diagnostics: result.diagnostics };
}
