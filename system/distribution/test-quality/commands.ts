import { InvalidArgumentError, Option, type Command } from 'commander';
import { runCost } from './cost.js';
import { runMutations } from './mutations.js';

function positiveInteger(value: string) {
  if (!/^[1-9]\d*$/u.test(value) || !Number.isSafeInteger(Number(value)))
    throw new InvalidArgumentError('Expected a positive integer.');
  return Number(value);
}

export function addTestQuality(program: Command) {
  const quality = program
    .command('test-quality')
    .description('Measure test cost and review redundant tests');
  quality
    .command('run [paths...]')
    .description('Run tests and compare observed operations with a cost budget')
    .addOption(new Option('--runner <name>').choices(['bun', 'vitest']).makeOptionMandatory())
    .addOption(
      new Option('--suite <name>').choices(['unit', 'integration', 'release']).default('unit'),
    )
    .option('--baseline <file>', 'Compare against a previous JSON report')
    .option('--report-only', 'Report budget overruns without failing')
    .option('--json', 'Write a machine-readable report')
    .action(runCost);
  quality
    .command('mutations [sources...]')
    .description('Run Fallow on selected sources and review overlapping tests')
    .addOption(
      new Option('--test <target...>', 'Select test files or file::name IDs').conflicts('base'),
    )
    .option('--base <ref>', 'Target test files changed against this Git ref')
    .addOption(
      new Option('--plan', 'List numbered test batches without running tests').conflicts('batch'),
    )
    .option('--batch <number>', 'Run only this batch, starting at 1', positiveInteger)
    .option(
      '--batch-size <count>',
      'Targets per batch with --plan or --batch (default 1)',
      positiveInteger,
    )
    .option('--budget <duration>', 'Fallow time budget', '60s')
    .option('--allow-dirty', 'Allow a dirty working tree')
    .option('--json', 'Write a machine-readable report')
    .action(runMutations);
}
