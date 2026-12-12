import { existsSync, readFileSync, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import * as v from 'valibot';
import { verifyRunStatsPath } from '../gate/run-stats/verify-run-stats.js';
import { output } from './verify-cli.js';
import { QUALITY_GATE_FOLLOW_UP_BUDGET } from '../config/tuning/tuning.js';

const RecordSchema = v.object({
  path: v.string(),
  t: v.number(),
  ms: v.number(),
  r: v.picklist([-1, 0, 1]),
  rules: v.optional(v.array(v.string())),
  session: v.optional(v.string()),
});
function parseLine(line: string) {
  try {
    return [v.parse(v.pipe(v.string(), v.parseJson(), RecordSchema), line)];
  } catch {
    return [];
  }
}
// The log is append-only. Keep partial UTF-8 lines as bytes between reads.
export function latestRun(root: string) {
  const path = verifyRunStatsPath();
  if (!existsSync(path)) return undefined;
  const fd = openSync(path, 'r');
  try {
    let end = fstatSync(fd).size;
    let tail: Buffer = Buffer.alloc(0);
    while (end > 0) {
      const size = Math.min(end, 16384);
      end -= size;
      const chunk = Buffer.alloc(size);
      const count = readSync(fd, chunk, 0, size, end);
      const bytes = Buffer.concat([chunk.subarray(0, count), tail]);
      let stop = bytes.length;
      while (stop > 0) {
        const start = bytes.lastIndexOf(10, stop - 1) + 1;
        if (start === 0 && end > 0) break;
        const [row] = parseLine(bytes.toString('utf8', start, stop));
        if (row?.path === root) return row;
        stop = start - 1;
      }
      tail = bytes.subarray(0, Math.max(0, stop));
    }
    return undefined;
  } finally {
    closeSync(fd);
  }
}

function history(root: string, since: number) {
  const path = verifyRunStatsPath();
  return existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .flatMap(parseLine)
        .filter((row) => row.path === root && row.t >= since)
        .sort((a, b) => a.t - b.t)
    : [];
}
export function report(root: string, last: string, json: boolean) {
  if (!/^[1-9]\d{0,3}d$/u.test(last)) {
    output(json, 2, 'Expected a time range such as 7d');
    return;
  }
  const since = Date.now() / 1000 - Number.parseInt(last, 10) * 86400;
  const rows = history(root, since);
  const runs = rows.filter((row) => row.r !== -1);
  const times = runs.map((row) => row.ms).sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
  const middle = Math.floor(times.length / 2);
  const median = times.length
    ? ((times[middle] ?? 0) + (times[Math.floor((times.length - 1) / 2)] ?? 0)) / 2
    : null;
  const rules = new Map<string, number>();
  for (const row of runs)
    for (const name of row.rules ?? []) rules.set(name, (rules.get(name) ?? 0) + 1);
  const failed = runs.filter((row) => row.r === 1).length;
  const stats = {
    root,
    last,
    runs: runs.length,
    passed: runs.length - failed,
    failed,
    skipped: rows.length - runs.length,
    medianMs: median,
    p95Ms: percentile(0.95),
    ...recovery(runs),
  };
  const sorted = [...rules].sort((a, b) => b[1] - a[1]);
  const line = (label: string, value: number | string | null) =>
    label.padEnd(27) + String(value ?? '—');
  const text = [
    'AQG · ' + root + ' · ' + last,
    '',
    line('Checks', stats.runs),
    line('Passed', stats.passed),
    line('Failed', stats.failed),
    line('Skipped', stats.skipped),
    line('Median (ms)', stats.medianMs),
    line('P95 (ms)', stats.p95Ms),
    '',
    'Reported findings',
    ...sorted.map(([rule, n]) => line(rule + ' ', n)),
    '',
    'Codex and Claude Stop checks',
    line('Passed on first retry', stats.firstRetry),
    line('Passed within budget', stats.withinBudget),
    line('Budget exhausted', stats.exhausted),
    line('Pending', stats.pending),
  ];
  output(json, 0, text.join('\n'), { ...stats, rules: Object.fromEntries(sorted) });
}
function recovery(runs: ReturnType<typeof history>) {
  const pending = new Map<string, number>();
  let firstRetry = 0,
    withinBudget = 0,
    exhausted = 0;
  for (const row of runs) {
    if (!row.session) continue;
    const count = pending.get(row.session) ?? 0;
    if (row.r === 1 && count < QUALITY_GATE_FOLLOW_UP_BUDGET) {
      pending.set(row.session, count + 1);
      continue;
    }
    if (row.r === 1) exhausted++;
    else if (count > 0) {
      withinBudget++;
      if (count === 1) firstRetry++;
    }
    pending.delete(row.session);
  }
  return { firstRetry, withinBudget, exhausted, pending: pending.size };
}
