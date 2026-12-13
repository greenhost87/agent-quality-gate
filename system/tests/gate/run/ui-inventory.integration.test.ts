import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { cp } from 'node:fs/promises';
import { executeVerify, type NodeProcessRunOptions } from '#system/gate/run/execute-verify.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { emptyToolResult } from './verify-phases-helpers.ts';

useIsolatedAgentQualityGateHome();
const { createTypeScriptProject } = useExecuteVerifyProjects();

test('verification checks the shipped scenario example and reports missing scenarios and invalid inventory', async () => {
  const projectRoot = await createTypeScriptProject('clean-function/src/index.ts');
  await cp(
    join(import.meta.dir, '../../../../presets/playwright-scenarios/examples/tests/e2e'),
    join(projectRoot, 'specs'),
    { recursive: true },
  );
  const valid = {
    exitCode: 0,
    stdout: JSON.stringify({ schemaVersion: 1, files: 0, interactions: [] }),
    stderr: '',
  };
  for (const { requiredScenarios, toolResult, expected } of [
    { requiredScenarios: [' auth.login-success '], toolResult: valid, expected: 0 },
    { requiredScenarios: ['auth.missing'], toolResult: valid, expected: 1 },
    { requiredScenarios: undefined, toolResult: { ...valid, stdout: '{' }, expected: 2 },
    {
      requiredScenarios: undefined,
      toolResult: { exitCode: 1, stdout: '', stderr: 'binary missing' },
      expected: 2,
    },
  ]) {
    const launches: NodeProcessRunOptions[] = [];
    const result = await executeVerify(
      {
        projectRoot,
        entries: ['src/index.ts'],
        presets: ['playwright-scenarios'],
        presetConfig: { 'playwright-scenarios': { scenarioDirectory: 'specs', requiredScenarios } },
        skipPresetProjectChecks: true,
      },
      async (options) => {
        launches.push(options);
        return Promise.resolve(
          options.name === 'agent-ui-inventory'
            ? toolResult
            : emptyToolResult(options.args, options.name),
        );
      },
    );
    expect(result.exitCode).toBe(expected);
    if (expected === 1)
      expect(result.diagnostics).toMatchObject([
        { ruleId: 'missing-scenario', message: 'Required scenario auth.missing is missing' },
      ]);
    expect(launches.filter((entry) => entry.name === 'agent-ui-inventory').length).toBe(1);
  }
});
