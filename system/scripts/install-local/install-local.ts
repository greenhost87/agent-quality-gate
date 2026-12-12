#!/usr/bin/env bun

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import packageJson from '#package' with { type: 'json' };
import { reportCommandError } from '#system/process/command/command.js';
import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import { runCapturedProcessSync } from '#system/process/run-command/run-command.js';
import {
  applyHarnessPresence,
  claudeHomePath,
  codexHomePath,
  cursorHomePath,
  detectHarnessPresence,
  piHomePath,
  promptHarnessChoice,
  resolveHarnessSelection,
} from './harnesses.js';
import type { HarnessChoice, HarnessPresence, HarnessSelection } from './harnesses.js';
import { downloadReleaseTarball } from './download-release.js';
import { installOptionalPresetsFromDirectory } from './install-optional-presets.js';
import { parseInstallArgs, printInstallUsage } from './parse-install-args.js';
import {
  shellEntryCommand,
  stopHookCommand,
  wireHooksDocument,
  wireMcpDocument,
  applyConfigEdits,
  prepareJsonConfig,
  prepareCodexConfig,
  wireClaudeSettingsDocument,
  wireCodexHooksDocument,
  type ConfigEdit,
} from './wire-harnesses.js';

import type { InstallArgs } from './parse-install-args.js';
import { runRequired } from '../run-required/run-required.js';
import {
  assertInstallTarget,
  installBundledPackage,
  installPackageArchive,
} from './install-package.js';
import { validateStandalonePackage } from '#system/distribution/validate-package.js';
import { standalonePackageRoot } from '#system/distribution/standalone-runtime.js';
import { standaloneArchiveName } from '#system/distribution/platform.js';

function resolveSourceRepoRoot(): string | undefined {
  if (standalonePackageRoot() !== undefined) return undefined;
  const fromScripts = fileURLToPath(new URL('../../..', import.meta.url));
  if (existsSync(join(fromScripts, 'adapters', 'mcp', 'stdio-server.ts'))) {
    return fromScripts;
  }
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'adapters', 'mcp', 'stdio-server.ts'))) {
    return cwd;
  }
  return undefined;
}

function isMissingCommandError(error: Error): boolean {
  return 'code' in error && error.code === 'ENOENT';
}

function installPiExtension(prefix: string): void {
  const remove = runCapturedProcessSync({
    command: 'pi',
    args: ['remove', prefix],
    cwd: prefix,
  });
  if (remove.error !== undefined && isMissingCommandError(remove.error)) {
    throw new Error('pi is not installed or not on PATH');
  }
  runRequired('pi', ['install', prefix], prefix, true);
}

async function prepareHarnessConfigs(binary: string, wired: HarnessSelection, subagents = false) {
  const edits: ConfigEdit[] = [];
  if (wired.wireCursor) {
    edits.push(
      await prepareJsonConfig(join(cursorHomePath(), 'mcp.json'), (doc) =>
        wireMcpDocument(doc, binary),
      ),
      await prepareJsonConfig(join(cursorHomePath(), 'hooks.json'), (doc) =>
        wireHooksDocument(doc, binary),
      ),
    );
  }
  if (wired.wireClaude) {
    edits.push(
      await prepareJsonConfig(join(homedir(), '.claude.json'), (doc) =>
        wireMcpDocument(doc, binary),
      ),
      await prepareJsonConfig(join(claudeHomePath(), 'settings.json'), (doc) =>
        wireClaudeSettingsDocument(doc, binary, subagents),
      ),
    );
  }
  if (wired.wireCodex) {
    edits.push(
      await prepareCodexConfig(join(codexHomePath(), 'config.toml'), binary),
      await prepareJsonConfig(join(codexHomePath(), 'hooks.json'), (doc) =>
        wireCodexHooksDocument(doc, binary, subagents),
      ),
    );
  }
  return edits;
}

function skipBundleWiring(label: 'Cursor' | 'Claude' | 'Codex', binary: string): void {
  const server = shellEntryCommand(binary, ['mcp']);
  const hook = stopHookCommand(binary, label.toLowerCase());
  process.stdout.write(`Skipping ${label} config wiring\n`);
  process.stdout.write(`${label} MCP: ${server}\n`);
  process.stdout.write(`${label} stop hook: ${hook}\n`);
}

function reportMissingHomes(selected: HarnessSelection, presence: HarnessPresence): void {
  if (selected.wirePi && !presence.piHomePresent) {
    process.stdout.write(`Skipping Pi registration (${piHomePath()} not found)\n`);
  }
  if (selected.wireCursor && !presence.cursorHomePresent) {
    process.stdout.write(`Skipping Cursor config wiring (${cursorHomePath()} not found)\n`);
  }
  if (selected.wireClaude && !presence.claudeHomePresent) {
    process.stdout.write(`Skipping Claude config wiring (${claudeHomePath()} not found)\n`);
  }
  if (selected.wireCodex && !presence.codexHomePresent) {
    process.stdout.write(`Skipping Codex config wiring (${codexHomePath()} not found)\n`);
  }
}

async function wireSelectedHarnesses(
  prefix: string,
  selected: HarnessSelection,
  wired: HarnessSelection,
  edits: ConfigEdit[],
): Promise<void> {
  await applyConfigEdits(edits);
  for (const edit of edits) process.stdout.write('Configured ' + edit.path + '\n');
  if (wired.wirePi) {
    process.stdout.write(`Registering Pi extension from ${prefix}\n`);
    installPiExtension(prefix);
  } else if (!selected.wirePi) {
    process.stdout.write('Skipping Pi registration\n');
  }

  const binary = join(prefix, 'aqg');
  if (!selected.wireCursor) {
    skipBundleWiring('Cursor', binary);
  }

  if (!selected.wireClaude) {
    skipBundleWiring('Claude', binary);
  }

  if (!selected.wireCodex) {
    skipBundleWiring('Codex', binary);
  }
}

async function resolveSelectedHarness(
  parsed: InstallArgs,
): Promise<{ selected: HarnessSelection; wired: HarnessSelection }> {
  const { piFlag, cursorFlag, claudeFlag, codexFlag } = parsed;
  const isTTY = process.stdin.isTTY;
  let promptedChoice: HarnessChoice = 'all';
  if (!piFlag && !cursorFlag && !claudeFlag && !codexFlag && isTTY) {
    promptedChoice = await promptHarnessChoice();
  }
  const selected = resolveHarnessSelection({
    piFlag,
    cursorFlag,
    claudeFlag,
    codexFlag,
    isTTY,
    prompt: () => promptedChoice,
  });
  const presence = detectHarnessPresence();
  reportMissingHomes(selected, presence);
  return { selected, wired: applyHarnessPresence(selected, presence) };
}

async function installReleasePackage(
  prefix: string,
  localBuild: boolean,
  version: string | undefined,
): Promise<void> {
  await assertInstallTarget(prefix);
  const acquired = await acquireTarball(localBuild, version);
  try {
    process.stdout.write(`Installing release package to ${prefix}\n`);
    await installPackageArchive(prefix, acquired.tarball);
  } finally {
    if (acquired.cleanupDir !== undefined) {
      rmSync(acquired.cleanupDir, { recursive: true, force: true });
    }
  }
}

function runLocalBuildPreflight(repoRoot: string): void {
  process.stdout.write('Running self-verify before local build\n');
  runRequired('bun', ['./system/scripts/self-verify/self-verify.ts'], repoRoot, true);

  process.stdout.write('Running tests before local build\n');
  runRequired('bun', ['./system/scripts/self-test/self-test.ts'], repoRoot, true);

  process.stdout.write('Running integration tests before local build\n');
  runRequired('bun', ['./system/scripts/self-test/self-test.ts', '--integration'], repoRoot, true);
}

function buildLocalReleaseTarball(repoRoot: string): string {
  process.stdout.write(`Building local release package from ${repoRoot}\n`);
  runLocalBuildPreflight(repoRoot);
  runRequired('bun', ['run', 'test:release'], repoRoot, true);
  runRequired('bun', ['./system/scripts/build-release/build-standalone.ts'], repoRoot, true);
  const tarball = join(repoRoot, 'artifacts', standaloneArchiveName(packageJson.version));
  if (!existsSync(tarball)) {
    throw new Error(`release tarball not found: ${tarball}`);
  }
  return tarball;
}

async function acquireTarball(
  localBuild: boolean,
  version: string | undefined,
): Promise<{ tarball: string; cleanupDir: string | undefined }> {
  if (localBuild) {
    const repoRoot = resolveSourceRepoRoot();
    if (repoRoot === undefined) {
      throw new Error('--local-build requires a source checkout of agent-quality-gate');
    }
    return { tarball: buildLocalReleaseTarball(repoRoot), cleanupDir: undefined };
  }
  const downloadDir = mkdtempSync(join(tmpdir(), 'aqg-download-'));
  process.stdout.write(
    version === undefined
      ? 'Downloading latest GitHub Release tarball\n'
      : `Downloading GitHub Release tarball for ${version}\n`,
  );
  try {
    const tarball = await downloadReleaseTarball(version, downloadDir);
    return { tarball, cleanupDir: downloadDir };
  } catch (error) {
    rmSync(downloadDir, { recursive: true, force: true });
    throw error;
  }
}

async function syncOptionalPresetsFromCheckout(skipPresets: boolean): Promise<void> {
  if (skipPresets) {
    return;
  }
  const repoRoot = resolveSourceRepoRoot();
  if (repoRoot === undefined) {
    return;
  }
  const presetsDirectory = join(repoRoot, 'presets');
  const destinations = await installOptionalPresetsFromDirectory(presetsDirectory);
  if (destinations.length === 0) {
    return;
  }
  process.stdout.write(
    `Installed ${String(destinations.length)} optional preset(s) from ${presetsDirectory}\n`,
  );
  for (const destination of destinations) {
    process.stdout.write(`  ${destination}\n`);
  }
}

export async function runInstall(argv: readonly string[]): Promise<void> {
  const defaultPrefix = join(agentQualityGateHome(), 'install');
  const parsed = parseInstallArgs(argv, defaultPrefix);
  if (parsed === 'help') {
    printInstallUsage();
    return;
  }

  const { prefix, version, localBuild, wireOnly, skipPresets } = parsed;
  const { selected, wired } = await resolveSelectedHarness(parsed);
  const edits = await prepareHarnessConfigs(join(prefix, 'aqg'), wired, parsed.subagents);
  if (wireOnly) {
    await validateStandalonePackage(prefix);
  } else {
    const bundledRoot = standalonePackageRoot();
    if (bundledRoot !== undefined && version === undefined && !localBuild) {
      await installBundledPackage(prefix, bundledRoot);
    } else {
      await installReleasePackage(prefix, localBuild, version);
    }
  }
  const configPath = join(agentQualityGateHome(), 'config.yaml');
  if (!existsSync(configPath)) {
    mkdirSync(agentQualityGateHome(), { recursive: true });
    cpSync(join(prefix, 'dist', 'configs', 'global-config.yaml'), configPath);
  }
  await wireSelectedHarnesses(prefix, selected, wired, edits);
  await syncOptionalPresetsFromCheckout(skipPresets);
  const topLevel = readdirSync(prefix);
  process.stdout.write(
    `Install ready at ${prefix} (${String(topLevel.length)} top-level entries)\n`,
  );
}

if (import.meta.main) {
  try {
    await runInstall(process.argv.slice(2));
  } catch (error) {
    reportCommandError('install', error instanceof Error ? error : String(error));
    process.exitCode = 1;
  }
}
