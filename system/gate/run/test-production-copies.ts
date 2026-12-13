import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import * as v from 'valibot';

import {
  checkResultFromDiagnostics,
  emptyCheckResult,
  mergeCheckResults,
  type CheckResult,
  type Diagnostic,
} from './check-result.js';
import type { ToolRunResult } from './execute-verify.js';
import { combinedDupesSectionFromToolRun } from './fallow/split-diagnostics.js';
import { checkTestDuplicates, type TestDuplicateOptions } from './fallow/test-duplicates.js';
import { FallowLineSchema } from './fallow/source-location.js';
import { isTestFilePath } from './test-file-path.js';

const CloneInstanceSchema = v.object({
  file: v.string(),
  start_line: FallowLineSchema,
  end_line: v.optional(FallowLineSchema),
});
const DupesSectionSchema = v.object({
  clone_groups: v.array(v.object({ instances: v.array(CloneInstanceSchema) })),
});

async function hasTestSources(
  directory: string,
  directories: readonly string[],
  prefix = '',
): Promise<boolean> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (
      entry.name.startsWith('.') ||
      ['node_modules', 'dist', 'build', 'coverage', 'vendor', 'tmp'].includes(entry.name)
    ) {
      continue;
    }
    const path = `${prefix}${entry.name}`;
    if (
      entry.isDirectory() &&
      (await hasTestSources(join(directory, entry.name), directories, `${path}/`))
    ) {
      return true;
    }
    if (entry.isFile() && /\.[cm]?[jt]sx?$/u.test(path) && isTestFilePath(path, directories)) {
      return true;
    }
  }
  return false;
}

function copyDiagnostics(
  output: v.InferOutput<typeof DupesSectionSchema>,
  directories: readonly string[],
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const group of output.clone_groups) {
    const production = group.instances.filter(
      (instance) => !isTestFilePath(instance.file, directories),
    );
    if (production.length === 0) {
      continue;
    }
    for (const instance of group.instances) {
      if (!isTestFilePath(instance.file, directories)) {
        continue;
      }
      const sources = production.map((source) => `${source.file}:${source.start_line}`).join(', ');
      const key = `${instance.file}:${instance.start_line}-${instance.end_line ?? '?'}:${sources}`;
      if (seen.has(key)) continue;
      seen.add(key);
      diagnostics.push({
        source: 'fallow',
        ruleId: 'test-production-copy',
        severity: 'error',
        message: `duplicates ${sources}; exercise production code instead of a test copy. Keep expected results independent.`,
        location: {
          path: instance.file,
          line: instance.start_line,
          ...(instance.end_line === undefined ? {} : { endLine: instance.end_line }),
        },
        related: production.map((source) => ({
          path: source.file,
          line: source.start_line,
          role: 'production-copy',
        })),
        groupHeader: 'test-production-copy',
      });
    }
  }
  return diagnostics.sort(
    (left, right) =>
      (left.location?.path ?? '').localeCompare(right.location?.path ?? '') ||
      (left.location?.line ?? 0) - (right.location?.line ?? 0),
  );
}

/**
 * Production copies use the original comparison. Only baseline compares
 * tests with each other after normalizing literal values.
 */
export async function checkTestClones(
  projectRoot: string,
  raw: ToolRunResult,
  directories: readonly string[] = [],
  baseline?: TestDuplicateOptions,
): Promise<CheckResult> {
  if (!(await hasTestSources(projectRoot, directories))) {
    return emptyCheckResult();
  }
  const dupes = combinedDupesSectionFromToolRun(raw);
  if (dupes === undefined) {
    throw new Error('Fallow test-copy analysis returned an invalid dupes section');
  }
  const parsed = v.safeParse(DupesSectionSchema, dupes);
  if (!parsed.success) {
    throw new Error(
      `Fallow test-copy analysis returned an invalid dupes section: ${v.summarize(parsed.issues)}`,
    );
  }
  const diagnostics = copyDiagnostics(parsed.output, directories);
  const copies = checkResultFromDiagnostics(diagnostics, {
    hints: diagnostics.length > 0 ? [{ kind: 'builtin', id: 'code-duplication' }] : undefined,
  });
  if (!baseline) return copies;
  return mergeCheckResults(
    copies,
    await checkTestDuplicates(projectRoot, directories, baseline, dupes),
  );
}
