import { updateServerTable } from './update-server-table.js';
import { basename } from 'node:path';
import * as v from 'valibot';

import {
  MCP_STARTUP_TIMEOUT_SECONDS,
  MCP_TOOL_TIMEOUT_SECONDS,
  STOP_HOOK_TIMEOUT_SECONDS,
} from '#system/config/tuning/tuning.js';
import { readTextFile, writeTextFile } from '#system/process/files/files.js';

const MCP_SERVER_NAME = 'agent-quality-gate';
const ConfigDocumentSchema = v.looseObject({});
const NestedDocumentSchema = v.looseObject({});
const StopHookEntrySchema = v.looseObject({
  command: v.optional(v.string()),
  timeout: v.optional(v.number()),
});
const ExecHookCommandSchema = v.looseObject({
  command: v.optional(v.string()),
  args: v.optional(v.array(v.union([v.string(), v.number(), v.boolean(), v.null()]))),
});
const CommandStringHookSchema = v.looseObject({ command: v.optional(v.string()) });
export type ConfigDocument = v.InferOutput<typeof ConfigDocumentSchema>;

function isAqgStopHookCommand(command: string): boolean {
  return (
    command.includes('stop-hook') &&
    (command.includes('agent-quality-gate') || /(?:^|\/)aqg(?:['"\s]|$)/u.test(command))
  );
}

function entryCommand(path: string, args: readonly string[]): { command: string; args: string[] } {
  return basename(path) === 'aqg'
    ? { command: path, args: [...args] }
    : {
        command: 'bun',
        args: [
          path,
          ...args.filter((arg) => arg !== 'mcp' && arg !== 'stop-hook' && arg !== 'cursor'),
        ],
      };
}

function shellArgument(value: string): string {
  return /^[a-zA-Z0-9_./:-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

export type ConfigEdit = { path: string; original?: string; text: string };

async function originalConfig(path: string) {
  try {
    return await readTextFile(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function prepareJsonConfig(
  path: string,
  wire: (document: ConfigDocument) => ConfigDocument,
): Promise<ConfigEdit> {
  const original = await originalConfig(path);
  try {
    const document = v.parse(
      v.pipe(v.string(), v.parseJson(), ConfigDocumentSchema),
      original ?? '{}',
    );
    return { path, original, text: JSON.stringify(wire(document), null, 2) + '\n' };
  } catch (error) {
    throw new Error('Cannot update ' + path + ' - ' + String(error), { cause: error });
  }
}

export async function applyConfigEdits(edits: ConfigEdit[]) {
  for (const edit of edits) {
    if ((await originalConfig(edit.path)) !== edit.original)
      throw new Error('Config changed during installation - ' + edit.path);
  }
  for (const { path, original, text } of edits) {
    if (original !== text) await writeTextFile(path, text);
  }
}

export function mcpServerConfig(mcpServerPath: string): ConfigDocument {
  return { type: 'stdio', ...entryCommand(mcpServerPath, ['mcp']) };
}

export function shellEntryCommand(path: string, args: readonly string[]): string {
  const command = entryCommand(path, args);
  return [command.command, ...command.args].map(shellArgument).join(' ');
}

export function stopHookCommand(stopHookPath: string, harness = 'cursor'): string {
  return shellEntryCommand(stopHookPath, ['stop-hook', harness]);
}

/** Merge agent-quality-gate into a Cursor mcp.json document. */
export function wireMcpDocument(document: ConfigDocument, mcpServerPath: string): ConfigDocument {
  const root: ConfigDocument = { ...document };
  const mcpServers = v.parse(v.optional(ConfigDocumentSchema, {}), root.mcpServers);
  mcpServers[MCP_SERVER_NAME] = mcpServerConfig(mcpServerPath);
  root.mcpServers = mcpServers;
  return root;
}

/** Update or append the agent-quality-gate stop hook in a Cursor hooks.json document. */
export function wireHooksDocument(document: ConfigDocument, stopHookPath: string): ConfigDocument {
  const root: ConfigDocument = { ...document };
  if (root.version === undefined) {
    root.version = 1;
  }
  const hooks = v.parse(v.optional(ConfigDocumentSchema, {}), root.hooks);
  const stop = v.parse(v.optional(v.array(ConfigDocumentSchema), []), hooks.stop);
  const command = stopHookCommand(stopHookPath);
  const existingIndex = stop.findIndex((entry) => {
    const parsed = v.safeParse(StopHookEntrySchema, entry);
    return parsed.success && parsed.output.command !== undefined
      ? isAqgStopHookCommand(parsed.output.command)
      : false;
  });
  const nextEntry: ConfigDocument = { command, timeout: STOP_HOOK_TIMEOUT_SECONDS };
  if (existingIndex === -1) {
    stop.push(nextEntry);
  } else {
    stop[existingIndex] = { ...stop[existingIndex], ...nextEntry };
  }
  hooks.stop = stop;
  root.hooks = hooks;
  return root;
}

export function aqgStopHookHaystackIncludes(haystack: string): boolean {
  return isAqgStopHookCommand(haystack);
}

export function isExecFormAqgStopHook(hook: ConfigDocument): boolean {
  const parsed = v.safeParse(ExecHookCommandSchema, hook);
  if (!parsed.success) return false;
  const parts: string[] = [];
  if (parsed.output.command !== undefined) parts.push(parsed.output.command);
  for (const arg of parsed.output.args ?? []) {
    if (typeof arg === 'string') parts.push(arg);
  }
  return aqgStopHookHaystackIncludes(parts.join(' '));
}

export function isCommandStringAqgStopHook(hook: ConfigDocument): boolean {
  const parsed = v.safeParse(CommandStringHookSchema, hook);
  return parsed.success && parsed.output.command !== undefined
    ? aqgStopHookHaystackIncludes(parsed.output.command)
    : false;
}

function cloneNestedStopGroups(hooksDocument: ConfigDocument): ConfigDocument[] {
  const groups = v.parse(v.optional(v.array(NestedDocumentSchema), []), hooksDocument.Stop);
  return groups.map((entry) => {
    const group: ConfigDocument = { ...entry };
    const hooksResult = v.safeParse(v.array(NestedDocumentSchema), entry.hooks);
    if (hooksResult.success) group.hooks = hooksResult.output.map((hook) => ({ ...hook }));
    return group;
  });
}

function replaceNestedAqgStopHooks(
  groups: ConfigDocument[],
  nextHook: ConfigDocument,
  isAqgStopHook: (hook: ConfigDocument) => boolean,
): boolean {
  let replaced = false;
  for (const group of groups) {
    const existingHooksResult = v.safeParse(v.array(NestedDocumentSchema), group.hooks);
    if (!existingHooksResult.success) continue;
    const hooks = [...existingHooksResult.output];
    for (let index = 0; index < hooks.length; index += 1) {
      const hook = hooks[index];
      if (hook !== undefined && isAqgStopHook(hook)) {
        hooks[index] = { ...hook, ...nextHook };
        replaced = true;
      }
    }
    group.hooks = hooks;
  }
  return replaced;
}

function wireNestedStopHooksDocument(
  document: ConfigDocument,
  stopHookPath: string,
  createHook: (path: string) => ConfigDocument,
  isAqgStopHook: (hook: ConfigDocument) => boolean,
  event = 'Stop',
): ConfigDocument {
  const root: ConfigDocument = { ...document };
  const hooks = v.parse(v.optional(NestedDocumentSchema, {}), root.hooks);
  const stop = cloneNestedStopGroups({ Stop: hooks[event] });
  const nextHook = createHook(stopHookPath);
  if (!replaceNestedAqgStopHooks(stop, nextHook, isAqgStopHook)) stop.push({ hooks: [nextHook] });
  hooks[event] = stop;
  root.hooks = hooks;
  return root;
}

const VERIFY_PERMISSION = 'mcp__agent-quality-gate__verify';
const StopHookConfigSchema = v.object({
  type: v.literal('command'),
  command: v.string(),
  args: v.array(v.string()),
  timeout: v.number(),
});
export type StopHookConfig = v.InferOutput<typeof StopHookConfigSchema>;

export function stopHookConfig(stopHookPath: string): StopHookConfig {
  return {
    type: 'command',
    ...entryCommand(stopHookPath, ['stop-hook', 'claude']),
    timeout: STOP_HOOK_TIMEOUT_SECONDS,
  };
}

function withVerifyPermission(document: ConfigDocument): ConfigDocument {
  const permissions = v.parse(v.optional(NestedDocumentSchema, {}), document.permissions);
  const allow = v.parse(v.optional(v.array(v.string()), []), permissions.allow);
  if (!allow.includes(VERIFY_PERMISSION)) allow.push(VERIFY_PERMISSION);
  permissions.allow = allow;
  return { ...document, permissions };
}

/** Merge the Stop hook and verify permission into a Claude settings.json document. */
export function wireClaudeSettingsDocument(
  document: ConfigDocument,
  stopHookPath: string,
  subagents = false,
): ConfigDocument {
  const updated = wireNestedStopHooksDocument(
    document,
    stopHookPath,
    stopHookConfig,
    isExecFormAqgStopHook,
  );
  return withVerifyPermission(
    subagents
      ? wireNestedStopHooksDocument(
          updated,
          stopHookPath,
          stopHookConfig,
          isExecFormAqgStopHook,
          'SubagentStop',
        )
      : updated,
  );
}

export function codexMcpServerConfig(mcpServerPath: string): ConfigDocument {
  return {
    ...entryCommand(mcpServerPath, ['mcp']),
    startup_timeout_sec: MCP_STARTUP_TIMEOUT_SECONDS,
    tool_timeout_sec: MCP_TOOL_TIMEOUT_SECONDS,
  };
}

export function codexStopHookEntry(stopHookPath: string): ConfigDocument {
  return {
    type: 'command',
    command: stopHookCommand(stopHookPath, 'codex'),
    timeout: STOP_HOOK_TIMEOUT_SECONDS,
  };
}

/** Merge the Stop hook into a Codex hooks.json document. */
export function wireCodexHooksDocument(
  document: ConfigDocument,
  stopHookPath: string,
  subagents = false,
): ConfigDocument {
  const updated = wireNestedStopHooksDocument(
    document,
    stopHookPath,
    codexStopHookEntry,
    isCommandStringAqgStopHook,
  );
  return subagents
    ? wireNestedStopHooksDocument(
        updated,
        stopHookPath,
        codexStopHookEntry,
        isCommandStringAqgStopHook,
        'SubagentStop',
      )
    : updated;
}

export async function prepareCodexConfig(path: string, binary: string): Promise<ConfigEdit> {
  const original = await originalConfig(path);
  try {
    const text = updateServerTable(original ?? '', MCP_SERVER_NAME, codexMcpServerConfig(binary));
    return { path, original, text };
  } catch (error) {
    throw new Error('Cannot update ' + path + ' - ' + String(error), { cause: error });
  }
}
