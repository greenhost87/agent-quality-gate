#!/usr/bin/env bun

import { prepareStandaloneRuntime } from './unpack-runtime.js';
import { logInternalFailure } from '../gate/quality-gate-run/private-errors.js';
import { reportCommandError } from '../process/command/command.js';

try {
  await prepareStandaloneRuntime();
  await import('./cli.js');
} catch (error) {
  await logInternalFailure(error instanceof Error ? error : String(error));
  reportCommandError('aqg', 'Cannot start AQG. Ask the owner to check the installation.');
  process.exitCode = 1;
}
