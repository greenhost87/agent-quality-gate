import { expect, it } from 'bun:test';
import { handleClaudeStop } from '#adapters/hooks/session-stop-hook.js';
import { requiredOutputText } from '#system/tests/support/stop-hook-assertions.js';
import { describeQuestionToolStopScenarios } from '#system/tests/support/stop-hook-question-scenarios.js';
import {
  failedGate,
  stopInput,
  useConfiguredWorkspace,
} from '#system/tests/support/stop-hook-test-fixtures.js';

useConfiguredWorkspace();

describeQuestionToolStopScenarios({
  label: 'claude stop hook',
  questionToolName: 'AskUserQuestion',
  handleStop: handleClaudeStop,
  expectFollowUp: (output) => {
    expect(output.hookSpecificOutput?.hookEventName).toBe('Stop');
    expect(
      requiredOutputText(
        output.hookSpecificOutput?.additionalContext,
        'expected Stop additionalContext',
      ),
    ).toContain('no-debugger');
  },
});

it('returns empty output while Claude has background tasks', async () => {
  const input = {
    ...stopInput('background'),
    background_tasks: [{ id: 'task-001', type: 'shell' }],
  };
  expect(await handleClaudeStop(input, { runGate: failedGate })).toEqual({});
});
