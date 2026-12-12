import * as v from 'valibot';

import { transcriptEndsWithAskUserQuestion } from '../claude/transcript-ask-user-question.js';

import { transcriptEndsWithAskUserInput } from '../codex/transcript-ask-user-input.js';
import { handleSessionStopQualityGate } from './handle-session-stop-quality-gate.js';
import type { AdapterGateOptions } from './adapter-gate.js';
import { runSessionStopHookMain } from './run-session-stop-hook.js';
import { SessionStopHookBaseSchema } from './session-stop-hook-input.js';
import type { StopSessionHarness } from './stop-session-attempts.js';
export type CodexStopHookInput = {
  hook_event_name?: string;
  agent_id?: string;
  cwd: string;
  session_id: string;
  transcript_path: string | null;
  stop_hook_active: boolean;
};

export type CodexStopHookOutput = {
  decision?: 'block';
  reason?: string;
};

export type ClaudeStopHookInput = {
  hook_event_name?: string;
  agent_id?: string;
  cwd: string;
  session_id: string;
  transcript_path: string;
  stop_hook_active: boolean;
  background_tasks?: unknown[];
};

export type ClaudeStopHookOutput = {
  decision?: 'block';
  reason?: string;
  hookSpecificOutput?: {
    hookEventName: 'Stop';
    additionalContext: string;
  };
};

const ClaudeStopHookInputSchema = v.object({
  ...SessionStopHookBaseSchema.entries,
  transcript_path: v.string(),
  background_tasks: v.optional(v.array(v.unknown())),
});

const CodexStopHookInputSchema = v.object({
  ...SessionStopHookBaseSchema.entries,
  transcript_path: v.nullable(v.string()),
});

function isClaudeStopHookInput(value: unknown): value is ClaudeStopHookInput {
  return v.is(ClaudeStopHookInputSchema, value);
}

function isCodexStopHookInput(value: unknown): value is CodexStopHookInput {
  return v.is(CodexStopHookInputSchema, value);
}

function claudeContinuation(message: string): ClaudeStopHookOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'Stop',
      additionalContext: message,
    },
  };
}

function codexContinuation(message: string): CodexStopHookOutput {
  return {
    decision: 'block',
    reason: message,
  };
}

async function handleSubagent(
  input: CodexStopHookInput,
  options: AdapterGateOptions,
  harness: StopSessionHarness,
) {
  return handleSessionStopQualityGate(
    { ...input, session_id: input.session_id + ':subagent:' + (input.agent_id ?? 'unknown') },
    { ...options, readOnly: true },
    { harness, shouldSkip: () => false, formatContinuation: codexContinuation },
  );
}

export async function handleClaudeStop(
  input: ClaudeStopHookInput,
  options: AdapterGateOptions = {},
): Promise<ClaudeStopHookOutput> {
  if (input.hook_event_name === 'SubagentStop') return handleSubagent(input, options, 'claude');
  return handleSessionStopQualityGate(input, options, {
    harness: 'claude',
    shouldSkip: () =>
      (input.background_tasks !== undefined && input.background_tasks.length > 0) ||
      transcriptEndsWithAskUserQuestion(input.transcript_path),
    formatContinuation: claudeContinuation,
  });
}

export async function handleCodexStop(
  input: CodexStopHookInput,
  options: AdapterGateOptions = {},
): Promise<CodexStopHookOutput> {
  if (input.hook_event_name === 'SubagentStop') return handleSubagent(input, options, 'codex');
  return handleSessionStopQualityGate(input, options, {
    harness: 'codex',
    shouldSkip: () =>
      typeof input.transcript_path === 'string' &&
      transcriptEndsWithAskUserInput(input.transcript_path),
    formatContinuation: codexContinuation,
  });
}

function parseHarnessArg(argv: readonly string[]): StopSessionHarness | undefined {
  const value = argv[0];
  if (value === 'claude' || value === 'codex') {
    return value;
  }
  return undefined;
}

export async function runSessionStopHook(argv: readonly string[]): Promise<void> {
  const harness = parseHarnessArg(argv);
  if (harness === 'claude') {
    await runSessionStopHookMain(
      (value) => (isClaudeStopHookInput(value) ? value : undefined),
      handleClaudeStop,
    );
  } else if (harness === 'codex') {
    await runSessionStopHookMain(
      (value) => (isCodexStopHookInput(value) ? value : undefined),
      handleCodexStop,
    );
  }
}

if (import.meta.main) {
  await runSessionStopHook(process.argv.slice(2));
}
