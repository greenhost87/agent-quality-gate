import { createHash } from 'node:crypto';
import {
  findProjectForCwd,
  readGlobalQualityGateConfig,
} from '#system/config/global-config/global-config.js';
import {
  decideFollowUp,
  followUpForSettledResult,
} from '#system/gate/quality-gate-run/quality-gate-run.js';
import { executeAdapterGate, type AdapterGateOptions } from './adapter-gate.js';

import {
  readStopSessionAttempts,
  resetStopSessionAttempts,
  writeStopSessionAttempts,
} from './stop-session-attempts.js';
import type { StopSessionHarness } from './stop-session-attempts.js';

export async function handleSessionStopQualityGate<TOutput extends object>(
  input: SessionStopQualityGateInput,
  options: AdapterGateOptions,
  context: SessionStopQualityGateContext<TOutput>,
): Promise<TOutput | Record<string, never>> {
  const config = await readGlobalQualityGateConfig(options.configPath);
  if (findProjectForCwd(input.cwd, config.projects) === undefined) {
    return {};
  }
  if (context.shouldSkip()) {
    resetStopSessionAttempts(context.harness, input.session_id);
    return {};
  }
  const followUp = await followUpForSettledResult(
    await executeAdapterGate(
      input.cwd,
      {
        ...options,
        sessionHash: createHash('sha256')
          .update(context.harness + ' ' + input.session_id)
          .digest('hex'),
      },
      config,
    ),
  );
  if (followUp === undefined) {
    resetStopSessionAttempts(context.harness, input.session_id);
    return {};
  }
  const attempt = await readStopSessionAttempts(context.harness, input.session_id);
  const decision = decideFollowUp(followUp, attempt);
  if (decision.action === 'none') {
    return {};
  }
  await writeStopSessionAttempts(context.harness, input.session_id, attempt + 1);
  return context.formatContinuation(decision.message);
}

export type SessionStopQualityGateInput = {
  cwd: string;
  session_id: string;
};

export type SessionStopQualityGateContext<TOutput extends object> = {
  harness: StopSessionHarness;
  shouldSkip: () => boolean;
  formatContinuation: (message: string) => TOutput;
};

export type SessionStopQualityGateHandler<
  TInput extends SessionStopQualityGateInput,
  TOutput extends object,
> = (input: TInput, options?: AdapterGateOptions) => Promise<TOutput | Record<string, never>>;
