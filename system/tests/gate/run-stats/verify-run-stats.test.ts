import { sleep as bunSleep } from 'bun';
import { resolve } from 'node:path';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';

import { describe, expect, it } from 'bun:test';

import { createTempYamlConfig, projectConfig } from '#system/tests/support/config-fixtures.ts';
import { writeJsonProjectFile } from '#system/tests/support/project-files.integration.ts';
import { canonicalizePath } from '#system/process/files/paths.ts';
import {
  scheduleVerifyRunStats,
  verifyRunStatsPath,
} from '#system/gate/run-stats/verify-run-stats.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { stubVerifyTools } from '../run/verify-phases-helpers.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { streamResultFromVerifyResult } from '#system/gate/public-verify/verify-streams.ts';
import { runMcpVerify } from '#system/gate/mcp-verify/mcp-verify.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import * as v from 'valibot';

const StatsRecordSchema = v.looseObject({
  t: v.number(),
  r: v.union([v.literal(0), v.literal(1), v.literal(-1)]),
  ms: v.number(),
  path: v.string(),
  ws: v.optional(v.picklist(['mr', 'hc', 'pc'])),
  c: v.optional(v.number()),
  b: v.optional(v.number()),
  l: v.optional(v.number()),
  h: v.optional(v.number()),
  x: v.optional(v.number()),
  pr: v.optional(v.number()),
});
const StatsRecordJsonSchema = v.pipe(v.string(), v.parseJson(), StatsRecordSchema);
const { makeTempDirectory, sharedCleanProject } = useExecuteVerifyProjects();
useIsolatedAgentQualityGateHome();

async function writeStatsConfig(projectRoot: string) {
  return createTempYamlConfig(
    makeTempDirectory,
    'verify-run-stats-config-',
    projectConfig(projectRoot),
  );
}

// AQG writes stats after returning the verify result.
async function waitForStats(paths: string[]) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const content = await readTextFile(verifyRunStatsPath()).catch(() => '');
    const records = content
      .split('\n')
      .filter(Boolean)
      .map((line) => v.parse(StatsRecordJsonSchema, line));
    if (paths.every((path) => records.some((record) => record.path === path))) return records;
    await bunSleep(10);
  }
  throw new Error('Missing verify stats for ' + paths.join(', '));
}

async function waitForStatsRecord(root: string) {
  const path = resolve(root);
  const record = (await waitForStats([path])).findLast((item) => item.path === path);
  if (!record) expect.unreachable('missing verify record');
  return record;
}

describe('verify run stats', () => {
  it('appends a JSONL record after executeVerify without changing the result', async () => {
    const cwd = await sharedCleanProject();
    const before = Math.floor(Date.now() / 1000);

    const result = await executeVerify(
      { projectRoot: cwd, entries: ['src/index.ts'] },
      stubVerifyTools({}),
    );

    expect(result.exitCode).toBe(0);
    expect(streamResultFromVerifyResult(result).stdout).toMatch(
      /^\d{2}:\d{2}:\d{2}\s+\d+\.\d+s verify: ok\n$/,
    );

    const record = await waitForStatsRecord(cwd);
    const after = Math.floor(Date.now() / 1000);
    expect(record.path).toBe(resolve(cwd));
    expect(record.r).toBe(0);
    expect(record.t).toBeGreaterThanOrEqual(before);
    expect(record.t).toBeLessThanOrEqual(after);
    expect(record.ms).toBeGreaterThanOrEqual(0);
    for (const timing of [record.c, record.b, record.l, record.h, record.x, record.pr]) {
      expect(timing).toBeGreaterThanOrEqual(0);
    }
    expect(Object.hasOwn(record, 'phases')).toBe(false);
    expect(Object.hasOwn(record, 'ph')).toBe(false);
  });

  it('records early validation failures', async () => {
    const cwd = await makeTempDirectory('verify-run-stats-');

    const result = await executeVerify({
      projectRoot: cwd,
      entries: ['/absolute/not-allowed.ts'],
    });

    expect(result.exitCode).toBe(2);

    const record = await waitForStatsRecord(cwd);
    expect(record.path).toBe(resolve(cwd));
    expect(record.r).toBe(1);
    expect(record.c).toBeUndefined();
    expect(record.b).toBeUndefined();
    expect(record.l).toBeUndefined();
  });

  it('appends concurrently without losing or corrupting JSONL lines', async () => {
    const seed = { t: 1, r: 0 as const, ms: 1, path: '/existing' };
    await writeTextFile(verifyRunStatsPath(), JSON.stringify(seed) + '\n');

    const records = Array.from({ length: 4 }, (_, index) => ({
      t: 2,
      r: 0 as const,
      ms: index,
      path: '/worker-' + String(index),
    }));
    for (const record of records) scheduleVerifyRunStats(record);
    const actual = await waitForStats(records.map(({ path }) => path));
    expect(actual.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual([seed, ...records]);
  });

  it('records workspace root source for configured MCP verify', async () => {
    const cwd = await makeTempDirectory('verify-run-stats-');
    const projectRoot = canonicalizePath(cwd);
    await writeJsonProjectFile(projectRoot, 'package.json', { dependencies: { missing: '1.0.0' } });
    const configPath = await writeStatsConfig(projectRoot);

    const result = await runMcpVerify(cwd, { configPath, workspaceRootSource: 'mr' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('project dependencies are not installed');

    const record = await waitForStatsRecord(projectRoot);
    expect(record.r).toBe(1);
    expect(record.ws).toBe('mr');
  });

  it('records MCP verify for an unconfigured workspace', async () => {
    const cwd = await makeTempDirectory('verify-run-stats-');
    const other = await makeTempDirectory('other-project-');
    const configPath = await writeStatsConfig(other);

    const result = await runMcpVerify(cwd, { configPath, workspaceRootSource: 'hc' });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('No configured agent-quality-gate project');

    const record = await waitForStatsRecord(cwd);
    expect(record.path).toBe(resolve(cwd));
    expect(record.r).toBe(-1);
    expect(record.ws).toBe('hc');
    expect(record.ms).toBeGreaterThanOrEqual(0);
  });
});
