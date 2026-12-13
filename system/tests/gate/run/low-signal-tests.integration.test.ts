import { expect, test } from 'bun:test';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { fixtureVerifyRequest, onlyFallow } from './verify-phases-helpers.ts';

useIsolatedAgentQualityGateHome();
const { createTypeScriptProject } = useExecuteVerifyProjects();

test('test-quality reports scoped Bun and Vitest warnings without failing verify', async () => {
  const root = await createTypeScriptProject('clean-function/src/index.ts');
  await cp(join(import.meta.dir, '../.quality-fixtures/low-signal-tests'), join(root, 'tests'), {
    recursive: true,
  });
  const request = fixtureVerifyRequest(root);
  expect((await executeVerify(request, onlyFallow)).diagnostics).toEqual([]);
  for (const [file, category] of [
    ['lookup.test.ts', 'smoke'],
    ['sum.spec.ts', 'duplicate-table-case'],
  ] as const) {
    const path = 'tests/' + file;
    const result = await executeVerify(
      { ...request, presets: ['test-quality'], includePaths: [path] },
      onlyFallow,
    );
    expect(result.diagnostics).toMatchObject([
      {
        severity: 'warning',
        ruleId: 'fallow/low-signal-test',
        location: { path, line: 3 },
      },
    ]);
    expect(result.diagnostics[0]?.message).toContain(category);
    expect(result.exitCode).toBe(0);
  }
});
