import type { GlobalQualityGateConfig } from '#system/config/global-config/global-config.js';
import {
  executeQualityGateForCwd,
  type RegisterQualityGateOptions,
} from '#system/gate/quality-gate-run/quality-gate-run.js';

export interface AdapterGateOptions extends RegisterQualityGateOptions {
  runGate?: typeof executeQualityGateForCwd;
}

export async function executeAdapterGate(
  cwd: string,
  { runGate = executeQualityGateForCwd, ...options }: AdapterGateOptions,
  config?: GlobalQualityGateConfig,
) {
  return runGate(cwd, options, config);
}
