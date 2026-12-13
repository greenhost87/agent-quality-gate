import { existingHooks, hooksWithStop } from './existing-hooks.ts';
import { expect, describe, it, test } from 'bun:test';
import {
  wireCodexHooksDocument,
  codexStopHookEntry,
  wireMcpDocument,
  wireHooksDocument,
  wireClaudeSettingsDocument,
} from '#system/scripts/install-local/wire-harnesses.js';
describe('wireCodexHooksDocument', () => {
  it('appends a Stop hook when none exist', () => {
    expect(wireCodexHooksDocument({}, '/opt/stop-hook.js')).toEqual({
      hooks: {
        Stop: [
          {
            hooks: [codexStopHookEntry('/opt/stop-hook.js')],
          },
        ],
      },
    });
  });

  it('updates existing agent-quality-gate Stop hooks and keeps siblings', () => {
    expect(
      wireCodexHooksDocument(
        {
          hooks: existingHooks('codex'),
        },
        '/stable/stop-hook.js',
      ),
    ).toEqual({
      hooks: hooksWithStop(codexStopHookEntry('/stable/stop-hook.js')),
    });
  });
});

test('native MCP commands preserve paths with spaces and Stop wiring stays idempotent', () => {
  const binary = "/opt/user's tools/aqg";
  const mcp = wireMcpDocument({}, binary);
  expect(mcp).toEqual({
    mcpServers: { 'agent-quality-gate': { type: 'stdio', command: binary, args: ['mcp'] } },
  });
  for (const wire of [wireClaudeSettingsDocument, wireCodexHooksDocument, wireHooksDocument]) {
    const first = wire({}, binary);
    const second = wire(first, binary);
    expect(second).toEqual(first);
  }
  const codex = wireCodexHooksDocument({}, binary);
  expect(codex).toMatchObject({
    hooks: { Stop: [{ hooks: [{ command: "'/opt/user'\\''s tools/aqg' stop-hook codex" }] }] },
  });
});
