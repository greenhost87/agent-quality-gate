import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'bun:test';

import { canonicalizePath } from '#system/process/files/paths.js';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { writeYamlConfig, projectConfig } from '#system/tests/support/config-fixtures.js';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.js';
import { resolveMcpWorkspaceRoot, type McpRootsClient } from '../workspace-root.js';

useIsolatedAgentQualityGateHome();

async function writeConfig(projectRoot: string): Promise<string> {
  return writeYamlConfig(agentQualityGateHome(), projectConfig(projectRoot));
}

function createClient(options: CreateClientOptions): McpRootsClient {
  return {
    getClientCapabilities: () => (options.roots === undefined ? {} : { roots: {} }),
    listRoots: async () =>
      Promise.resolve({
        roots: options.roots?.map((uri) => ({ uri })) ?? [],
      }),
  };
}

describe('resolveMcpWorkspaceRoot', () => {
  it('uses host cwd when Roots are unavailable', async () => {
    const projectRoot = import.meta.dir;
    const resolution = await resolveMcpWorkspaceRoot(createClient({}), {
      hostCwd: projectRoot,
      configPath: await writeConfig(projectRoot),
    });
    expect(resolution).toEqual({ root: canonicalizePath(projectRoot), source: 'hc' });
  });

  it('uses process cwd when Roots are unavailable and host cwd is omitted', async () => {
    const projectRoot = process.cwd();
    const resolution = await resolveMcpWorkspaceRoot(createClient({}), {
      configPath: await writeConfig(projectRoot),
    });
    expect(resolution).toEqual({ root: canonicalizePath(projectRoot), source: 'pc' });
  });

  it('uses the single client Root when Roots are available', async () => {
    const projectRoot = import.meta.dir;
    const other = agentQualityGateHome();
    const resolution = await resolveMcpWorkspaceRoot(
      createClient({ roots: [pathToFileURL(projectRoot).href] }),
      {
        hostCwd: other,
        configPath: await writeConfig(projectRoot),
      },
    );
    expect(resolution).toEqual({ root: canonicalizePath(projectRoot), source: 'mr' });
  });

  it('returns source without root when the candidate is not configured', async () => {
    const parent = join(import.meta.dir, '..');
    const projectRoot = import.meta.dir;
    const resolution = await resolveMcpWorkspaceRoot(createClient({}), {
      hostCwd: parent,
      configPath: await writeConfig(projectRoot),
    });
    expect(resolution).toEqual({ source: 'hc' });
  });
});

type CreateClientOptions = {
  roots?: string[];
};
