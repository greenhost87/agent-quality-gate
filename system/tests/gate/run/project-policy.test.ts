import { cp } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { executeQualityGateForCwd } from '#system/gate/quality-gate-run/quality-gate-run.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { normalizeGlobalQualityGateConfig } from '#system/config/global-config/global-config.ts';
import { readOxlintConfigFile } from '#system/config/verify-config-files/verify-config-files.ts';
import type { PresetPolicy } from '#system/config/project-policy/project-policy.ts';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.ts';
import { emptyToolResult, onlyOxlint, stubVerifyTools } from './verify-phases-helpers.ts';
import { prepareVerifySourceScope } from '#system/gate/run/source-scope.ts';
import { runPresetPreflight } from '#system/gate/run/preset-preflight.ts';

const fixtures = join(import.meta.dir, '../.quality-fixtures/project-policy');
const projects = useExecuteVerifyProjects();
useIsolatedAgentQualityGateHome();

test('selected paths and ordered rule overrides apply through the configured project', async () => {
  const root = await projects.createTypeScriptProject('export-value/src/index.ts');
  await cp(join(fixtures, 'scope'), root, { recursive: true });
  const asAny = await readTextFile(join(fixtures, 'as-any/src/index.ts'));
  await writeTextFile(join(root, 'mini-app/other.ts'), 'debugger;\n' + asAny);
  const config = normalizeGlobalQualityGateConfig({
    projectDefaults: {
      baselinePreset: false,
      includePaths: ['src/catalog', 'mini-app'],
      ignorePatterns: ['src/catalog/ignored.ts'],
      lintOverrides: [
        { files: ['mini-app/**'], rules: { 'no-debugger': 'off' } },
        { files: ['mini-app/index.ts'], rules: { 'no-debugger': 'error' } },
      ],
    },
    projects: [
      { root, entries: ['src/catalog/index.ts', 'mini-app/index.ts', 'mini-app/other.ts'] },
    ],
  });
  expect(config.projects[0]?.baselinePreset).toBe(false);
  const run = await executeQualityGateForCwd(root, { collectAll: true }, config);
  if (run.kind !== 'ran') expect.unreachable('expected a verify result');
  const { diagnostics } = run.result;
  expect(new Set(diagnostics.map(({ location }) => location?.path))).toEqual(
    new Set(['mini-app/index.ts', 'mini-app/other.ts']),
  );
  expect(diagnostics.filter(({ ruleId }) => ruleId === 'no-debugger')).toMatchObject([
    { location: { path: 'mini-app/index.ts' } },
  ]);
  const otherRules = diagnostics
    .filter(({ location }) => location?.path === 'mini-app/other.ts')
    .map(({ ruleId }) => ruleId);
  expect(otherRules).toContain('typescript/no-explicit-any');
  expect(otherRules).not.toContain('eslint-js/no-restricted-syntax');
});

test('scoped verification rejects missing paths and cannot fix outside the scope', async () => {
  expect(await prepareVerifySourceScope(fixtures, ['does-not-exist'], false)).toMatchObject({
    result: {
      exitCode: 2,
      failures: [
        { message: expect.stringContaining('includePaths target "does-not-exist" does not exist') },
      ],
    },
  });
  expect(await prepareVerifySourceScope(fixtures, ['scope'], true)).toMatchObject({
    result: {
      exitCode: 2,
      failures: [
        { message: expect.stringContaining('autoFix.fallow cannot be used with includePaths') },
      ],
    },
  });
});

test('Oxlint fixes only the selected source file', async () => {
  const projectRoot = await projects.createTypeScriptProject('export-value/src/index.ts');
  const index = join(projectRoot, 'src/index.ts');
  const second = join(projectRoot, 'src/second.ts');
  const before =
    'export function show(name: string): string {\n  let label = name.toUpperCase();\n  return label;\n}\n';
  await Promise.all([writeTextFile(index, before), writeTextFile(second, before)]);
  const result = await executeVerify(
    {
      projectRoot,
      entries: ['src/index.ts'],
      includePaths: ['src/index.ts'],
      autoFix: { oxlint: true },
    },
    stubVerifyTools({
      oxlint: (options) =>
        options.args.includes('--fix')
          ? runNodeProcess(options)
          : emptyToolResult(options.args, options.name),
    }),
  );
  expect(result.exitCode).toBe(0);
  expect(await readTextFile(index)).toContain('const label');
  expect(await readTextFile(second)).toBe(before);
});

async function oxlintPolicy(projectRoot: string, presets: string[], policy: PresetPolicy) {
  const prepared = await runPresetPreflight(
    projectRoot,
    presets,
    {},
    true,
    { fallowConfigPaths: [] },
    {},
    policy,
  );
  if ('exitCode' in prepared) expect.unreachable(JSON.stringify(prepared));
  return readOxlintConfigFile(prepared.oxlintConfigPath);
}

test('disabling baseline removes its rules without removing packaged checks', async () => {
  const normal = await oxlintPolicy(fixtures, [], {});
  const bare = await oxlintPolicy(fixtures, [], { baselinePreset: false });
  expect(normal.rules).toMatchObject({
    'aqg/no-json-parse-json-stringify': 'error',
    'no-debugger': 'error',
  });
  expect(bare.rules?.['aqg/no-json-parse-json-stringify']).toBeUndefined();
  expect(bare.rules).toMatchObject({
    'no-debugger': 'error',
    'typescript/no-explicit-any': 'error',
  });
});

test('the Node.js project can select Jest without activating the shipped baseline', async () => {
  const projectRoot = await projects.makeTempDirectory('quality-gate-jest-');
  const jestFixture = join(fixtures, 'jest');
  await Promise.all([
    cp(join(jestFixture, 'alert.js'), join(projectRoot, 'alert.js')),
    cp(join(jestFixture, 'alert.test.js'), join(projectRoot, 'alert.test.js')),
    writeTextFile(
      join(projectRoot, 'package.json'),
      '{"name":"node-jest-fixture","type":"module","scripts":{"test":"jest"}}\n',
    ),
  ]);
  const bun = await oxlintPolicy(projectRoot, ['jest'], {
    testRunner: 'bun',
    baselinePreset: false,
  });
  const jest = await oxlintPolicy(projectRoot, [], { testRunner: 'jest', baselinePreset: false });
  expect(bun.jsPlugins?.map((plugin) => plugin.name)).not.toContain('aqg-jest');
  expect(jest.jsPlugins?.map((plugin) => plugin.name)).toContain('aqg-jest');
  expect(jest.jsPlugins?.map((plugin) => plugin.name)).not.toContain('aqg');
  expect(jest.overrides).toContainEqual(
    expect.objectContaining({
      env: { jest: true },
      rules: { 'aqg-jest/no-production-test-substitution': 'error' },
    }),
  );

  await cp(
    join(jestFixture, 'replaces-production.test.js'),
    join(projectRoot, 'replaces-production.test.js'),
  );
  const invalid = await executeVerify(
    {
      projectRoot,
      entries: ['alert.js'],
      baselinePreset: 'baseline',
      presets: ['jest'],
    },
    onlyOxlint,
  );
  expect(invalid.diagnostics.map((diagnostic) => diagnostic.ruleId)).toEqual([
    'aqg-jest/no-production-test-substitution',
  ]);
});
