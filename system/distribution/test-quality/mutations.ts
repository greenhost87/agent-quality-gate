import * as v from 'valibot';
import { fallowExecutablePath } from '#system/gate/run/verify-tool-run.js';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';

const strings = v.array(v.string());
const status = v.object({ status: v.string(), reasons: strings });
const reportSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    kind: v.literal('mutation'),
    completion: status,
    runner: v.optional(v.object({ name: v.string() })),
    summary: v.object({ counts: v.record(v.string(), v.number()) }),
    kill_matrix: v.object({
      ...status.entries,
      candidates: strings,
      tests: v.array(v.object({ test_id: v.string(), kills: strings, unique_kills: strings })),
    }),
    mutants: v.array(v.object({ mutant_id: v.string(), killing_tests: strings })),
  }),
);

type MutationOptions = {
  test?: string[];
  base?: string;
  plan?: boolean;
  batch?: number;
  batchSize?: number;
  allowDirty?: boolean;
  json?: boolean;
  budget: string;
};

async function changedTests(base: string) {
  const result = await runCapturedProcess({
    command: 'git',
    args: [
      'diff',
      '--relative',
      '--name-only',
      '-z',
      '--diff-filter=ACMR',
      '--end-of-options',
      base,
      '--',
    ],
    cwd: process.cwd(),
  });
  if (result.exitCode !== 0) throw new Error('Cannot read the Git diff for the selected base.');
  const added = await runCapturedProcess({
    command: 'git',
    args: ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'],
    cwd: process.cwd(),
  });
  if (added.exitCode !== 0) throw new Error('Cannot list new test files.');
  return (result.stdout + added.stdout)
    .split('\0')
    .filter(
      (file) =>
        /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file) &&
        !/(?:^|\/)(?:\.quality-fixtures|fixtures)\//u.test(file),
    );
}

// Never recommend removing the last observed detector, even when two candidates cover each other.
export function reviewMatrix(text: string) {
  const report = v.parse(reportSchema, text);
  const matrix = report.kill_matrix;
  if (report.completion.status !== 'complete' || matrix.status !== 'complete') {
    throw new Error(
      'Incomplete mutation analysis. Narrow the source paths or select one test with --test. ' +
        [...report.completion.reasons, ...matrix.reasons].join(', '),
    );
  }
  const runner = report.runner?.name;
  if (runner !== 'bun-test' && runner !== 'vitest')
    throw new Error('Expected Bun or Vitest and at least one testable source.');
  if (!matrix.tests.length)
    throw new Error('No tests in the mutation matrix. Check source and test selection.');
  return {
    runner,
    counts: report.summary.counts,
    tests: matrix.tests.length,
    candidates: matrix.candidates.length,
    review: selectCandidates(report),
  };
}

function selectCandidates(report: v.InferOutput<typeof reportSchema>) {
  const matrix = report.kill_matrix;
  const detectors = new Map(report.mutants.map((m) => [m.mutant_id, new Set(m.killing_tests)]));
  const candidates = new Set(matrix.candidates);
  const review = [];
  const keep = new Set<string>();
  for (const test of matrix.tests) {
    if (
      keep.has(test.test_id) ||
      !candidates.has(test.test_id) ||
      !test.kills.length ||
      test.unique_kills.length
    )
      continue;
    const witnesses = otherDetectors(test.test_id, test.kills, detectors);
    if (!witnesses) continue;
    for (const name of witnesses) keep.add(name);
    for (const id of test.kills) detectors.get(id)?.delete(test.test_id);
    review.push({
      test: test.test_id,
      detected: test.kills.length,
      alsoDetectedBy: [...witnesses],
    });
  }
  return review;
}

function otherDetectors(target: string, kills: string[], detectors: Map<string, Set<string>>) {
  const witnesses = new Set<string>();
  for (const id of kills) {
    const names = detectors.get(id);
    if (!names?.has(target)) return undefined;
    const other = [...names].find((name) => name !== target);
    if (!other) return undefined;
    witnesses.add(other);
  }
  return witnesses;
}

function matrixArgs(targets: string[], options: MutationOptions) {
  return [
    '--time-budget',
    options.budget,
    '--concurrency',
    '2',
    ...(options.allowDirty ? ['--allow-dirty'] : []),
    ...(targets.length
      ? targets.flatMap((file) => ['--kill-matrix-for', file.replace(/^\.\//u, '')])
      : ['--kill-matrix']),
  ];
}

async function fallowMutation(sources: string[], flags: string[]) {
  const result = await runCapturedProcess({
    command: fallowExecutablePath(),
    args: ['mutation', '--format', 'json', ...flags, ...(sources.length ? sources : ['--all'])],
    cwd: process.cwd(),
  });
  if (result.error) throw result.error;
  if (result.exitCode !== 0) {
    const error = v.safeParse(
      v.pipe(v.string(), v.parseJson(), v.object({ message: v.string() })),
      result.stdout,
    );
    throw new Error(
      error.success
        ? error.output.message
        : 'Fallow mutation failed. Check the runner and working tree.',
    );
  }
  return result.stdout;
}

const planSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ kind: v.literal('mutation-plan'), test_files: strings }),
);

export function mutationBatches(targets: string[], size: number) {
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('Expected a positive batch size.');
  const sorted = [...new Set(targets.map((target) => target.replace(/^\.\//u, '')))].sort();
  if (!sorted.length)
    throw new Error('No test files in the mutation plan. Check the source paths.');
  const batches = [];
  for (let i = 0; i < sorted.length; i += size)
    batches.push({ number: batches.length + 1, targets: sorted.slice(i, i + size) });
  return batches;
}

async function selectBatch(sources: string[], targets: string[], options: MutationOptions) {
  const files = targets.length
    ? targets
    : v.parse(planSchema, await fallowMutation(sources, ['--plan'])).test_files;
  const batches = mutationBatches(files, options.batchSize ?? 1);
  if (options.plan) {
    const lines = batches.map(
      (item) => '--batch ' + String(item.number) + '  ' + item.targets.join(', '),
    );
    process.stdout.write(
      options.json ? JSON.stringify({ batches }) + '\n' : lines.join('\n') + '\n',
    );
    return undefined;
  }
  const batch = batches[(options.batch ?? 1) - 1];
  if (!batch) throw new Error('Select a batch between 1 and ' + String(batches.length) + '.');
  if (!options.json)
    process.stderr.write(
      'Batch ' +
        String(batch.number) +
        '/' +
        String(batches.length) +
        '  ' +
        batch.targets.join(', ') +
        '\n',
    );
  return { ...batch, total: batches.length };
}

async function selectTargets(sources: string[], options: MutationOptions) {
  if (options.batchSize && !options.plan && !options.batch)
    throw new Error('Use --batch-size with --plan or --batch.');
  const targets = options.base ? await changedTests(options.base) : (options.test ?? []);
  if (options.base && !targets.length) {
    process.stdout.write(
      options.json ? '{"skipped":"no changed tests"}\n' : 'No changed test files.\n',
    );
    return undefined;
  }
  if (!sources.length && !targets.length) throw new Error('Select source paths, --test or --base.');
  if (sources.some((path) => path.startsWith('-')))
    throw new Error('Use ./ before a source path starting with a dash.');
  if (!options.plan && !options.batch) return { targets, batch: undefined };
  const batch = await selectBatch(sources, targets, options);
  return batch ? { targets: batch.targets, batch } : undefined;
}

export async function runMutations(sources: string[], options: MutationOptions) {
  const selection = await selectTargets(sources, options);
  if (!selection) return;
  const { targets, batch } = selection;
  const flags = matrixArgs(targets, options);
  const report = { ...reviewMatrix(await fallowMutation(sources, flags)), batch };
  const lines = [
    report.runner +
      ' · ' +
      String(report.tests) +
      ' tests in matrix · ' +
      String(report.candidates) +
      ' candidates',
    ...report.review.map(
      (item) =>
        'Review ' +
        item.test +
        ' (' +
        String(item.detected) +
        ' mutations)\n  Also detected by ' +
        item.alsoDetectedBy.join(', '),
    ),
    'Advisory only. Check the contract and rerun after each removal.',
    ...(batch && batch.number < batch.total
      ? ['Next batch: --batch ' + String(batch.number + 1)]
      : []),
  ];
  process.stdout.write(options.json ? JSON.stringify(report) + '\n' : lines.join('\n') + '\n');
}
