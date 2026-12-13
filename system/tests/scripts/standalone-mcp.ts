import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
export async function checkStandaloneMcp(
  argv: string[],
  project: string,
  env: Record<string, string>,
) {
  const transport = new StdioClientTransport({
    command: argv[0] ?? '',
    args: argv.slice(1),
    cwd: project,
    env,
    stderr: 'pipe',
  });
  const errors: string[] = [];
  transport.stderr?.on('data', (chunk) => {
    errors.push(String(chunk));
  });
  const client = new Client({ name: 'aqg-standalone-smoke', version: '0.0.0' });
  try {
    await client.connect(transport, { timeout: 30_000 });
    assert.deepEqual(
      (await client.listTools()).tools.map((tool) => tool.name),
      ['verify'],
    );
    const result = await client.callTool({ name: 'verify', arguments: {} }, undefined, {
      timeout: 60_000,
    });
    assert.equal(result.isError, true, JSON.stringify(result));
    assert.match(JSON.stringify(result.content), /no-debugger/);
    assert.equal(errors.join(''), '');
  } finally {
    await client.close();
  }
}
