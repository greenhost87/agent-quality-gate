import { describe, expect, it } from 'bun:test';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.ts';

import {
  runCapturedProcess,
  runCapturedProcessSync,
} from '#system/process/run-command/run-command.ts';

it('provides a regular file for Oxlint stdout and reads it on a lint failure', async () => {
  const result = await runNodeProcess({
    name: 'oxlint',
    args: [
      '-e',
      'import {fstatSync} from "node:fs"; console.log(fstatSync(1).isFile()); process.exitCode = 1',
    ],
    failurePrefix: 'failed to start ',
  });
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe('true\n');
});

describe('runCapturedProcess timeout', () => {
  it('kills a hung process and returns the timeout message', async () => {
    const result = await runCapturedProcess({
      command: 'sleep',
      args: ['30'],
      timeoutMs: 200,
      timeoutMessage: 'timed out',
    });
    expect(result.exitCode).toBe(1);
    expect(result.error).toBeUndefined();
    expect(result.stderr).toContain('timed out');
  }, 5000);

  it('keeps the timeout when Oxlint writes to a file', async () => {
    const result = await runNodeProcess({
      name: 'oxlint',
      args: ['-e', 'setInterval(() => {}, 1_000)'],
      failurePrefix: 'failed to start ',
      timeoutMs: 200,
      timeoutMessage: 'Oxlint timed out',
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Oxlint timed out');
  });

  it('kills a hung process when output is inherited', async () => {
    const result = await runCapturedProcess({
      command: 'bun',
      args: ['-e', 'setInterval(() => {}, 1_000)'],
      inheritOutput: true,
      timeoutMs: 50,
      timeoutMessage: 'inherited command timed out',
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('inherited command timed out');
  });
});

describe('runCapturedProcessSync inheritOutput', () => {
  it('streams child stdout to the parent and returns empty captured buffers', () => {
    const result = runCapturedProcessSync({
      command: 'bun',
      args: ['-e', 'process.stdout.write("inherit-ok\\n")'],
      inheritOutput: true,
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
    expect(result.error).toBeUndefined();
  });
});
