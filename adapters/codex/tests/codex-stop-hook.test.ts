import { expect, it } from 'bun:test';
import { handleCodexStop } from '#adapters/hooks/session-stop-hook.js';
import { QUALITY_GATE_FOLLOW_UP_BUDGET } from '#system/config/tuning/tuning.js';
import { requiredOutputText } from '#system/tests/support/stop-hook-assertions.js';
import { describeQuestionToolStopScenarios } from '#system/tests/support/stop-hook-question-scenarios.js';
import {
  failedGate,
  stopInput,
  transcriptPath,
  useConfiguredWorkspace,
} from '#system/tests/support/stop-hook-test-fixtures.js';

useConfiguredWorkspace();

describeQuestionToolStopScenarios({
  label: 'codex stop hook',
  questionToolName: 'ask_user_question',
  handleStop: handleCodexStop,
  expectFollowUp: (output) => {
    expect(output.decision).toBe('block');
    expect(requiredOutputText(output.reason, 'expected Stop continuation reason')).toContain(
      'no-debugger',
    );
  },
});

it('skips follow-up when the last assistant transcript turn used request_user_input', async () => {
  const input = stopInput('request-input', transcriptPath('request_user_input'));
  expect(await handleCodexStop(input, { runGate: failedGate })).toEqual({});
});

it('keeps the subagent retry budget separate from its parent', async () => {
  const parent = stopInput('parent');
  const child = { ...parent, hook_event_name: 'SubagentStop', agent_id: 'child' };
  const options = { runGate: failedGate };
  for (let i = 0; i < QUALITY_GATE_FOLLOW_UP_BUDGET; i++)
    expect((await handleCodexStop(child, options)).decision).toBe('block');
  expect(await handleCodexStop(child, options)).toEqual({});
  expect((await handleCodexStop(parent, options)).decision).toBe('block');
});
