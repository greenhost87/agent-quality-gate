import { verifyNormalizedTestDupesFallowConfigPathForProject } from '#system/config/project-artifacts.js';
import type { FallowDuplicatesPolicy } from '#system/config/project-policy/project-policy.js';
import { writeCachedConfig } from '#system/config/verify-config-files/config-cache.js';
import { checkResultFromDiagnostics, failedCheckResult } from '../check-result.js';
import type { ToolRunner } from '../execute-verify.js';
import { isTestFilePath } from '../test-file-path.js';
import { codeDuplicationDiagnostics, withDuplicationHint } from './hygiene-list-diagnostics.js';
import { checkResultFromCombinedOutput } from './json-diagnostics.js';
import type { CombinedDupesSection } from './json-schemas.js';
import { fallowToolRun } from './tool-run.js';

export type TestDuplicateOptions = {
  run: ToolRunner;
  ignorePatterns: readonly string[];
  duplicateIgnores?: readonly string[];
  duplicates?: FallowDuplicatesPolicy;
};

export async function checkTestDuplicates(
  root: string,
  directories: readonly string[],
  options: TestDuplicateOptions,
  previous: CombinedDupesSection,
) {
  const config = {
    ignorePatterns: options.ignorePatterns,
    production: false,
    duplicates: {
      ignoreDefaults: false,
      ...options.duplicates,
      ignore: [
        '**/.quality-fixtures/**',
        '**/tests/fixtures/**',
        ...(options.duplicates?.ignore ?? []),
        ...(options.duplicateIgnores ?? []),
      ],
      normalization: {
        ignoreStringValues: true,
        ignoreNumericValues: true,
        ignoreIdentifiers: false,
      },
    },
  };
  const path = await writeCachedConfig(
    verifyNormalizedTestDupesFallowConfigPathForProject(root),
    config,
    () => JSON.stringify(config),
  );
  const raw = await options.run(
    fallowToolRun(root, path, ['--only', 'dupes', '--no-cache'], 'json'),
  );
  return checkResultFromCombinedOutput(raw, (output) => {
    if (!output.dupes) return failedCheckResult(2, 'Missing Fallow test duplicates report', raw);
    // Keep the project ignore rules intact. A group can also contain production code.
    const groups = [];
    for (const group of output.dupes.clone_groups) {
      const instances = group.instances.filter(({ file }) => isTestFilePath(file, directories));
      if (instances.length < (options.duplicates?.minOccurrences ?? 2)) continue;
      // The ordinary pass can already report exact matches and similar function bodies.
      const covered = previous.clone_groups.some((prior) =>
        instances.every((item) =>
          prior.instances.some(
            (site) =>
              site.file === item.file &&
              site.start_line <= item.start_line &&
              (site.end_line ?? site.start_line) >= (item.end_line ?? item.start_line),
          ),
        ),
      );
      if (!covered) groups.push({ instances });
    }
    const diagnostics = codeDuplicationDiagnostics(
      { kind: 'combined', dupes: { clone_groups: groups } },
      directories,
    );
    return withDuplicationHint(checkResultFromDiagnostics(diagnostics));
  });
}
