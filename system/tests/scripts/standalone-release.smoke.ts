#!/usr/bin/env bun

import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, readdir, realpath, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { TOML, file, spawn } from 'bun';
import * as v from 'valibot';
import packageJson from '#package' with { type: 'json' };
import {
  ANALYZERS,
  analyzerDirectory,
  analyzerExecutable,
} from '#system/native-tools/analyzers.js';
import { installedInventoryPath, INVENTORY_SHA256 } from '#system/native-tools/ui-inventory.js';
import { releasePlatform, standaloneArchiveName } from '#system/distribution/platform.js';
import {
  readJsonFile,
  readTextFile,
  writeJsonFile,
  writeTextFile,
} from '#system/process/files/files.js';
import { contentHash } from '#system/presets/parse-preset-manifest.js';
import { releaseChecksum } from '#system/scripts/install-local/download-release.js';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';
import { installPackageArchive } from '#system/scripts/install-local/install-package.js';
import { getOptionalEnv, setEnv } from '#system/gate/read-env/read-env.js';

const repo = resolve(import.meta.dir, '../../..');
const fixtures = join(import.meta.dir, '.quality-fixtures', 'standalone');
const archive = join(repo, 'artifacts', standaloneArchiveName(packageJson.version));
const workspace = await mkdtemp(join(tmpdir(), 'aqg standalone smoke '));
const home = join(workspace, 'home');
const project = join(workspace, 'project');
const prefix = join(workspace, "installed AQG's files");
const gateHome = join(home, '.agent-quality-gate');
const deniedBin = join(workspace, 'denied-bin');
const deniedLog = join(workspace, 'forbidden-commands.log');
const env: Record<string, string> = {
  PATH: `${deniedBin}:/usr/bin:/bin`,
  HOME: home,
  TMPDIR: join(workspace, 'tmp'),
  AGENT_QUALITY_GATE_HOME: gateHome,
  AQG_SMOKE_DENIED_LOG: deniedLog,
  LANG: 'en_US.UTF-8',
};
const profile = `(version 1)(allow default)(deny network*)(deny file-read* (subpath ${JSON.stringify(repo)}))(deny process-exec (literal ${JSON.stringify(await realpath(process.execPath))}))`;
const isolate = (command: readonly string[]) =>
  process.platform === 'darwin'
    ? ['/usr/bin/sandbox-exec', '-p', profile, ...command]
    : [...command];

async function invoke(
  command: string,
  args: readonly string[] = [],
  input?: object,
  online = false,
) {
  const argv = online ? [command, ...args] : isolate([command, ...args]);
  const child = spawn(argv, {
    cwd: project,
    env,
    stdin: input === undefined ? 'ignore' : new TextEncoder().encode(JSON.stringify(input)),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const timer = setTimeout(() => child.kill(), 60_000);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { stdout, stderr, exitCode };
  } finally {
    clearTimeout(timer);
  }
}

async function verify(
  fixture: string,
  expected: string | RegExp,
  exitCode: number,
  binary = join(prefix, 'aqg'),
) {
  await cp(join(fixtures, fixture), join(project, 'src', 'index.ts'));
  const result = await invoke(binary, ['verify']);
  assert.equal(result.exitCode, exitCode, JSON.stringify(result));
  assert.match(result.stdout, typeof expected === 'string' ? new RegExp(expected) : expected);
  assert.equal(result.stderr, '');
  console.log(`PASS verify ${fixture}`);
}

async function checkInventory() {
  const directory = join(workspace, 'unregistered UI project');
  await mkdir(directory, { recursive: true });
  await writeTextFile(
    join(directory, 'Save.tsx'),
    'export const Save = () => <button onClick={save}>Save</button>;\n',
  );
  const result = await invoke(join(prefix, 'aqg'), ['inventory', directory]);
  assert.equal(result.exitCode, 0, JSON.stringify(result));
  assert.equal(result.stderr, '');
  const row = v.object({
    file: v.string(),
    component: v.string(),
    interaction: v.string(),
    attribute: v.string(),
  });
  const report = v.parse(
    v.pipe(v.string(), v.parseJson(), v.object({ interactions: v.array(row) })),
    result.stdout,
  );
  assert.deepEqual(report.interactions, [
    { file: 'Save.tsx', component: 'button', interaction: 'click', attribute: 'onClick' },
  ]);
  console.log('PASS offline UI inventory in an unregistered directory');
}

async function checkInventoryRequirement() {
  const config = join(gateHome, 'config.yaml');
  const current = await readTextFile(config);
  await writeTextFile(config, current + '    uiInventory: true\n');
  await writeTextFile(
    join(project, 'src/Admin.jsx'),
    'export const Admin = () => <button hidden>Delete</button>;\n',
  );
  const result = await invoke(join(prefix, 'aqg'), ['audit', '--json']);
  assert.equal(result.exitCode, 1, JSON.stringify(result));
  assert.match(result.stdout, /missing-playwright-test/);
  const tag = result.stdout.match(/@aqg:[a-f0-9]{20}/u)?.[0];
  assert.ok(tag, result.stdout);
  await mkdir(join(project, 'tests/e2e'), { recursive: true });
  await writeTextFile(
    join(project, 'tests/e2e/access.pw.ts'),
    `import {test, expect} from '@playwright/test';
 test('reader ${tag}', async ({page})=>{await expect(page.getByRole('button')).toHaveCount(0);});`,
  );
  const linked = await invoke(join(prefix, 'aqg'), ['audit', '--json']);
  assert.ok(linked.exitCode === 0 || linked.exitCode === 1, JSON.stringify(linked));
  assert.doesNotMatch(linked.stdout, /missing-playwright-test/);
  await writeTextFile(config, current);
  console.log('PASS offline Playwright requirement and absence assertion');
}

async function installedStopHook(harness: string) {
  const entry = v.object({ command: v.string(), args: v.optional(v.array(v.string())) });
  const path = join(home, `.${harness}`, harness === 'claude' ? 'settings.json' : 'hooks.json');
  if (harness === 'cursor') {
    const document = await readJsonFile(
      path,
      v.object({ hooks: v.object({ stop: v.array(entry) }) }),
    );
    assert.equal(document.hooks.stop.length, 1);
    const hook = document.hooks.stop[0];
    assert.ok(hook);
    return hook;
  }
  const document = await readJsonFile(
    path,
    v.object({ hooks: v.object({ Stop: v.array(v.object({ hooks: v.array(entry) })) }) }),
  );
  const hooks = document.hooks.Stop.flatMap((group) => group.hooks);
  assert.equal(hooks.length, 1);
  const hook = hooks[0];
  assert.ok(hook);
  return hook;
}

try {
  assert.equal(
    contentHash(new Uint8Array(await file(archive).arrayBuffer())),
    releaseChecksum(
      await readTextFile(`${archive}.sha256`),
      standaloneArchiveName(packageJson.version),
    ),
  );
  const extracted = await runCapturedProcess({
    command: 'tar',
    args: ['-xzf', archive, '-C', workspace],
  });
  assert.equal(extracted.exitCode, 0, extracted.stderr);
  await mkdir(join(project, 'src'), { recursive: true });
  await mkdir(deniedBin);
  await mkdir(env.TMPDIR ?? join(workspace, 'tmp'));
  for (const name of ['bun', 'bunx', 'node', 'npm', 'npx', 'cargo', 'curl', 'wget', 'tar']) {
    const path = join(deniedBin, name);
    await cp(join(fixtures, 'deny-command.sh'), path);
    await chmod(path, 0o755);
  }
  for (const harness of ['codex', 'claude', 'cursor'])
    await mkdir(join(home, `.${harness}`), { recursive: true });
  for (const file of ['package.json', 'tsconfig.json'])
    await cp(join(fixtures, file), join(project, file));
  await writeJsonFile(join(home, '.claude.json'), {
    marker: 'preserve',
    mcpServers: { other: { command: 'echo' } },
  });
  const portable = join(workspace, 'portable binary');
  await mkdir(portable);
  const extractedBinary = join(portable, 'aqg');
  await cp(join(workspace, 'package', 'aqg'), extractedBinary);
  await rm(join(workspace, 'package'), { recursive: true });
  const coldStarts = await Promise.all([
    invoke(extractedBinary, ['--version']),
    invoke(extractedBinary, ['--version']),
  ]);
  for (const result of coldStarts) {
    assert.equal(result.exitCode, 0, JSON.stringify(result));
    assert.equal(result.stdout.trim(), packageJson.version);
    assert.equal(result.stderr, '');
  }
  const runtimeEntries = await readdir(join(gateHome, 'runtime'));
  assert.equal(runtimeEntries.length, 1);
  const runtime = join(gateHome, 'runtime', runtimeEntries[0] ?? '');
  for (const resource of ['.ready', 'dist/configs/global-config.yaml']) {
    await rm(join(runtime, resource));
    const starts = await Promise.all([
      invoke(extractedBinary, ['--version']),
      invoke(extractedBinary, ['--version']),
    ]);
    for (const result of starts) assert.equal(result.exitCode, 0, JSON.stringify(result));
    assert.equal(await file(join(runtime, resource)).exists(), true);
  }
  console.log('PASS concurrent offline starts and repair of a damaged runtime');
  await writeTextFile(
    join(gateHome, 'config.yaml'),
    `projects:\n  - root: ${JSON.stringify(project)}\n    entries:\n      - src/index.ts\n    presets:\n      layout:\n        testColocation:\n          policy: application\n`,
  );
  await verify('clean.ts', /aqg install/, 3, extractedBinary);
  const keep = join(project, 'occupied', 'keep.txt');
  await writeTextFile(keep, 'keep');
  for (const command of [
    ['extract', 'occupied'],
    ['install', '--prefix', 'occupied', '--codex', '--skip-presets'],
  ]) {
    const refused = await invoke(extractedBinary, command);
    assert.notEqual(refused.exitCode, 0);
    assert.match(refused.stderr, /Refusing to replace/);
    assert.equal(await readTextFile(keep), 'keep');
  }
  console.log('PASS install and extract preserve unrelated directories');
  const oldPrefix = join(project, 'old-aqg');
  const oldManifest = join(oldPrefix, 'package.json');
  await writeJsonFile(oldManifest, { name: 'agent-quality-gate', version: '2.0.0' });
  const original = await readTextFile(oldManifest);
  for (const command of [
    ['extract', oldPrefix],
    ['install', '--prefix', oldPrefix, '--codex'],
    ['install', '--prefix', oldPrefix, '--codex', '--wire-only'],
    ['install', '--version', '2.0.0', '--codex'],
  ]) {
    const refused = await invoke(extractedBinary, command);
    assert.notEqual(refused.exitCode, 0);
    assert.match(refused.stderr, /Incompatible AQG version 2\.0\.0/u);
    assert.equal(await readTextFile(oldManifest), original);
  }
  await rm(oldPrefix, { recursive: true });
  console.log('PASS incompatible releases are rejected before downloads or replacement');
  const installArgs = [
    'install',
    '--prefix',
    prefix,
    '--codex',
    '--claude',
    '--cursor',
    '--skip-presets',
  ];
  const hooksPath = join(home, '.codex/hooks.json');
  const malformed = '{"hooks":{"Stop":[],}}';
  await writeTextFile(hooksPath, malformed);
  const refused = await invoke(extractedBinary, installArgs);
  assert.notEqual(refused.exitCode, 0);
  assert.ok(refused.stderr.includes(hooksPath), refused.stderr);
  assert.equal(await readTextFile(hooksPath), malformed);
  assert.equal(await file(join(home, '.codex/config.toml')).exists(), false);
  assert.equal(await file(join(home, '.cursor/mcp.json')).exists(), false);
  await rm(hooksPath);
  const firstInstall = await invoke(extractedBinary, installArgs, undefined, true);
  assert.equal(firstInstall.exitCode, 0, JSON.stringify(firstInstall));
  const scanner = installedInventoryPath(gateHome);
  assert.equal(contentHash(await file(scanner).bytes()), INVENTORY_SHA256[releasePlatform()]);
  const metadata = await readJsonFile(
    join(prefix, 'standalone.json'),
    v.object({ presets: v.array(v.string()) }),
  );
  assert.deepEqual(
    metadata.presets.toSorted(),
    (await readdir(join(prefix, 'dist/presets'))).sort(),
  );
  const previousHome = getOptionalEnv('AGENT_QUALITY_GATE_HOME');
  try {
    setEnv('AGENT_QUALITY_GATE_HOME', gateHome);
    await installPackageArchive(join(workspace, 'archive install'), archive);
  } finally {
    setEnv('AGENT_QUALITY_GATE_HOME', previousHome);
  }
  for (const name of ANALYZERS) {
    const executable = analyzerExecutable(name, analyzerDirectory(name, gateHome));
    assert.ok(await file(executable).exists(), executable);
  }
  console.log('PASS platform archive installation with pinned analyzers');
  const installed = await invoke(extractedBinary, installArgs);
  assert.equal(installed.exitCode, 0, JSON.stringify(installed));
  console.log('PASS offline install and repeated harness wiring');
  const codexOnly = await invoke(extractedBinary, [
    'install',
    '--prefix',
    prefix,
    '--wire-only',
    '--codex',
  ]);
  assert.equal(codexOnly.exitCode, 0, JSON.stringify(codexOnly));
  assert.match(codexOnly.stdout, /Cursor MCP: .*aqg' mcp/u);
  assert.match(codexOnly.stdout, /Claude stop hook: .*aqg' stop-hook claude/u);
  for (const entry of await readdir(prefix)) {
    if (entry !== 'aqg') await rm(join(prefix, entry), { recursive: true, force: true });
  }
  await rm(join(gateHome, 'runtime'), { recursive: true });
  const version = await invoke(join(prefix, 'aqg'), ['--version']);
  assert.equal(version.exitCode, 0, JSON.stringify(version));
  assert.equal(version.stdout.trim(), packageJson.version);
  const claude = await readJsonFile(
    join(home, '.claude.json'),
    v.looseObject({ marker: v.string() }),
  );
  assert.equal(claude.marker, 'preserve');
  const codex = TOML.parse(await readTextFile(join(home, '.codex/config.toml')));
  const server = v.parse(
    v.object({
      mcp_servers: v.record(
        v.string(),
        v.object({ command: v.string(), args: v.array(v.string()) }),
      ),
    }),
    codex,
  ).mcp_servers['agent-quality-gate'];
  assert.equal(server?.command, join(prefix, 'aqg'));
  assert.deepEqual(server?.args, ['mcp']);
  await verify('clean.ts', /verify: ok/, 0);
  const launcher = analyzerExecutable('tsrs', analyzerDirectory('tsrs', gateHome)) + '-lint';
  await chmod(launcher, 0o644);
  try {
    const result = await invoke(join(prefix, 'aqg'), ['doctor', '--json']);
    assert.equal(result.exitCode, 3, JSON.stringify(result));
    assert.match(result.stdout, /aqg install/);
    await verify('clean.ts', /aqg install/, 3);
  } finally {
    await chmod(launcher, 0o755);
  }
  console.log('PASS doctor and verify detect a non-executable tsrs-lint');
  for (const args of [
    ['doctor'],
    ['audit'],
    ['report'],
    ['explain', 'aqg/no-production-test-substitution'],
  ]) {
    const result = await invoke(join(prefix, 'aqg'), [...args, '--json']);
    assert.equal(result.exitCode, 0, JSON.stringify(result));
    const data = v.parse(
      v.pipe(
        v.string(),
        v.parseJson(),
        v.object({
          status: v.string(),
          integrations: v.optional(v.array(v.string())),
          checks: v.optional(v.array(v.object({ name: v.string(), ok: v.boolean() }))),
        }),
      ),
      result.stdout,
    );
    assert.equal(data.status, 'passed');
    if (args[0] === 'doctor') {
      for (const name of ANALYZERS)
        assert.ok(data.checks?.some((check) => check.name === name && check.ok));
      for (const client of ['Claude', 'Codex', 'Cursor'])
        assert.ok(data.integrations?.includes(client + ' MCP found · Stop found'), result.stdout);
    }
  }
  await verify('debugger.ts', /no-debugger/, 1);
  await verify('type-error.ts', /TS2322/, 1);
  await verify('floating-promise.ts', /typescript\/no-floating-promises/, 1);
  await verify('plugin-error.ts', /aqg\/no-identity-aliases/, 1);
  await cp(join(fixtures, 'debugger.ts'), join(project, 'src/index.ts'));
  const argv = isolate([join(prefix, 'aqg'), 'mcp']);
  const transport = new StdioClientTransport({
    command: argv[0] ?? '',
    args: argv.slice(1),
    cwd: project,
    env,
    stderr: 'pipe',
  });
  const errors: string[] = [];
  transport.stderr?.on('data', (chunk) => errors.push(String(chunk)));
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
  console.log('PASS MCP initialize/list/call');
  for (const harness of ['codex', 'claude', 'cursor']) {
    const input =
      harness === 'cursor'
        ? { status: 'completed', workspace_roots: [project], loop_count: 0 }
        : {
            cwd: project,
            session_id: `smoke-${harness}`,
            transcript_path: join(project, 'missing.jsonl'),
            stop_hook_active: false,
          };
    const hook = await installedStopHook(harness);
    const result =
      hook.args === undefined
        ? await invoke('/bin/sh', ['-c', hook.command], input)
        : await invoke(hook.command, hook.args, input);
    assert.equal(result.exitCode, 0, JSON.stringify(result));
    assert.match(result.stdout, /no-debugger/);
  }
  console.log('PASS Codex, Claude and Cursor Stop hooks');
  await cp(join(fixtures, 'clean.ts'), join(project, 'src/index.ts'));
  for (const pkg of [...ANALYZERS, 'typescript', 'oxlint-tsgolint']) {
    assert.equal(
      await file(join(runtime, 'node_modules', pkg, 'package.json')).exists(),
      false,
      pkg,
    );
  }
  assert.equal(await file(join(runtime, 'tools/agent-ui-inventory')).exists(), false);
  // A standalone verification must use the embedded catalog even if the extracted JSON changes.
  await writeTextFile(join(runtime, 'dist/presets/baseline/manifest.json'), 'invalid JSON');
  for (const entry of ['gate-config.js', 'check.js']) {
    await writeTextFile(
      join(runtime, 'dist/presets/layout', entry),
      'throw new Error("unexpected import")',
    );
  }
  await verify('plugin-error.ts', /aqg\/no-identity-aliases/, 1);
  await cp(join(fixtures, 'clean.ts'), join(project, 'src/index.ts'));
  console.log('PASS embedded baseline manifest and layout modules');
  await checkInventory();
  await checkInventoryRequirement();
  const moved = join(workspace, 'external inventory');
  await rename(scanner, moved);
  const missing = await invoke(join(prefix, 'aqg'), ['inventory']);
  assert.equal(missing.exitCode, 1, JSON.stringify(missing));
  assert.match(missing.stderr, /aqg install/);
  const configPath = join(gateHome, 'config.yaml');
  const currentConfig = await readTextFile(configPath);
  await writeTextFile(configPath, currentConfig + '    uiInventory: true\n');
  await cp(join(fixtures, 'debugger.ts'), join(project, 'src/index.ts'));
  const blocked = await invoke(join(prefix, 'aqg'), ['audit', '--json']);
  await cp(join(fixtures, 'clean.ts'), join(project, 'src/index.ts'));
  assert.equal(blocked.exitCode, 3, JSON.stringify(blocked));
  assert.match(blocked.stdout, /unavailable/);
  assert.match(blocked.stdout, /no-debugger/);
  const internalLog = await readTextFile(join(gateHome, 'aqg-internal-failure.log'));
  assert.match(internalLog, /AQG_UI_INVENTORY_PATH/);
  assert.equal(await file(join(project, '.aqg/aqg-internal-failure.log')).exists(), false);
  const stop = await invoke(join(prefix, 'aqg'), ['stop-hook', 'codex'], {
    cwd: project,
    session_id: 'smoke-unavailable',
    transcript_path: join(project, 'missing.jsonl'),
    stop_hook_active: false,
  });
  assert.match(stop.stdout, /verify: unavailable/);
  const doctor = await invoke(join(prefix, 'aqg'), ['doctor']);
  assert.equal(doctor.exitCode, 3, JSON.stringify(doctor));
  assert.match(doctor.stdout, /agent-ui-inventory unavailable/);
  assert.match(doctor.stdout, /aqg install/);
  for (const { stdout, stderr } of [missing, blocked, doctor, stop]) {
    assert.equal((stdout + stderr).includes(gateHome), false);
    assert.doesNotMatch(stdout + stderr, /AQG_UI_INVENTORY_PATH/);
  }
  await writeTextFile(configPath, currentConfig);
  env.AQG_UI_INVENTORY_PATH = moved;
  await checkInventory();
  assert.equal(
    await file(deniedLog).exists(),
    false,
    await file(deniedLog)
      .text()
      .catch(() => ''),
  );
  console.log('PASS managed scanner, explicit override and no external runtimes or installers');
} finally {
  await rm(workspace, { recursive: true, force: true });
}
