import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { checkTestDuplicates } from '#system/gate/run/fallow/test-duplicates.ts';
import { onlyFallow } from './verify-phases-helpers.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { formatVerifyResultDiagnostics } from '#system/gate/quality-gate-run/format-diagnostics.ts';

useIsolatedAgentQualityGateHome();
const { makeTempDirectory, createTypeScriptProject } = useExecuteVerifyProjects();
const fixtureRoot = join(import.meta.dir, '../.quality-fixtures/test-production-copies');

async function project(): Promise<string> {
  const root = await makeTempDirectory('test-production-copies-');
  await cp(fixtureRoot, root, { recursive: true });
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'copy-probe', type: 'module', private: true }),
  );
  return root;
}

test('verify exposes the copy diagnostic without changing production dead-code policy', async () => {
  const root = await project();
  const result = await executeVerify({ projectRoot: root, entries: ['src/price.ts'] }, onlyFallow);
  expect(result.exitCode).toBe(1);
  expect(formatVerifyResultDiagnostics(result)).toContain('test-production-copy');
});

test('test directories stay in clone analysis and leave production analysis', async () => {
  const projectRoot = await project();
  await mkdir(join(projectRoot, 'support'));
  await cp(join(projectRoot, 'tests/price.test.ts'), join(projectRoot, 'support/copy.ts'));
  await writeFile(join(projectRoot, 'src/ignored.ts'), 'export const ignored = 1;');
  const request = {
    projectRoot,
    entries: ['src/price.ts'],
    collectAll: true,
    testDirectories: ['support'],
    fallow: {
      production: { ignore: ['src/ignored.ts'] },
      duplicates: { ignore: ['tests/**'] },
    },
  };
  const result = await executeVerify(request, onlyFallow);
  expect(result.failures ?? []).toEqual([]);
  expect(result.diagnostics.map(({ ruleId, location }) => [ruleId, location?.path])).toContainEqual(
    ['test-production-copy', 'support/copy.ts'],
  );
  expect(result.diagnostics.every(({ ruleId }) => !ruleId?.startsWith('unused-'))).toBe(true);
  expect(result.diagnostics.every(({ location }) => location?.path !== 'tests/price.test.ts')).toBe(
    true,
  );
  const strict = await executeVerify(
    {
      ...request,
      fallow: {
        ...request.fallow,
        duplicates: {
          ...request.fallow.duplicates,
          mode: 'semantic',
          near: false,
          minTokens: 30,
          minLines: 3,
          minOccurrences: 3,
          ignoreDefaults: false,
          ignoreSymlinks: true,
        },
      },
    },
    onlyFallow,
  );
  expect(strict).toMatchObject({ exitCode: 0, diagnostics: [] });
});

test('normalized clone thresholds count only test instances', async () => {
  const root = await makeTempDirectory('clone-threshold-');
  const instances = ['tests/a.test.ts', 'tests/b.test.ts', 'src/lib.ts'].map((file) => ({
    file,
    start_line: 1,
    end_line: 100,
  }));
  const stdout = JSON.stringify({ kind: 'combined', dupes: { clone_groups: [{ instances }] } });
  const check = async (minOccurrences: number) =>
    checkTestDuplicates(
      root,
      ['tests'],
      {
        run: async () => Promise.resolve({ exitCode: 0, stderr: '', stdout }),
        ignorePatterns: [],
        duplicates: { minOccurrences },
      },
      { clone_groups: [] },
    );
  expect((await check(2)).diagnostics).toMatchObject([{ ruleId: 'code-duplication' }]);
  expect(await check(3)).toMatchObject({ exitCode: 0, diagnostics: [] });
});

test('baseline normalizes string and number values only in test sources', async () => {
  const projectRoot = await createTypeScriptProject('test-duplicate-literals/src/index.ts');
  const request = { projectRoot, entries: ['src/index.ts'], skipPresetProjectChecks: true };
  expect(await executeVerify(request, onlyFallow)).toMatchObject({ exitCode: 0, diagnostics: [] });
  const tests = { ...request, testDirectories: ['src'] };
  expect(await executeVerify({ ...tests, baselinePreset: false }, onlyFallow)).toMatchObject({
    exitCode: 0,
    diagnostics: [],
  });
  const result = await executeVerify(tests, onlyFallow);
  expect(result.exitCode).toBe(1);
  expect(result.diagnostics).toMatchObject([
    {
      ruleId: 'code-duplication',
      location: { path: 'src/index.ts' },
      related: [{ path: 'src/index.ts' }],
    },
  ]);
  expect(
    await executeVerify(
      { ...tests, fallow: { duplicates: { ignore: ['src/index.ts'] } } },
      onlyFallow,
    ),
  ).toMatchObject({ exitCode: 0, diagnostics: [] });
});
