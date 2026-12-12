import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import * as v from 'valibot';
import { runCapturedProcess } from '#system/process/run-command/run-command.js';
import { standalonePackageRoot } from '../standalone-runtime.js';

const count = v.pipe(v.number(), v.integer(), v.minValue(0));
const metrics = v.object({
  processes: count,
  installs: count,
  writes: count,
  filePaths: count,
  directories: count,
  network: count,
  containers: count,
});
const keys = v.keyof(metrics).options;
const sample = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    id: v.string(),
    ...metrics.entries,
    tools: v.record(v.string(), count),
  }),
);
const baseline = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    runner: v.string(),
    suite: v.string(),
    paths: v.array(v.string()),
    counts: metrics,
  }),
);

type CostOptions = {
  runner: string;
  suite: string;
  baseline?: string;
  json?: boolean;
  reportOnly?: boolean;
};

function totals(text: string) {
  const latest = new Map<string, v.InferOutput<typeof sample>>();
  for (const line of text.trim().split('\n')) {
    const row = v.parse(sample, line);
    latest.set(row.id, row);
  }
  const counts = {
    processes: 0,
    installs: 0,
    writes: 0,
    filePaths: 0,
    directories: 0,
    network: 0,
    containers: 0,
  };
  const tools = new Map<string, number>();
  for (const row of latest.values()) {
    for (const key of keys) counts[key] += row[key];
    for (const [tool, n] of Object.entries(row.tools)) tools.set(tool, (tools.get(tool) ?? 0) + n);
  }
  return { counts, tools: Object.fromEntries(tools) };
}

async function limits(options: CostOptions, paths: string[]) {
  if (!options.baseline) return undefined;
  const previous = v.parse(baseline, await readFile(options.baseline, 'utf8'));
  if (previous.runner !== options.runner || previous.suite !== options.suite)
    throw new Error('Use a baseline from the same runner and suite.');
  if (paths.length !== previous.paths.length || paths.some((path, i) => path !== previous.paths[i]))
    throw new Error('Use a baseline for the same test selection.');
  return previous.counts;
}

function invocation(runner: string, paths: string[], preload: string, cwd: string) {
  if (runner === 'bun') return { command: 'bun', args: ['test', '--preload', preload, ...paths] };
  const require = createRequire(join(cwd, 'package.json'));
  const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
  return {
    command: 'node',
    args: [vitest, 'run', '--execArgv=--import=' + pathToFileURL(preload).href, ...paths],
  };
}

export async function profileTests(paths: string[], runner: string, cwd = process.cwd()) {
  const dir = await mkdtemp(join(tmpdir(), 'aqg-test-cost-'));
  const log = join(dir, 'samples');
  try {
    const root = standalonePackageRoot();
    const preload = join(dir, 'preload.mjs');
    await copyFile(
      root ? join(root, 'dist', 'test-quality-preload.mjs') : join(import.meta.dir, 'preload.mjs'),
      preload,
    );
    const cmd = invocation(runner, paths, preload, cwd);
    const result = await runCapturedProcess({ ...cmd, cwd });
    if (result.error) throw result.error;
    if (result.exitCode !== 0) {
      process.stderr.write(result.stdout + result.stderr);
      throw new Error('Test runner failed. No cost comparison is available.');
    }
    const data = await readFile(log, 'utf8').catch(() => '');
    if (!data) throw new Error('No test worker loaded the AQG instrumentation.');
    return totals(data);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function runCost(paths: string[], options: CostOptions) {
  const previous = await limits(options, paths);
  const { runner, suite } = options;
  const { counts, tools } = await profileTests(paths, runner);
  const findings: string[] = [];
  for (const key of keys) {
    const restricted =
      suite === 'unit' ||
      (suite === 'integration' && key === 'installs') ||
      (suite === 'release' && key === 'containers');
    const limit = previous?.[key] ?? (restricted ? 0 : undefined);
    if (limit !== undefined && counts[key] > limit)
      findings.push(key + ' ' + String(counts[key]) + ' > ' + String(limit));
  }
  const report = { runner, suite, paths, counts, tools, findings };
  process.stdout.write(
    options.json
      ? JSON.stringify(report) + '\n'
      : [runner + ' ' + suite, JSON.stringify(counts), JSON.stringify(tools), ...findings].join(
          '\n',
        ) + '\n',
  );
  if (findings.length && !options.reportOnly) process.exitCode = 1;
}
