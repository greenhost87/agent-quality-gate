import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { setImmediate } from 'node:timers/promises';
import * as v from 'valibot';
import { homeInstalledPresetRoot } from '#system/config/agent-quality-gate-home.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { emptyToolResult } from '../run/verify-phases-helpers.js';

useIsolatedAgentQualityGateHome();
const { createTypeScriptProject } = useExecuteVerifyProjects();

async function install(name: string) {
  const root = homeInstalledPresetRoot(name);
  await mkdir(root, { recursive: true });
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({
      name,
      requires: [],
      files: [],
      dependencies: [],
      oxlint: { nativePlugins: [], plugins: [], rules: {}, overrides: [] },
    }),
  );
  await copyFile(
    join(
      import.meta.dir,
      '../../../../system/tests/gate/.quality-fixtures/preset-tool-context/check.ts',
    ),
    join(root, 'check.ts'),
  );
}

const ContextSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    projectRoot: v.string(),
    entries: v.array(v.string()),
    ignorePatterns: v.array(v.string()),
    config: v.object({ entry: v.array(v.string()), ignoreDependencies: v.array(v.string()) }),
    managedFilePaths: v.array(v.string()),
    hasFallowCheckSection: v.boolean(),
  }),
);

test('preset receives effective config and exact managed paths; successful hints survive', async () => {
  const projectRoot = await createTypeScriptProject('clean-function/src/index.ts');
  await install('context-check');
  const result = await executeVerify(
    {
      projectRoot,
      entries: ['src/index.ts'],
      presets: ['database', 'context-check'],
      ignorePatterns: ['generated/**'],
      fallowIgnoreDependencies: ['sample-dependency'],
      skipPresetProjectChecks: true,
    },
    async (options) => {
      if (options.name === 'fallow' && options.args[1] === 'ui') {
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            kind: 'ui',
            scenario_coverage: {
              schema_version: 1,
              scenarios: [],
              coverage: [],
              unresolved_interactions: [],
              diagnostics: [],
              summary: {},
              completeness: {},
            },
            audit: { kind: 'ui-audit', schema_version: 1, findings: [] },
          }),
          stderr: '',
        };
      }
      return Promise.resolve(emptyToolResult(options.args, options.name));
    },
  );
  expect(result.exitCode).toBe(0);
  const context = v.parse(ContextSchema, result.diagnostics[0]?.message);
  expect(context.projectRoot).toBe(projectRoot);
  expect(context.entries).toEqual(['src/index.ts']);
  expect(context.ignorePatterns).toContain('generated/**');
  expect(context.config.entry).toEqual(context.entries);
  expect(context.config.ignoreDependencies).toContain('sample-dependency');
  expect(context.managedFilePaths).toContain('system/database/migrate.ts');
  expect(context.managedFilePaths.every((path) => !path.startsWith('/'))).toBe(true);
  expect(context.hasFallowCheckSection).toBe(true);
  expect(result.hints).toEqual([{ kind: 'builtin', id: 'avoid-micro-splits' }]);
});

test('a rejected preset waits for the other preset and preserves its files', async () => {
  const projectRoot = await createTypeScriptProject('clean-function/src/index.ts');
  await install('held-check');
  await install('reject-check');
  const started = Promise.withResolvers<string>();
  const rejected = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  let finished = false;
  const verification = Promise.allSettled([
    executeVerify(
      {
        projectRoot,
        entries: ['src/index.ts'],
        presets: ['held-check', 'reject-check'],
        presetConfig: {
          'held-check': { mode: 'held', start: started.resolve, release: release.promise },
          'reject-check': {
            mode: 'reject',
            started: started.promise,
            reject: () => {
              rejected.resolve(undefined);
            },
          },
        },
        skipPresetProjectChecks: true,
      },
      async (options) => Promise.resolve(emptyToolResult(options.args, options.name)),
    ),
  ]).then(([result]) => {
    finished = true;
    return result;
  });
  try {
    const config = await started.promise;
    await rejected.promise;
    // Allow pending rejection handlers to run before releasing the held check.
    await setImmediate();
    expect(finished).toBe(false);
    expect(existsSync(config)).toBe(true);
    release.resolve(undefined);
    const outcome = await verification;
    expect(outcome.status).toBe('rejected');
    if (outcome.status !== 'rejected') throw new Error('Expected preset rejection');
    expect(String(outcome.reason)).toContain('preset rejected');
    expect(existsSync(join(projectRoot, 'finished'))).toBe(true);
    expect(existsSync(config)).toBe(true);
    expect(await readFile(join(projectRoot, '.aqg/fallow/preset-scratch.json'), 'utf8')).toBe('{}');
  } finally {
    release.resolve(undefined);
    await verification;
  }
});
