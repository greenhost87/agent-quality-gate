import { describe, expect, it } from 'bun:test';

import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { QUALITY_GATE_FOLLOW_UP_BUDGET } from '#system/config/tuning/tuning.js';
import type { QualityGateRun } from '#system/gate/quality-gate-run/quality-gate-run.js';
import { failedCheckResult } from '#system/gate/run/check-result.js';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.js';
import { projectConfig, writeYamlConfig } from '#system/tests/support/config-fixtures.js';
import {
  failedGate,
  passedGate,
  stopInput,
  useConfiguredWorkspace,
} from '#system/tests/support/stop-hook-test-fixtures.js';
import {
  expectBudgetExhaustedText,
  expectFollowUpViolationText,
} from '#system/tests/support/stop-hook-assertions.js';
import { handleSessionStopQualityGate } from '../handle-session-stop-quality-gate.js';
import type { AdapterGateOptions } from '../adapter-gate.js';
import { handleClaudeStop, handleCodexStop } from '../session-stop-hook.js';

useConfiguredWorkspace();
const { createTypeScriptProject } = useExecuteVerifyProjects();

async function runEngine(
  sessionId: string,
  options: AdapterGateOptions = { runGate: failedGate },
  shouldSkip = false,
  cwd = agentQualityGateHome(),
) {
  return handleSessionStopQualityGate({ cwd, session_id: sessionId }, options, {
    harness: 'claude',
    shouldSkip: () => shouldSkip,
    formatContinuation: (message) => ({ message }),
  });
}

async function unavailableGate(): Promise<QualityGateRun> {
  return Promise.resolve({ kind: 'unavailable' });
}

describe('session stop quality gate engine', () => {
  it('returns the follow-up message when verify fails', async () => {
    const cwd = await createTypeScriptProject('debugger-with-export/src/index.ts');
    const configPath = await writeYamlConfig(cwd, projectConfig(cwd));
    const output = await runEngine('fail', { configPath }, false, cwd);
    expectFollowUpViolationText(output.message);
  });

  it('escalates on the final persisted attempt and stops after the budget', async () => {
    for (let attempt = 0; attempt < QUALITY_GATE_FOLLOW_UP_BUDGET - 1; attempt += 1) {
      const { message } = await runEngine('budget');
      expect(message).toContain('no-debugger');
      expect(message).not.toContain('Retry budget exhausted');
    }

    expectBudgetExhaustedText((await runEngine('budget')).message);
    expect(await runEngine('budget')).toEqual({});
  });

  it('skips an unconfigured workspace', async () => {
    expect(
      await runEngine('unconfigured', { runGate: failedGate }, false, import.meta.dir),
    ).toEqual({});
  });

  it.each(['pass', 'skip'])('resets the persisted budget after a %s', async (outcome) => {
    for (let index = 0; index < QUALITY_GATE_FOLLOW_UP_BUDGET; index++) await runEngine(outcome);
    const result =
      outcome === 'pass'
        ? await runEngine(outcome, { runGate: passedGate })
        : await runEngine(outcome, { runGate: failedGate }, true);
    expect(result).toEqual({});
    expect((await runEngine(outcome)).message).toContain('no-debugger');
  });

  it.each(['internal failure', 'unavailable'] as const)(
    'reports %s once without spending the violation budget',
    async (sessionId) => {
      const options = { runGate: sessionId === 'unavailable' ? unavailableGate : internalFailure };
      const results = await Promise.all([
        runEngine(sessionId, options),
        runEngine(sessionId, options),
      ]);
      const message = results.find((result) => Object.hasOwn(result, 'message'))?.message;
      expect(message).toContain('verify: unavailable');
      expect(message).toContain('Report to the user');
      expect(message).not.toContain('private analyzer');
      expect(results).toContainEqual({});

      for (let index = 0; index < QUALITY_GATE_FOLLOW_UP_BUDGET - 1; index++) {
        expect((await runEngine(sessionId)).message).toContain('no-debugger');
      }
      expectBudgetExhaustedText((await runEngine(sessionId)).message);
      expect(await runEngine(sessionId, options)).toEqual({});
      expect(await runEngine(sessionId, { runGate: passedGate })).toEqual({});
      expect((await runEngine(sessionId, options)).message).toContain('Report to the user');
    },
  );

  it.each([
    ['Claude Code', handleClaudeStop],
    ['Codex', handleCodexStop],
  ] as const)('blocks %s once to report unavailable verification', async (name, handleStop) => {
    const input = stopInput(name);
    const options = { runGate: unavailableGate };
    const output = await handleStop(input, options);
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('Report to the user');
    expect(await handleStop({ ...input, stop_hook_active: true }, options)).toEqual({});
  });
});

async function internalFailure(projectRoot: string): Promise<QualityGateRun> {
  return Promise.resolve({
    kind: 'ran',
    projectRoot,
    result: failedCheckResult(3, 'private analyzer error', { stderr: 'private analyzer stderr' }),
  });
}
