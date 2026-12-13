import { cp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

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
});
