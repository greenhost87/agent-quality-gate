import { copyFile, cp, mkdir, readdir, realpath, symlink } from 'node:fs/promises';

import { dirname, join } from 'node:path';
import { readTextFile, writeTextFile, writeJsonFile } from '#system/process/files/files.ts';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { beforeAll, describe, expect, it } from 'bun:test';
import * as v from 'valibot';

import packageJson from '#package' with { type: 'json' };
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.ts';
import { ANALYZERS, analyzerExecutable } from '#system/native-tools/analyzers.js';
import { fallowExecutablePath, lintToolPath } from '#system/gate/run/verify-tool-run.js';
import { SHIPPED_PRESET_NAMES } from '#system/presets/preset-catalog.ts';
import { createEnv, getOptionalEnv } from '#system/gate/read-env/read-env.ts';
import { useIsolatedAgentQualityGateHome } from '../support/isolated-home.ts';
import { useTrackedTempDirectories } from '../support/tracked-temp-directories.integration.ts';
import { runTestCommand } from '../support/run-command.ts';
import { fixturePath, readFixture } from '../support/fixture-files.ts';
import { mcpToolResultText } from './mcp-tool-text.js';

useIsolatedAgentQualityGateHome();

let consumer: string;

// Standalone smoke tests cover downloads. Use the same pinned dev tools here.
beforeAll(async () => {
  // Each project gets its own files and uses the same installed archive.
  consumer = join(agentQualityGateHome(), 'consumer');
  await writeConsumerManifest(consumer);
  const install = await runTestCommand(
    'bun',
    ['add', '--config=' + join(REPO_ROOT, 'bunfig.toml'), '--dev', RELEASE_PACKAGE],
    consumer,
  );
  expect(install.exitCode, install.stderr).toBe(0);
  for (const name of ANALYZERS) {
    const target = analyzerExecutable(name);
    const source = name === 'fallow' ? fallowExecutablePath() : lintToolPath(name);
    await mkdir(dirname(target), { recursive: true });
    await symlink(source, target);
    if (name === 'tsrs') await symlink(source + '-lint', target + '-lint');
  }
});

const REPO_ROOT = join(import.meta.dir, '..', '..', '..');
const FIXTURES_ROOT = join(import.meta.dir, '.quality-fixtures', 'release-package');
const RELEASE_PACKAGE = join(
  REPO_ROOT,
  'artifacts',
  `agent-quality-gate-${packageJson.version}.tgz`,
);
const { makeTempDirectory } = useTrackedTempDirectories();

async function writeConsumerManifest(
  cwd: string,
  dependencies: Record<string, string> = {},
): Promise<void> {
  await writeJsonFile(join(cwd, 'package.json'), {
    name: 'quality-gate-fixture',
    private: true,
    type: 'module',
    dependencies,
  });
}

async function createConsumerProject(): Promise<string> {
  const cwd = await makeTempDirectory('quality-gate-release-');
  await writeConsumerManifest(cwd);
  await symlink(join(consumer, 'node_modules'), join(cwd, 'node_modules'));
  return cwd;
}

async function writePresetVerifyEntry(cwd: string): Promise<void> {
  await mkdir(join(cwd, 'src'), { recursive: true });
  await writeTextFile(
    join(cwd, 'src', 'index.ts'),
    await readFixture(FIXTURES_ROOT, 'config-preset-verify', 'src/index.ts'),
  );
}

describe('release package', () => {
  it('ships the license without repository or preset documentation', async () => {
    const root = join(consumer, 'node_modules', 'agent-quality-gate');
    const entries = await readdir(root);
    expect(entries).toContain('LICENSE');
    expect(entries).not.toContain('docs');
    expect(entries).not.toContain('README.md');
    for (const name of SHIPPED_PRESET_NAMES) {
      expect(await readdir(join(root, 'dist', 'presets', name)), name).not.toContain('README.md');
    }
  });

  it('keeps Pi optional and excludes the managed analyzers from the package', async () => {
    const manifest = v.parse(
      v.looseObject({ dependencies: v.record(v.string(), v.string()) }),
      JSON.parse(
        await readTextFile(join(consumer, 'node_modules', 'agent-quality-gate', 'package.json')),
      ),
    );
    expect(manifest).toMatchObject({
      peerDependencies: {
        '@earendil-works/pi-coding-agent':
          packageJson.peerDependencies['@earendil-works/pi-coding-agent'],
        typebox: '*',
      },
      peerDependenciesMeta: {
        '@earendil-works/pi-coding-agent': { optional: true },
      },
    });
    for (const name of ['typebox', ...ANALYZERS, 'typescript', 'oxlint-tsgolint']) {
      expect(manifest.dependencies).not.toHaveProperty(name);
    }
  });

  it('installs the Pi extension and preset assets without consumer dependencies', async () => {
    const cwd = consumer;
    const installedPackage = join(cwd, 'node_modules', 'agent-quality-gate');
    const installedPackageJson = await readTextFile(join(installedPackage, 'package.json'));
    const piManifest = await readFixture(
      FIXTURES_ROOT,
      'installed-package',
      'pi-extension-manifest.txt',
    );
    expect(installedPackageJson).toContain(piManifest.trimEnd());
    expect(installedPackageJson).not.toContain('"dotenv"');
    expect(installedPackageJson).not.toContain('"pg"');
    expect(installedPackageJson).not.toContain('"testcontainers"');
    await readTextFile(join(installedPackage, 'dist', 'extensions', 'pi.js'));
    await readTextFile(join(installedPackage, 'dist', 'cursor', 'mcp-server.js'));
    await readTextFile(join(installedPackage, 'dist', 'cursor', 'stop-hook.js'));
    await readTextFile(join(installedPackage, 'dist', 'claude', 'mcp-server.js'));
    await readTextFile(join(installedPackage, 'dist', 'claude', 'stop-hook.js'));
    await readTextFile(join(installedPackage, 'dist', 'codex', 'mcp-server.js'));
    await readTextFile(join(installedPackage, 'dist', 'codex', 'stop-hook.js'));
    await readTextFile(join(installedPackage, 'dist', 'install-cli.js'));
    const database = join(installedPackage, 'dist', 'presets', 'database');
    await readTextFile(join(database, 'sqlite/payload/system/database/connection.ts'));
    await readTextFile(join(database, 'payload/scripts/sync-database-managed.ts'));
    const configsDirectory = join(installedPackage, 'dist', 'extensions', 'configs');
    await readTextFile(join(configsDirectory, 'oxlint.config.ts'));
    await readTextFile(join(configsDirectory, '.fallowrc.json'));
    await readTextFile(join(configsDirectory, 'global-config.yaml'));
    for (const consumerDirectory of [
      'cursor',
      'claude',
      'codex',
      'presets/baseline',
      'presets/config',
      'presets/database',
    ]) {
      await readTextFile(
        join(installedPackage, 'dist', consumerDirectory, 'configs', 'oxlint.config.ts'),
      );
      await readTextFile(
        join(installedPackage, 'dist', consumerDirectory, 'configs', '.fallowrc.json'),
      );
    }
    await readTextFile(join(installedPackage, 'dist', 'configs', 'oxlint.config.ts'));
    await readTextFile(join(installedPackage, 'dist', 'presets', 'baseline', 'manifest.json'));
    await readTextFile(join(installedPackage, 'dist', 'presets', 'baseline', 'oxlint', 'index.js'));
    await readTextFile(join(installedPackage, 'dist', 'presets', 'config', 'manifest.json'));
    await readTextFile(join(installedPackage, 'dist', 'presets', 'database', 'manifest.json'));
    const expectedSharedExports = ['./shared/preset', './shared/verify', './shared/oxlint'];
    const installedManifest: unknown = JSON.parse(installedPackageJson);
    const parsedManifest = v.safeParse(
      v.object({ exports: v.record(v.string(), v.unknown()) }),
      installedManifest,
    );
    expect(parsedManifest.success).toBe(true);
    if (!parsedManifest.success) return;
    const releaseSharedExports = Object.keys(parsedManifest.output.exports).filter((subpath) =>
      subpath.startsWith('./shared/'),
    );
    expect(releaseSharedExports.sort()).toEqual(expectedSharedExports.sort());
    expect(Object.hasOwn(parsedManifest.output.exports, './testing/oxlint')).toBe(true);
    expect(Object.hasOwn(parsedManifest.output.exports, './preset-database')).toBe(false);

    expect(
      Object.keys(packageJson.exports)
        .filter((subpath) => subpath.startsWith('./shared/'))
        .sort(),
    ).toEqual(expectedSharedExports.sort());

    await writeTextFile(
      join(cwd, 'shared-types.ts'),
      await readFixture(FIXTURES_ROOT, 'shared-types', 'shared-types.ts'),
    );
    const typecheck = await runTestCommand(
      'bun',
      [
        join(REPO_ROOT, 'node_modules/typescript/bin/tsc'),
        '--noEmit',
        '--strict',
        '--target',
        'ES2024',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        'shared-types.ts',
      ],
      cwd,
    );
    expect(typecheck.exitCode, typecheck.stdout + typecheck.stderr).toBe(0);

    await copyFile(
      fixturePath(FIXTURES_ROOT, 'shared-api-runner.ts'),
      join(cwd, 'shared-api-runner.ts'),
    );
    const apiRun = await runTestCommand('bun', ['shared-api-runner.ts'], cwd);
    expect(apiRun.exitCode, apiRun.stderr).toBe(0);
  });

  it('reports managed file mismatches and enforces preset rules from the installed package', async () => {
    const cwd = await makeTempDirectory('quality-gate-release-');
    await writeConsumerManifest(cwd, { valibot: packageJson.dependencies.valibot });
    await mkdir(join(cwd, 'node_modules'));
    for (const [name, root] of [
      ['agent-quality-gate', consumer],
      ['valibot', REPO_ROOT],
    ] as const) {
      await symlink(join(root, 'node_modules', name), join(cwd, 'node_modules', name));
    }
    await writePresetVerifyEntry(cwd);
    await runConsumerVerify(cwd, 'installed-verify');
  });

  it('enforces no-inline-multiline-test-data without activating a preset', async () => {
    const cwd = await createConsumerProject();
    await writePresetVerifyEntry(cwd);
    await copyConsumerFile(cwd, 'inline-consumer-violation', 'tests/example.test.ts');

    await runConsumerVerify(cwd, 'inline-consumer-verify');
  });

  it('installs check modules for optional shipped presets', async () => {
    const installedPackage = join(consumer, 'node_modules', 'agent-quality-gate');
    const packagedPresetNames = (await readdir(join(installedPackage, 'dist', 'presets'))).sort();
    expect(packagedPresetNames).toEqual([...SHIPPED_PRESET_NAMES].sort());
    for (const name of ['database', 'playwright']) {
      const check = await readTextFile(join(installedPackage, 'dist', 'presets', name, 'check.js'));
      expect(check, name).not.toMatch(/from\s+["']valibot["']|require\(["']valibot["']\)/u);
      expect(check, name).not.toMatch(/from\s+["']agent-quality-gate(?:\/[^"']*)?["']/u);
    }
    await readTextFile(
      join(installedPackage, 'dist', 'presets', 'playwright', 'oxlint', 'playwright.js'),
    );
    const scenarios = join(installedPackage, 'dist', 'presets', 'playwright-scenarios');
    const manifest = await readTextFile(join(scenarios, 'manifest.json'));
    expect(JSON.parse(manifest)).toMatchObject({ requires: ['playwright'] });
    await readTextFile(join(scenarios, 'check.js'));
    await readTextFile(join(scenarios, 'oxlint', 'playwright-scenarios.js'));
    await readTextFile(join(scenarios, 'examples', 'tests', 'support', 'aqg-scenario.helpers.ts'));
  });
});

const extra = 'release-install-smoke';

async function copyConsumerFile(cwd: string, fixture: string, path: string) {
  const target = join(cwd, path);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(fixturePath(FIXTURES_ROOT, fixture, path), target);
}

async function runConsumerVerify(cwd: string, fixture: string) {
  const entry = 'run-' + fixture + '.ts';
  await copyConsumerFile(cwd, fixture, entry);
  const run = await runTestCommand('bun', [entry], cwd);
  expect(run.exitCode).toBe(0);
}

async function runVerifyThroughBundle(
  bundle: 'cursor' | 'claude' | 'codex',
  clientName: string,
  packageRoot = join(consumer, 'node_modules', 'agent-quality-gate'),
): Promise<void> {
  const cwd = await createConsumerProject();
  await copyConsumerFile(cwd, 'installed-mcp-verify', 'src/index.ts');
  await copyConsumerFile(cwd, 'installed-mcp-verify', 'tsconfig.json');
  const home = getOptionalEnv('AGENT_QUALITY_GATE_HOME');
  if (home === undefined) {
    throw new Error('AGENT_QUALITY_GATE_HOME must be set by useIsolatedAgentQualityGateHome');
  }
  const configTemplate = await readFixture(
    FIXTURES_ROOT,
    'installed-mcp-verify',
    'config.yaml.template',
  );
  const presets = bundle === 'codex' ? '    presets: [' + extra + ']\n' : '';
  await writeTextFile(
    join(home, 'config.yaml'),
    configTemplate.replaceAll('REPLACE_ROOT', cwd).trimEnd() + '\n' + presets,
  );

  const mcpServerPath = join(packageRoot, 'dist', bundle, 'mcp-server.js');
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(createEnv({}))) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  const transport = new StdioClientTransport({
    command: 'bun',
    args: [mcpServerPath],
    cwd,
    env,
  });
  const client = new Client({ name: clientName, version: '0.0.0' });
  await client.connect(transport);
  try {
    const result = await client.callTool({
      name: 'verify',
      arguments: {},
    });
    const content = v.safeParse(v.array(v.looseObject({})), result.content);
    const parsedContent = content.success ? content.output : String(result.content);
    const text = mcpToolResultText(parsedContent);
    expect(text.includes('oxlint.config.ts must contain')).toBe(false);
    expect(text.includes('packaged Oxlint assets failed')).toBe(false);
    expect(text.includes('packaged Oxlint/Fallow assets not found')).toBe(false);
    expect(result.isError).toBe(true);
    expect(text.includes('no-debugger')).toBe(true);
    if (bundle === 'codex') expect(text).toContain(extra + '/example');
    expect(text.includes('Fix only the violations listed below')).toBe(true);
  } finally {
    await client.close();
  }
}

describe('release package mcp-server bundles', () => {
  it('applies the extra preset in the standalone catalog through Codex MCP', async () => {
    // The installed package can point into Bun's global store. Keep the extra preset local.
    const source = await realpath(join(consumer, 'node_modules', 'agent-quality-gate'));
    const root = await makeTempDirectory('aqg-codex-bundle-');
    const presets = join(root, 'dist', 'presets');
    await mkdir(presets, { recursive: true });
    await symlink(dirname(source), join(root, 'node_modules'));
    await copyFile(join(source, 'package.json'), join(root, 'package.json'));
    await cp(join(source, 'dist/codex'), join(root, 'dist/codex'), { recursive: true });
    for (const name of SHIPPED_PRESET_NAMES) {
      await symlink(join(source, 'dist/presets', name), join(presets, name));
    }
    await writeJsonFile(join(root, 'standalone.json'), {
      presets: [...SHIPPED_PRESET_NAMES, extra],
    });
    await cp(join(FIXTURES_ROOT, 'shared-api-preset'), join(presets, extra), { recursive: true });
    await writeJsonFile(join(agentQualityGateHome(), 'presets', extra, 'manifest.json'), {});
    await runVerifyThroughBundle('codex', 'release-package-codex-verify', root);
  });

  it('runs verify through the installed Cursor mcp-server bundle', async () => {
    await runVerifyThroughBundle('cursor', 'release-package-mcp-verify');
  });

  it('runs verify through the installed Claude mcp-server bundle', async () => {
    await runVerifyThroughBundle('claude', 'release-package-claude-mcp-verify');
  });
});
