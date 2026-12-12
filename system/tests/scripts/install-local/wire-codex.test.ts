import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TOML } from 'bun';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.ts';
import {
  applyConfigEdits,
  prepareCodexConfig,
  prepareJsonConfig,
  wireClaudeSettingsDocument,
  codexMcpServerConfig,
  codexStopHookEntry,
  wireCodexHooksDocument,
} from '#system/scripts/install-local/wire-harnesses.ts';
import { describe, expect, it } from 'bun:test';

async function configure(config: string, hooks: string, settings?: string) {
  const edits = [
    await prepareCodexConfig(config, '/opt/aqg'),
    await prepareJsonConfig(hooks, (doc) => wireCodexHooksDocument(doc, '/opt/aqg', true)),
  ];
  if (settings)
    edits.push(
      await prepareJsonConfig(settings, (doc) => wireClaudeSettingsDocument(doc, '/opt/aqg', true)),
    );
  await applyConfigEdits(edits);
}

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
          hooks: {
            PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo pre' }] }],
            Stop: [
              { hooks: [{ type: 'command', command: './hooks/wezterm-notify.sh' }] },
              {
                hooks: [
                  {
                    type: 'command',
                    command: 'bun /existing/agent-quality-gate/codex/stop-hook.ts',
                    timeout: 60,
                  },
                ],
              },
            ],
          },
        },
        '/stable/stop-hook.js',
      ),
    ).toEqual({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo pre' }] }],
        Stop: [
          { hooks: [{ type: 'command', command: './hooks/wezterm-notify.sh' }] },
          {
            hooks: [codexStopHookEntry('/stable/stop-hook.js')],
          },
        ],
      },
    });
  });
});

const { makeTempDirectory } = useTrackedTempDirectories();
it('updates only managed TOML values and wires both subagent hooks once', async () => {
  const root = await makeTempDirectory('wire-node-');
  const config = join(root, 'config.toml');
  const hooks = join(root, 'hooks.json');
  const settings = join(root, 'settings.json');
  const before =
    '# model\nmodel = "x"\n[mcp_servers."agent-quality-gate"] # owner\ncommand = "old" # runner\nenabled = true\n[other]\nname = "keep"\n';
  await writeFile(config, before);
  for (let i = 0; i < 2; i++) {
    await configure(config, hooks, settings);
  }
  const text = await readFile(config, 'utf8');
  expect(text).toStartWith(before.split('command')[0] ?? '');
  expect(text).toEndWith('command = "/opt/aqg" # runner\nenabled = true\n[other]\nname = "keep"\n');
  expect(TOML.parse(text)).toMatchObject({
    mcp_servers: { 'agent-quality-gate': codexMcpServerConfig('/opt/aqg') },
  });
  for (const path of [hooks, settings]) {
    const { hooks: events } = JSON.parse(await readFile(path, 'utf8'));
    expect(events.SubagentStop).toEqual(events.Stop);
    expect(events.SubagentStop).toHaveLength(1);
  }
  await writeFile(config, '[bad');
  await expect(configure(config, hooks)).rejects.toThrow();
  expect(await readFile(config, 'utf8')).toBe('[bad');
});

it('preserves array comments and inline server tables on reinstall', async () => {
  const root = await makeTempDirectory('wire-toml-');
  const path = join(root, 'config.toml');
  const hooks = join(root, 'hooks.json');
  const args = 'args = [\n  "mcp", # preserve this\n]';
  for (const text of [
    '[mcp_servers.agent-quality-gate]\n' + args,
    'mcp_servers.agent-quality-gate.command = "old" # runner\nmcp_servers.agent-quality-gate.' +
      args,
    '[mcp_servers]\nagent-quality-gate.' + args,
    '[mcp_servers]\nagent-quality-gate = {command="old", enabled=true, ' + args + '} # owner',
    'mcp_servers = { "agent-quality-gate" = { ' + args + ' } }',
    'mcp_servers.agent-quality-gate = { ' + args + ' }',
  ]) {
    await writeFile(path, text);
    await configure(path, hooks);
    const next = await readFile(path, 'utf8');
    expect(next).toContain(args);
    expect(TOML.parse(next)).toMatchObject({
      mcp_servers: { 'agent-quality-gate': codexMcpServerConfig('/opt/aqg') },
    });
    await configure(path, hooks);
    expect(await readFile(path, 'utf8')).toBe(next);
  }
});
