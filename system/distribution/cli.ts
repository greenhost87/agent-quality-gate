#!/usr/bin/env bun

import {
  containsPrivatePath,
  logInternalFailure,
} from '../gate/quality-gate-run/private-errors.js';
import { readInventory } from '../gate/run/ui-inventory/inventory.js';
import packageJson from '#package' with { type: 'json' };
import { CommanderError } from 'commander';
import { createCli, reportCommandError } from '../process/command/command.js';
import { verifyCli, output } from './verify-cli.js';
import { initialize } from './init.js';
import { inspectProject } from './doctor.js';
import { addTestQuality } from './test-quality/commands.js';
import { explain } from './explain.js';
import { runStdioServer } from '#adapters/mcp/stdio-server.js';
import { runSessionStopHook } from '#adapters/hooks/session-stop-hook.js';
import { handleCursorStop, parseCursorStopInput } from '#adapters/cursor/stop-hook.js';
import { runStdinJsonHook } from '#adapters/hooks/stdin-json-hook.js';
import { runInstall } from '../scripts/install-local/install-local.js';
import { standalonePackageRoot } from './standalone-runtime.js';
import { installBundledPackage } from '../scripts/install-local/install-package.js';

type CliOptions = { json?: boolean; newOnly?: boolean; last?: string };
const program = createCli('aqg')
  .description('Agent Quality Gate')
  .version(packageJson.version)
  .enablePositionalOptions()
  .configureOutput({
    writeOut: (text) => {
      process.stdout.write(text);
    },
  });
addTestQuality(program);
program
  .command('inventory [directory]')
  .description('List static JSX interactions as JSON')
  .action(async (directory: string = '.') => {
    const result = await readInventory(directory);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  });
program
  .command('verify')
  .description('Verify the configured project in the current directory')
  .option('--json', 'Write structured results')
  .option('--cwd <path>', 'Select the workspace to verify')
  .option('--new-only', 'Compare all findings with the owner snapshot')
  .action(async (options: CliOptions) => verifyCli(options));
program
  .command('init')
  .description('Register this project and verify it')
  .option('--entry <paths...>')
  .option('--yes')
  .option('--dry-run')
  .action(initialize);
program
  .command('doctor')
  .description('Check project configuration and tools')
  .option('--json')
  .action(async (options: CliOptions) => inspectProject(options.json === true));
program
  .command('report')
  .description('Summarize local project history')
  .option('--last <days>', 'Time window', '7d')
  .option('--json')
  .action(async (options: CliOptions) => inspectProject(options.json === true, options.last));
program
  .command('explain <rule>')
  .description('Show the provider and guidance for a rule')
  .option('--json')
  .action(async (rule: string, options: { json?: boolean }) =>
    explain(rule, options.json === true),
  );
program
  .command('audit')
  .description('Collect all diagnostic groups')
  .option('--cwd <path>', 'Select the workspace to audit')
  .option('--json')
  .action(async (options: CliOptions) => verifyCli(options, 'audit'));
program
  .command('debt')
  .description('Manage project debt')
  .command('snapshot')
  .description('Record current findings after confirmation')
  .action(async () => verifyCli({}, 'snapshot'));
program.command('mcp').description('Run the stdio MCP server').action(runStdioServer);
program
  .command('extract')
  .description('Extract this distribution for Pi or library consumers')
  .argument('<directory>')
  .action(async (directory: string) => {
    const root = standalonePackageRoot();
    if (root === undefined) throw new Error('extract requires a compiled AQG executable');
    await installBundledPackage(directory, root);
  });
program
  .command('stop-hook')
  .argument('<harness>', 'cursor, claude, or codex')
  .action(async (harness: string) => {
    if (harness === 'cursor') {
      await runStdinJsonHook(parseCursorStopInput, handleCursorStop);
    } else if (harness === 'claude' || harness === 'codex') {
      await runSessionStopHook([harness]);
    } else {
      throw new Error(`unknown harness ${harness}`);
    }
  });
program
  .command('install')
  .description('Install this distribution and connect agent integrations')
  .helpOption(false)
  .passThroughOptions()
  .allowUnknownOption()
  .allowExcessArguments()
  .action(async () => {
    await runInstall(process.argv.slice(3));
  });

try {
  await program.parseAsync(process.argv);
} catch (error) {
  if (!(
    error instanceof CommanderError &&
    (error.code === 'commander.helpDisplayed' || error.code === 'commander.version')
  )) {
    let message = error instanceof Error ? error.message : String(error);
    if (process.argv[2] === 'inventory' || containsPrivatePath(message)) {
      await logInternalFailure(error instanceof Error ? error : String(error));
      message =
        process.argv[2] === 'inventory'
          ? 'UI inventory unavailable. Check the directory and run `aqg install` if needed.'
          : 'AQG command failed. Ask the owner to check the installation.';
    }
    if (process.argv.includes('--json')) output(true, 3, message);
    else {
      reportCommandError('aqg', message);
      process.exitCode = 1;
    }
  }
}
