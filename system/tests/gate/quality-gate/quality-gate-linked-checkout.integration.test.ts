import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createAgentQualityGateMcpServer } from '#adapters/mcp/stdio-server.ts';
import { realpathSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handleCursorStop, selectWorkspaceCwd } from '#adapters/cursor/stop-hook.ts';
import { resolveMcpWorkspaceRoot } from '#adapters/mcp/workspace-root.ts';

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { projectConfig, writeYamlConfig } from '#system/tests/support/config-fixtures.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { writeJsonProjectFile } from '#system/tests/support/project-files.integration.ts';
import {
  findProjectForCwd,
  readGlobalQualityGateConfig,
} from '#system/config/global-config/global-config.ts';
import { selectedPackages } from '#system/config/linked-checkout/linked-checkout.ts';
import { executeQualityGateForCwd } from '#system/gate/quality-gate-run/quality-gate-run.ts';
import {
  makeTrackedTempDirectory,
  removeTrackedTempDirectories,
} from '#system/tests/support/tracked-temp-directories.integration.ts';

useIsolatedAgentQualityGateHome();

const directories: string[] = [];
const makeTempDirectory = async (prefix: string) => makeTrackedTempDirectory(directories, prefix);
afterAll(async () => removeTrackedTempDirectories(directories));
const FIXTURES_ROOT = join(import.meta.dir, '../.quality-fixtures/quality-gate-linked-checkout');

async function createLinkedCheckout() {
  const root = await makeTempDirectory('aqg-linked-checkout-');
  const main = join(root, 'main');
  const external = join(root, 'a1b2c3d4e5f67890', '01a0107c-ef20-7a94-9bed-54c62f743b1b');
  const nested = join(main, '.pi-foreman', 'worktrees', '01a00e51-7179-7112-8a08-897e9db224f6');

  // AQG follows the .git pointer and commondir. The monorepo test uses a real worktree.
  for (const [name, worktree] of Object.entries({ nested, external })) {
    await mkdir(join(worktree, 'src'), { recursive: true });
    const gitDir = join(main, '.git', 'worktrees', name);
    await mkdir(gitDir, { recursive: true });
    await copyFile(join(FIXTURES_ROOT, 'commondir'), join(gitDir, 'commondir'));
    await copyFile(join(FIXTURES_ROOT, name + '.gitfile'), join(worktree, '.git'));
  }
  // A worktree-specific preflight failure identifies the selected project without running analyzers.
  await writeJsonProjectFile(external, 'package.json', {
    dependencies: { 'missing-worktree-dep': '1.0.0' },
  });
  const configPath = await writeYamlConfig(root, projectConfig(main));
  return { configPath, main, nested, external };
}

type Checkout = Awaited<ReturnType<typeof createLinkedCheckout>>;
let cleanMain: Checkout;
beforeAll(async () => {
  cleanMain = await createLinkedCheckout();
});

async function selectedRoots(cwd: string, configPath: string) {
  const { projects } = await readGlobalQualityGateConfig(configPath);
  const project = findProjectForCwd(cwd, projects);
  if (!project) expect.unreachable('expected a configured workspace');
  return selectedPackages(cwd, project, projects).packages.map(({ root }) => root);
}

describe('quality gate linked checkout', () => {
  it.each(['nested', 'external'] as const)(
    'resolves Cursor MCP Roots, host cwd and process cwd for a %s worktree',
    async (layout) => {
      const { configPath, main } = cleanMain;
      const worktree = cleanMain[layout];
      const noRoots = {
        getClientCapabilities: () => ({}),
        listRoots: async () => Promise.resolve({ roots: [] }),
      };
      expect(
        await resolveMcpWorkspaceRoot(
          {
            getClientCapabilities: () => ({ roots: {} }),
            listRoots: async () =>
              Promise.resolve({ roots: [{ uri: pathToFileURL(worktree).href }] }),
          },
          { configPath, hostCwd: main },
        ),
      ).toEqual({ root: realpathSync(worktree), source: 'mr' });
      expect(await resolveMcpWorkspaceRoot(noRoots, { configPath, hostCwd: worktree })).toEqual({
        root: realpathSync(worktree),
        source: 'hc',
      });
      const previousCwd = process.cwd();
      process.chdir(worktree);
      try {
        expect(await resolveMcpWorkspaceRoot(noRoots, { configPath })).toEqual({
          root: realpathSync(worktree),
          source: 'pc',
        });
      } finally {
        process.chdir(previousCwd);
      }
      expect(await selectWorkspaceCwd([worktree], { configPath })).toBe(realpathSync(worktree));
      expect(await selectWorkspaceCwd([main, worktree], { configPath })).toBeUndefined();
      for (const candidate of [join(worktree, 'src'), join(worktree, '..')]) {
        expect(await selectWorkspaceCwd([candidate], { configPath })).toBeUndefined();
        expect(await resolveMcpWorkspaceRoot(noRoots, { configPath, hostCwd: candidate })).toEqual({
          source: 'hc',
        });
      }
    },
  );

  it('MCP verify accepts empty arguments and checks the worktree rather than main', async () => {
    const { configPath, main, external: worktree } = cleanMain;
    const server = createAgentQualityGateMcpServer({ configPath, hostCwd: main });
    const client = new Client(
      { name: 'cursor-worktree-test', version: '1.0.0' },
      { capabilities: { roots: {} } },
    );
    client.setRequestHandler(ListRootsRequestSchema, () => ({
      roots: [{ uri: pathToFileURL(worktree).href }],
    }));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      expect((await client.listTools()).tools[0]?.inputSchema).toEqual({
        type: 'object',
        properties: {},
        additionalProperties: false,
      });
      const result = await client.callTool({ name: 'verify', arguments: {} });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('missing-worktree-dep');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('Cursor stop hook reports worktree violations rather than the clean main checkout', async () => {
    const { configPath, external: worktree } = cleanMain;
    const output = await handleCursorStop(
      { status: 'completed', workspace_roots: [worktree] },
      { configPath },
    );
    expect(output.followup_message).toContain('missing-worktree-dep');
  });

  it('maps a configured subproject to its exact worktree directory', async () => {
    const { main, external: worktree } = cleanMain;
    const nested = join(worktree, 'package');
    await mkdir(join(main, 'package'));
    await mkdir(nested);
    const configPath = await writeYamlConfig(
      await makeTempDirectory('aqg-linked-subproject-config-'),
      projectConfig(join(main, 'package')),
    );
    expect(await selectWorkspaceCwd([worktree], { configPath })).toBeUndefined();
    expect(await selectWorkspaceCwd([nested], { configPath })).toBe(realpathSync(nested));
    expect(await selectedRoots(nested, configPath)).toEqual([realpathSync(nested)]);
  });

  it.each(['nested', 'external'] as const)(
    'maps a source directory to the %s worktree root',
    async (layout) => {
      const worktree = cleanMain[layout];
      expect(await selectedRoots(join(worktree, 'src'), cleanMain.configPath)).toEqual([
        realpathSync(worktree),
      ]);
    },
  );

  it('skips a separate git checkout that does not share a repository with a configured project', async () => {
    const { configPath } = cleanMain;
    const other = await makeTempDirectory('other-checkout-');
    await mkdir(join(other, '.git'));

    const run = await executeQualityGateForCwd(other, { configPath });

    expect(run.kind).toBe('skipped');
    expect(await selectWorkspaceCwd([other], { configPath })).toBeUndefined();
    expect(
      await resolveMcpWorkspaceRoot(
        {
          getClientCapabilities: () => ({}),
          listRoots: async () => Promise.resolve({ roots: [] }),
        },
        { configPath, hostCwd: other },
      ),
    ).toEqual({ source: 'hc' });
  });
});
