import { expect } from 'bun:test';
import { VERIFY_TOOL_NAME } from '#adapters/hooks/verify-tool-name.js';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import type { AdapterGateOptions } from '#adapters/hooks/adapter-gate.js';
import { failedGate } from '#system/tests/support/stop-hook-test-fixtures.js';
import { registerQualityGate } from '../register-quality-gate.js';

import type {
  AgentEndEvent,
  QualityGateExtensionApi,
  QualityGateExtensionContext,
  QualityGateToolDefinition,
} from '../extension-api.types.js';
import type { SessionBranchEntry } from '../session-ask-user.js';

export function registerPiHost(options: AdapterGateOptions = {}) {
  const host = createPiExtensionHost();
  registerQualityGate(host.pi, { runGate: failedGate, ...options });
  return host;
}

export function expectPiSessionBound(host: {
  subscribed: string[];
  registeredTools: Array<{ name: string }>;
}): void {
  expect(host.subscribed).toEqual(['session_start', 'agent_end']);
  expect(host.registeredTools.map((tool) => tool.name)).toEqual([VERIFY_TOOL_NAME]);
}

export async function emitPiAgentEnd(
  host: { emitAgentEnd: (cwd: string) => Promise<void>; followUps: string[] },
  cwd: string,
): Promise<string> {
  await host.emitAgentEnd(cwd);
  return host.followUps.join('\n');
}

export async function setupPiWorkspace(options: AdapterGateOptions = {}) {
  const cwd = agentQualityGateHome();
  const host = registerPiHost(options);
  await host.emitSessionStart(cwd);
  return { cwd, host };
}

function createPiExtensionHost() {
  const subscribed: string[] = [];
  const registeredTools: Array<{
    name: string;
    promptSnippet: string;
    promptGuidelines: string[];
  }> = [];
  const toolDefinitions: QualityGateToolDefinition[] = [];
  const followUps: string[] = [];
  const notifications: string[] = [];
  const sessionStarts: Array<(cwd: string, reason: 'startup' | 'reload') => Promise<void>> = [];
  const agentEnds: Array<(cwd: string, event: AgentEndEvent) => Promise<void>> = [];
  let activeTools = ['read', 'bash'];
  let branch: readonly SessionBranchEntry[] = [];

  function contextFor(cwd: string): QualityGateExtensionContext {
    return {
      cwd,
      ui: {
        notify: (message) => {
          notifications.push(message);
        },
      },
      sessionManager: {
        getBranch: () => branch,
      },
    };
  }

  const pi: QualityGateExtensionApi = {
    registerTool(definition) {
      toolDefinitions.push(definition);
      registeredTools.push({
        name: definition.name,
        promptSnippet: definition.promptSnippet,
        promptGuidelines: definition.promptGuidelines,
      });
    },
    getActiveTools() {
      return activeTools.slice();
    },
    setActiveTools(names) {
      activeTools = [...names];
    },
    on(event, handler) {
      subscribed.push(event);
      if (event === 'session_start') {
        sessionStarts.push(async (cwd, reason) => {
          await handler({ reason }, contextFor(cwd));
        });
        return;
      }
      agentEnds.push(async (cwd, agentEnd) => {
        await handler(agentEnd, contextFor(cwd));
      });
    },
    sendMessage(message, _options) {
      followUps.push(message.content);
    },
  };

  async function runSessionStartHandlers(cwd: string, reason: 'startup' | 'reload'): Promise<void> {
    for (const handler of sessionStarts.slice()) {
      await handler(cwd, reason);
    }
  }

  return {
    pi,
    subscribed,
    registeredTools,
    followUps,
    notifications,
    setBranch(next: readonly SessionBranchEntry[]) {
      branch = next;
    },
    activeTools() {
      return activeTools.slice();
    },
    async executeTool(name: string, cwd: string) {
      const definition = toolDefinitions.find((tool) => tool.name === name);
      if (definition === undefined) {
        throw new Error(`tool not registered: ${name}`);
      }
      return await definition.execute(
        'test-tool-call',
        {},
        new AbortController().signal,
        undefined,
        contextFor(cwd),
      );
    },
    async emitSessionStart(cwd: string, reason: 'startup' | 'reload' = 'startup') {
      await runSessionStartHandlers(cwd, reason);
    },
    async emitAgentEnd(cwd: string, stopReason = 'stop') {
      const event: AgentEndEvent = {
        messages: [{ role: 'assistant', stopReason }],
      };
      for (const handler of agentEnds.slice()) {
        await handler(cwd, event);
      }
    },
  };
}
