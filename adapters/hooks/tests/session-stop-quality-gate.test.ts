import { describe, expect, it } from 'bun:test';

import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { QUALITY_GATE_FOLLOW_UP_BUDGET } from '#system/config/tuning/tuning.js';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.js';
import { projectConfig, writeYamlConfig } from '#system/tests/support/config-fixtures.js';
import {
  failedGate,
  passedGate,
  useConfiguredWorkspace,
} from '#system/tests/support/stop-hook-test-fixtures.js';
import {
  expectBudgetExhaustedText,
  expectFollowUpViolationText,
} from '#system/tests/support/stop-hook-assertions.js';
import { handleSessionStopQualityGate } from '../handle-session-stop-quality-gate.js';
import type { AdapterGateOptions } from '../adapter-gate.js';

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
});
