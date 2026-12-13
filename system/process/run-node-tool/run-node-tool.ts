import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bunToolEnvironment } from '#system/distribution/standalone-runtime.js';

import type {
  NodeProcessRunOptions,
  NodeProcessToFileOptions,
  ToolRunResult,
} from '#system/gate/run/execute-verify.js';
import { runCapturedProcess } from '../run-command/run-command.js';

export async function runNodeProcess(options: NodeProcessRunOptions): Promise<ToolRunResult> {
  if (options.name !== 'oxlint' || options.runtime === 'native') return captureTool(options);
  // Bun can leave stdout non-blocking. Oxlint then loses the tail of large JSON writes to a pipe.
  const directory = await mkdtemp(join(tmpdir(), 'aqg-oxlint-'));
  try {
    return await captureTool(options, join(directory, 'stdout.json'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function runNodeProcessToFile(
  options: NodeProcessToFileOptions,
): Promise<ToolRunResult> {
  await mkdir(dirname(options.outputPath), { recursive: true });
  return captureTool(options, options.outputPath);
}

async function captureTool(
  options: NodeProcessRunOptions,
  stdoutPath?: string,
): Promise<ToolRunResult> {
  const result = await runCapturedProcess({
    stdoutPath,
    command: options.runtime === 'native' ? (options.args[0] ?? '') : process.execPath,
    args: options.runtime === 'native' ? options.args.slice(1) : options.args,
    cwd: options.cwd,
    environment:
      options.runtime === 'native' ? options.environment : bunToolEnvironment(options.environment),
    timeoutMs: options.timeoutMs,
    timeoutMessage: options.timeoutMessage,
  });
  if (result.error !== undefined) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: `${options.failurePrefix}${options.name}: ${result.error.message}\n`,
    };
  }
  return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
}
