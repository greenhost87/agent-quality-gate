import { dirname, join } from 'node:path';
import { describe, expect, it } from 'bun:test';

import {
  handleCursorStop,
  parseCursorStopInput,
  selectWorkspaceCwd,
  type CursorStopHookInput,
} from '../stop-hook.js';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { expectBudgetExhaustedText } from '#system/tests/support/stop-hook-assertions.js';
import {
  failedGate,
  passedGate,
  transcriptPath,
  useConfiguredWorkspace,
} from '#system/tests/support/stop-hook-test-fixtures.js';

useConfiguredWorkspace();

it('normalizes absent and null transcript paths at the input boundary', () => {
  const base: CursorStopHookInput = { status: 'completed', workspace_roots: [] };
  expect(parseCursorStopInput(base)?.transcript_path).toBeUndefined();
  expect(parseCursorStopInput({ ...base, transcript_path: null })).toEqual({
    ...base,
    transcript_path: undefined,
  });
  expect(
    parseCursorStopInput({ ...base, transcript_path: '/tmp/transcript' })?.transcript_path,
  ).toBe('/tmp/transcript');
  expect(parseCursorStopInput({ ...base, transcript_path: 12 })).toBeUndefined();
});

function completed(): CursorStopHookInput {
  return { status: 'completed', workspace_roots: [agentQualityGateHome()] };
}

describe('cursor stop hook', () => {
  const options = { runGate: failedGate };

  it('escalates on the final loop_count and stops after the budget', async () => {
    const escalated = await handleCursorStop({ ...completed(), loop_count: 2 }, options);
    expect(escalated.followup_message).toContain('no-debugger');
    expectBudgetExhaustedText(escalated.followup_message);
    expect(await handleCursorStop({ ...completed(), loop_count: 3 }, options)).toEqual({});
  });

  it('returns empty output when verify passes', async () => {
    expect(await handleCursorStop(completed(), { runGate: passedGate })).toEqual({});
  });

  it('returns empty output for unconfigured workspace roots', async () => {
    expect(
      await handleCursorStop({ ...completed(), workspace_roots: [import.meta.dir] }, options),
    ).toEqual({});
  });

  it('returns empty output when status is aborted or error', async () => {
    for (const status of ['aborted', 'error'] as const) {
      expect(await handleCursorStop({ ...completed(), status }, options)).toEqual({});
    }
  });

  it('skips follow-up when the last assistant transcript turn used AskQuestion', async () => {
    const input = { ...completed(), transcript_path: transcriptPath('AskQuestion') };
    expect(await handleCursorStop(input, options)).toEqual({});
  });

  it('still follows up when AskQuestion is not in the last assistant turn', async () => {
    const input = { ...completed(), transcript_path: transcriptPath('answered') };
    expect((await handleCursorStop(input, options)).followup_message).toContain('no-debugger');
  });

  it('skips workspaces that do not exactly match a configured project root', async () => {
    const root = agentQualityGateHome();
    for (const roots of [[import.meta.dir, root], [dirname(root)], [join(root, 'src')]]) {
      expect(await selectWorkspaceCwd(roots)).toBeUndefined();
    }
  });
});
