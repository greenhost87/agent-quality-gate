import {
  args,
  cases,
} from '../.quality-fixtures/wire-codex/inline-servers.json' with { type: 'json' };
import * as v from 'valibot';
import { rejects } from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TOML } from 'bun';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.integration.ts';
import {
  applyConfigEdits,
  prepareCodexConfig,
  prepareJsonConfig,
  wireClaudeSettingsDocument,
  codexMcpServerConfig,
  wireCodexHooksDocument,
} from '#system/scripts/install-local/wire-harnesses.ts';
import { expect, it } from 'bun:test';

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

const { makeTempDirectory } = useTrackedTempDirectories();
it('updates only managed TOML values and wires both subagent hooks once', async () => {
  const root = await makeTempDirectory('wire-node-');
  const config = join(root, 'config.toml');
  const hooks = join(root, 'hooks.json');
  const settings = join(root, 'settings.json');
  const before = await readFile(
    join(import.meta.dir, '../.quality-fixtures/wire-codex/existing.toml'),
    'utf8',
  );
  await writeFile(config, before);
  for (let i = 0; i < 2; i++) {
    await configure(config, hooks, settings);
  }
  const text = await readFile(config, 'utf8');
  expect(text).toStartWith(before.split('command')[0] ?? '');
  expect(text).toEndWith(before.slice(before.indexOf('command')).replace('"old"', '"/opt/aqg"'));
  expect(TOML.parse(text)).toMatchObject({
    mcp_servers: { 'agent-quality-gate': codexMcpServerConfig('/opt/aqg') },
  });
  for (const path of [hooks, settings]) {
    const { hooks: events } = v.parse(
      v.object({
        hooks: v.object({ Stop: v.array(v.unknown()), SubagentStop: v.array(v.unknown()) }),
      }),
      JSON.parse(await readFile(path, 'utf8')),
    );
    expect(events.SubagentStop).toEqual(events.Stop);
    expect(events.SubagentStop).toHaveLength(1);
  }
  await writeFile(config, '[bad');
  await rejects(configure(config, hooks));
  expect(await readFile(config, 'utf8')).toBe('[bad');
});

it('preserves array comments and inline server tables on reinstall', async () => {
  const root = await makeTempDirectory('wire-toml-');
  const path = join(root, 'config.toml');
  const hooks = join(root, 'hooks.json');
  for (const text of cases) {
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
