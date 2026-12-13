import { logInternalFailure } from '../gate/quality-gate-run/private-errors.js';
import type { VerifyResult } from '../gate/run/execute-verify.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  ConfigValidationError,
  defaultGlobalConfigPath,
  parseCliConfig,
} from '../config/global-config/global-config.js';
import { executeQualityGateForCwd, toolOutput } from '../gate/quality-gate-run/quality-gate-run.js';
import { formatVerifyResultDiagnostics } from '../gate/quality-gate-run/format-diagnostics.js';
import { compareDebt } from './debt.js';

const statuses = ['passed', 'violations', 'invalid_config', 'internal_error', 'unconfigured'];
export function output(json: boolean, code: number, message: string, details: object = {}) {
  process.exitCode = code;
  process.stdout.write(
    (json
      ? JSON.stringify({ ...details, exitCode: code, status: statuses[code], message })
      : message.trimEnd()) + '\n',
  );
}
type Options = { cwd?: string; json?: boolean; newOnly?: boolean };
export async function verificationConfig(cwd: string | undefined, json: boolean, doctor = false) {
  try {
    if (cwd !== undefined && !statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
      output(json, 2, 'Expected a directory for --cwd ' + cwd);
      return undefined;
    }
    const path = defaultGlobalConfigPath();
    return parseCliConfig(existsSync(path) ? readFileSync(path, 'utf8') : 'projects: []');
  } catch (error) {
    await logInternalFailure(error instanceof Error ? error : String(error));
    output(
      json,
      2,
      doctor
        ? 'Invalid AQG configuration.\n' +
            (error instanceof ConfigValidationError ? error.message : 'Cannot read configuration.')
        : 'Invalid AQG configuration. Ask the owner to check project settings.',
    );
    return undefined;
  }
}
export async function verifyCli(
  options: Options,
  mode: 'verify' | 'audit' | 'snapshot' = 'verify',
) {
  const json = options.json === true;
  const config = await verificationConfig(options.cwd, json);
  if (!config) return;
  const collectAll = mode !== 'verify' || options.newOnly === true;
  const run = await executeQualityGateForCwd(options.cwd ?? process.cwd(), { collectAll }, config);
  if (run.kind === 'skipped') {
    output(json, 4, run.message + ' Run aqg init.');
    return;
  }
  if (run.kind === 'unavailable') {
    output(json, 3, 'Verification unavailable. Ask the owner to check AQG.');
    return;
  }
  const result = { ...run.result, projectRoot: run.projectRoot };
  if (result.failures?.length || result.exitCode > 1) {
    const code = result.exitCode === 2 ? 2 : 3;
    output(json, code, render(result), result);
    return;
  }
  if (mode === 'snapshot' || options.newOnly) {
    await processDebt(json, run.projectRoot, result, mode === 'snapshot');
    return;
  }
  const text = collectAll ? render(result) : await toolOutput(run);
  output(json, result.exitCode === 0 ? 0 : 1, text, result);
}
function render(result: VerifyResult) {
  const text = formatVerifyResultDiagnostics(result);
  return text.length ? text : (result.statusStderr ?? result.statusStdout ?? 'No findings');
}
async function processDebt(json: boolean, root: string, result: VerifyResult, save: boolean) {
  if (
    result.preflightFailed ||
    result.opaqueText ||
    result.deferredCount ||
    (result.exitCode !== 0 && !result.diagnostics.length)
  ) {
    output(json, 1, render(result), result);
    return;
  }
  if (
    save &&
    (!process.stdin.isTTY ||
      !confirm(
        'Replace the owner snapshot for ' +
          root +
          ' with ' +
          String(result.diagnostics.length) +
          ' findings?',
      ))
  ) {
    output(json, 2, 'Snapshot requires interactive confirmation.');
    return;
  }
  try {
    const debt = await compareDebt(root, result.diagnostics, save);
    const summary =
      'Known ' +
      String(debt.known) +
      ' · resolved ' +
      String(debt.resolved) +
      ' · new ' +
      String(debt.diagnostics.length);
    const code = result.exitCode && debt.diagnostics.length ? 1 : 0;
    output(
      json,
      code,
      summary +
        '\n' +
        formatVerifyResultDiagnostics({ exitCode: code, diagnostics: debt.diagnostics }),
      debt,
    );
  } catch (error) {
    await logInternalFailure(error instanceof Error ? error : String(error));
    output(json, 2, 'Check the debt snapshot.');
    return;
  }
}
