import { rejects } from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'bun:test';

import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { runMcpVerify } from '#system/gate/mcp-verify/mcp-verify.js';
import { projectConfig, writeYamlConfig } from '#system/tests/support/config-fixtures.js';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.js';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.js';
import { createAgentQualityGateMcpServer } from '../stdio-server.js';

useIsolatedAgentQualityGateHome();
const { sharedCleanProject } = useExecuteVerifyProjects();

async function writeConfig(projectRoot: string): Promise<string> {
  return writeYamlConfig(agentQualityGateHome(), projectConfig(projectRoot));
}

async function connectMcp(options: ConnectMcpOptions): Promise<ConnectedMcp> {
  const server = createAgentQualityGateMcpServer({
    hostCwd: options.hostCwd,
    configPath: options.configPath,
  });
  const client = new Client(
    { name: 'quality-gate-test-client', version: '1.0.0' },
    options.roots === undefined ? {} : { capabilities: { roots: { listChanged: true } } },
  );
  if (options.roots !== undefined) {
    client.setRequestHandler(ListRootsRequestSchema, () => ({
      roots: options.roots?.map((uri) => ({ uri })) ?? [],
    }));
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

it('MCP skips an unconfigured workspace without exposing the config path', async () => {
  const configPath = await writeConfig(agentQualityGateHome());
  const result = await runMcpVerify(import.meta.dir, { configPath });
  expect(result.isError).toBe(false);
  expect(result.text).toContain('No configured agent-quality-gate project');
  expect(result.text).not.toContain(configPath);
});

describe('MCP stdio server workspace binding', () => {
  it('uses host cwd and exposes verify with empty input when Roots are unavailable', async () => {
    const projectRoot = await sharedCleanProject();
    const connection = await connectMcp({
      hostCwd: projectRoot,
      configPath: await writeConfig(projectRoot),
    });
    try {
      const tools = await connection.client.listTools();
      expect(tools.tools).toHaveLength(1);
      expect(tools.tools[0]?.name).toBe('verify');
      expect(tools.tools[0]?.inputSchema).toEqual({
        type: 'object',
        properties: {},
        additionalProperties: false,
      });
      const result = await connection.client.callTool({ name: 'verify', arguments: {} });
      expect(result.isError).toBe(false);
      expect(JSON.stringify(result.content)).toContain('verify: ok');
    } finally {
      await connection.close();
    }
  });

  it('hides verify when host cwd is not exactly a configured project root', async () => {
    const parent = join(import.meta.dir, '..');
    const projectRoot = import.meta.dir;
    const connection = await connectMcp({
      hostCwd: parent,
      configPath: await writeConfig(projectRoot),
    });
    try {
      expect((await connection.client.listTools()).tools).toEqual([]);
      await rejects(
        connection.client.callTool({ name: 'verify', arguments: {} }),
        /Verify is unavailable for this workspace/u,
      );
    } finally {
      await connection.close();
    }
  });

  it('uses the single client Root instead of host cwd when Roots are available', async () => {
    const projectRoot = import.meta.dir;
    const other = agentQualityGateHome();
    const connection = await connectMcp({
      hostCwd: other,
      configPath: await writeConfig(projectRoot),
      roots: [pathToFileURL(projectRoot).href],
    });
    try {
      expect((await connection.client.listTools()).tools[0]?.name).toBe('verify');
    } finally {
      await connection.close();
    }
  });

  it('fails closed for multiple client Roots without falling back to host cwd', async () => {
    const projectRoot = import.meta.dir;
    const other = agentQualityGateHome();
    const connection = await connectMcp({
      hostCwd: projectRoot,
      configPath: await writeConfig(projectRoot),
      roots: [pathToFileURL(projectRoot).href, pathToFileURL(other).href],
    });
    try {
      expect((await connection.client.listTools()).tools).toEqual([]);
    } finally {
      await connection.close();
    }
  });

  it('rejects model-supplied cwd arguments', async () => {
    const projectRoot = import.meta.dir;
    const connection = await connectMcp({
      hostCwd: projectRoot,
      configPath: await writeConfig(projectRoot),
    });
    try {
      await rejects(
        connection.client.callTool({ name: 'verify', arguments: { cwd: projectRoot } }),
        /Invalid arguments for tool verify/u,
      );
    } finally {
      await connection.close();
    }
  });
});

type ConnectMcpOptions = {
  hostCwd: string;
  configPath: string;
  roots?: string[];
};

type ConnectedMcp = {
  client: Client;
  close: () => Promise<void>;
};
