// Runs inside each Bun test process or Vitest worker. Never record arguments or file contents.
import fs from 'node:fs';
import promises from 'node:fs/promises';
import childProcess from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';

const bunRuntime = Object.hasOwn(globalThis, 'Bun');
const log = new URL('./samples', import.meta.url);
const write = fs.writeSync;
const descriptor = fs.openSync(log, 'a');
const counts = { processes: 0, installs: 0, writes: 0, directories: 0, network: 0, containers: 0 };
const files = new Set();
const tools = new Map();
let nested = false;
let queued = false;
const id = crypto.randomUUID();
function record() {
  queued = false;
  write(
    descriptor,
    JSON.stringify({ id, ...counts, filePaths: files.size, tools: Object.fromEntries(tools) }) +
      '\n',
  );
}

function processCall(args) {
  const [first, second] = args;
  const cmd = first?.cmd ?? first;
  const parts = [cmd, second].flat().filter((value) => typeof value === 'string');
  const words = parts.join(' ');
  const program = basename(String(parts[0]).split(/\s/u)[0]);
  const script = basename(parts[1] ?? '');
  const tool =
    /^(?:bun|node)$/u.test(program) && /^(?:oxlint|fallow)$/u.test(script) ? script : program;
  const name = /^[\w.-]{1,60}$/u.test(tool) ? tool : 'other';
  tools.set(name, (tools.get(name) ?? 0) + 1);
  if (
    /(?:^|[\s;&|])(?:[^\s]*\/)?(?:bun|npm|pnpm|yarn)\s+(?:add|i|install|ci)(?:[\s;&|]|$)/u.test(
      words,
    )
  )
    counts.installs++;
  if (/(?:^|[\s/])(?:docker|podman)\s+(?:run|create|start|compose\s+up)\b/u.test(words))
    counts.containers++;
}

function wrap(api, methods, metric) {
  for (const key of methods) {
    const original = api[key];
    if (typeof original !== 'function') continue;
    api[key] = new Proxy(original, {
      apply(target, receiver, args) {
        if (nested) return Reflect.apply(target, receiver, args);
        nested = true;
        try {
          if (!queued) {
            queued = true;
            queueMicrotask(record);
          }
          counts[metric]++;
          if (metric === 'processes') processCall(args);
          if (metric === 'writes') {
            const path =
              key.startsWith('copyFile') || key === 'cp' || key === 'cpSync' ? args[1] : args[0];
            if (typeof path === 'string') files.add(path);
          }
          return Reflect.apply(target, receiver, args);
        } finally {
          nested = false;
        }
      },
    });
  }
}

{
  const writes = ['writeFile', 'appendFile', 'copyFile', 'cp'];
  const dirs = ['mkdir', 'mkdtemp'];
  wrap(fs, [...writes, ...writes.map((key) => key + 'Sync'), 'createWriteStream'], 'writes');
  wrap(promises, writes, 'writes');
  wrap(fs, [...dirs, ...dirs.map((key) => key + 'Sync')], 'directories');
  wrap(promises, dirs, 'directories');
  wrap(
    childProcess,
    ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'],
    'processes',
  );
  wrap(globalThis, ['fetch'], 'network');
  for (const api of [http, https]) wrap(api, ['request', 'get'], 'network');
  wrap(net, ['connect', 'createConnection'], 'network');
  if (bunRuntime) {
    wrap(globalThis.Bun, ['spawn', 'spawnSync'], 'processes');
    wrap(globalThis.Bun, ['write'], 'writes');
    wrap(globalThis.Bun, ['connect'], 'network');
  }
  syncBuiltinESMExports();
  record();
}

// Bun does not sync named ESM imports when the default builtin export changes.
// Publish the instrumented builtin exports. Each proxy still calls the original API.
if (bunRuntime) {
  const { mock } = createRequire(import.meta.url)('bun:test');
  const modules = { fs, 'fs/promises': promises, child_process: childProcess, http, https, net };
  for (const [name, api] of Object.entries(modules)) {
    mock.module('node:' + name, () => ({ ...api, default: api }));
  }
}
