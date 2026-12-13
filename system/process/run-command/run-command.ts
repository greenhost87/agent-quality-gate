import { file, spawn, spawnSync } from 'bun';

import { createEnv } from '#system/gate/read-env/read-env.js';
import type { ProcessEnv } from '#system/gate/read-env/read-env.js';

function failureResult(error: Error): CapturedProcessResult {
  return {
    exitCode: 1,
    stdout: '',
    stderr: '',
    error,
  };
}

function killProcessTree(pid: number): void {
  spawnSync({
    cmd: ['pkill', '-KILL', '-P', String(pid)],
    stdout: 'ignore',
    stderr: 'ignore',
  });
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // already exited
  }
}

async function waitForProcessExit(
  pid: number,
  exited: Promise<number>,
  timeoutMs: number | undefined,
): Promise<number | 'timeout'> {
  if (timeoutMs === undefined) {
    return exited;
  }
  const timeoutHit = Promise.withResolvers<'timeout'>();
  const timer = setTimeout(() => {
    killProcessTree(pid);
    timeoutHit.resolve('timeout');
  }, timeoutMs);
  try {
    return await Promise.race([exited, timeoutHit.promise]);
  } finally {
    clearTimeout(timer);
  }
}

function processResult(exitCode: number, stdout: string, stderr: string): CapturedProcessResult {
  return { exitCode, stdout, stderr, error: undefined };
}

function spawnOptions(options: CapturedProcessOptions, inherit: boolean) {
  const output: 'inherit' | 'pipe' = inherit ? 'inherit' : 'pipe';
  return {
    cmd: [options.command, ...(options.args ?? [])],
    cwd: options.cwd,
    env: createEnv(options.environment ?? {}),
    stdin: options.stdin ?? (inherit ? 'inherit' : 'ignore'),
    stdout: output,
    stderr: output,
  };
}

interface AsyncProcessOptions extends CapturedProcessOptions {
  stdoutPath?: string;
}

export async function runCapturedProcess(
  options: AsyncProcessOptions,
): Promise<CapturedProcessResult> {
  try {
    const inherit = options.inheritOutput === true;
    const config = spawnOptions(options, inherit);
    const output = options.stdoutPath === undefined ? undefined : file(options.stdoutPath);
    const child = spawn({ ...config, stdout: output ?? config.stdout });
    const [piped, stderr, outcome] = await Promise.all([
      child.stdout instanceof ReadableStream ? new Response(child.stdout).text() : '',
      inherit ? '' : new Response(child.stderr).text(),
      waitForProcessExit(child.pid, child.exited, options.timeoutMs),
    ]);
    if (outcome === 'timeout') await child.exited;
    const stdout = output ? await output.text() : piped;
    if (outcome !== 'timeout') return processResult(outcome, stdout, stderr);
    const timeoutLine =
      options.timeoutMessage ?? `command exceeded ${String(options.timeoutMs)}ms and was killed`;
    return processResult(1, stdout, `${timeoutLine}\n${stderr}`);
  } catch (error) {
    return failureResult(error instanceof Error ? error : new Error(String(error)));
  }
}

export function runCapturedProcessSync(options: CapturedProcessOptions): CapturedProcessResult {
  try {
    const inherit = options.inheritOutput === true;
    const result = spawnSync(spawnOptions(options, inherit));
    return processResult(
      result.exitCode,
      inherit ? '' : (result.stdout?.toString() ?? ''),
      inherit ? '' : (result.stderr?.toString() ?? ''),
    );
  } catch (error) {
    return failureResult(error instanceof Error ? error : new Error(String(error)));
  }
}

export type CapturedProcessResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  error: Error | undefined;
};

export type CapturedProcessOptions = {
  command: string;
  args?: readonly string[];
  cwd?: string;
  environment?: ProcessEnv;
  stdin?: 'ignore' | 'inherit';
  inheritOutput?: boolean;
  timeoutMs?: number;
  timeoutMessage?: string;
};
