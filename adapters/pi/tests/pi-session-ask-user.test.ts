import { describe, expect, it } from 'bun:test';

import {
  branchEndsWithAskUser,
  PI_ASK_USER_TOOL_NAME,
  type SessionBranchEntry,
} from '../session-ask-user.js';
import { useConfiguredWorkspace } from '#system/tests/support/stop-hook-test-fixtures.js';
import { emitPiAgentEnd, setupPiWorkspace } from './pi-extension-host.js';

useConfiguredWorkspace();

function assistantBranchEntry(content: readonly object[]): SessionBranchEntry {
  return { type: 'message', message: { role: 'assistant', content: [...content] } };
}

function assistantToolCallEntry(name: string, id: string): SessionBranchEntry {
  return assistantBranchEntry([{ type: 'toolCall', id, name }]);
}

function assistantTextEntry(text: string): SessionBranchEntry {
  return assistantBranchEntry([{ type: 'text', text }]);
}

function toolResultEntry(text: string): SessionBranchEntry {
  return {
    type: 'message',
    message: { role: 'toolResult', content: [{ type: 'text', text }] },
  };
}

it('resumes completion checks when the user has answered ask_user', async () => {
  const { cwd, host } = await setupPiWorkspace();
  const question = assistantToolCallEntry(PI_ASK_USER_TOOL_NAME, 'call_1');
  host.setBranch([question]);
  expect(await emitPiAgentEnd(host, cwd)).toBe('');
  host.setBranch([question, toolResultEntry('answered'), assistantTextEntry('done')]);
  expect(await emitPiAgentEnd(host, cwd)).toContain('no-debugger');
});
describe('branchEndsWithAskUser', () => {
  it('detects ask_user on the last assistant entry', () => {
    expect(
      branchEndsWithAskUser([
        assistantToolCallEntry('bash', 'c1'),
        assistantToolCallEntry(PI_ASK_USER_TOOL_NAME, 'c2'),
      ]),
    ).toBe(true);
  });

  it('ignores ask_user that is not on the last assistant entry', () => {
    expect(
      branchEndsWithAskUser([
        assistantToolCallEntry(PI_ASK_USER_TOOL_NAME, 'c1'),
        toolResultEntry('ok'),
        assistantTextEntry('continuing'),
      ]),
    ).toBe(false);
  });
});
