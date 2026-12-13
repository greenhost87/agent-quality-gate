import { cp } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { executeQualityGateForCwd } from '#system/gate/quality-gate-run/quality-gate-run.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import {
  normalizeGlobalQualityGateConfig,
  parseCliConfig,
} from '#system/config/global-config/global-config.ts';
import { readOxlintConfigFile } from '#system/config/verify-config-files/verify-config-files.ts';
import type { FallowPolicy, PresetPolicy } from '#system/config/project-policy/project-policy.ts';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.ts';
import {
  emptyToolResult,
  onlyFallow,
  onlyOxlint,
  stubVerifyTools,
} from './verify-phases-helpers.ts';
import { prepareVerifySourceScope } from '#system/gate/run/source-scope.ts';
import { runPresetPreflight } from '#system/gate/run/preset-preflight.ts';

const fixtures = join(import.meta.dir, '../.quality-fixtures/project-policy');
const projects = useExecuteVerifyProjects();
useIsolatedAgentQualityGateHome();

test('Fallow project policy suppresses named dependencies and duplicate exports', async () => {
  const projectRoot = await projects.createTypeScriptProject('export-value/src/index.ts');
  await Promise.all([
    writeTextFile(
      join(projectRoot, 'package.json'),
      JSON.stringify({
        name: 'policy-fixture',
        type: 'module',
        dependencies: { 'runtime-peer': '1.0.0', 'other-peer': '1.0.0' },
      }),
    ),
    cp(join(fixtures, 'fallow/index.ts'), join(projectRoot, 'src/index.ts')),
    writeTextFile(join(projectRoot, 'src/one.ts'), 'export const run = 1;\n'),
    writeTextFile(join(projectRoot, 'src/two.ts'), 'export const run = 2;\n'),
    writeTextFile(join(projectRoot, 'node_modules/runtime-peer/package.json'), '{}\n'),
    writeTextFile(join(projectRoot, 'node_modules/other-peer/package.json'), '{}\n'),
    writeTextFile(
      join(projectRoot, 'node_modules/undeclared-package/package.json'),
      '{"main":"index.js"}\n',
    ),
    writeTextFile(
      join(projectRoot, 'node_modules/undeclared-package/index.js'),
      'export default 1;\n',
    ),
  ]);
  const request = { projectRoot, entries: ['src/index.ts'], collectAll: true };
  async function findings(fallow?: FallowPolicy) {
    const config = parseCliConfig(
      JSON.stringify({ projects: [{ root: projectRoot, entries: request.entries, fallow }] }),
    );
    const result = await executeVerify(
      { ...request, fallow: config.projects[0]?.fallow },
      onlyFallow,
    );
    expect(result.failures ?? []).toEqual([]);
    return result.diagnostics.map(({ ruleId, message }) => [ruleId, message]);
  }
  const duplicate = ['duplicate-export', 'run'];
  const runtimePeer = ['unused-dependency', 'runtime-peer'];
  const otherPeer = ['unused-dependency', 'other-peer'];
  const undeclared = ['unlisted-dependency', 'undeclared-package'];
  const base = await findings();
  expect(base).toContainEqual(duplicate);
  expect(base).toContainEqual(runtimePeer);
  expect(base).toContainEqual(otherPeer);
  expect(base).toContainEqual(undeclared);
  const exact = await findings({
    ignoreExports: [{ file: 'src/one.ts', exports: ['run'] }],
    ignoreDependencies: ['runtime-peer', 'undeclared-package'],
  });
  expect(exact).not.toContainEqual(duplicate);
  expect(exact).not.toContainEqual(runtimePeer);
  expect(exact).not.toContainEqual(undeclared);
  expect(exact).toContainEqual(otherPeer);
  const disabled = await findings({
    rules: {
      'duplicate-exports': 'off',
      'unused-dependencies': 'off',
      'unlisted-dependencies': 'off',
    },
  });
  expect(disabled).not.toContainEqual(duplicate);
  expect(disabled).not.toContainEqual(runtimePeer);
  expect(disabled).not.toContainEqual(otherPeer);
  expect(disabled).not.toContainEqual(undeclared);
});

test('Fallow project policy rejects unsupported rule and clone settings', () => {
  for (const fallow of [
    { rules: { 'circular-dependencies': 'off' } },
    { rules: { 'duplicate-exports': 'warn' } },
    { duplicates: { enabled: false } },
    { duplicates: { minOccurrences: 1 } },
    { ignoreDependencies: ['@scope/*'] },
  ]) {
    expect(() =>
      parseCliConfig(
        JSON.stringify({ projects: [{ root: fixtures, entries: ['src/index.ts'], fallow }] }),
      ),
    ).toThrow();
  }
});

test('selected paths and ordered rule overrides apply through the configured project', async () => {
  const root = await projects.createTypeScriptProject('export-value/src/index.ts');
  await cp(join(fixtures, 'scope'), root, { recursive: true });
  const asAny = await readTextFile(join(fixtures, 'as-any/src/index.ts'));
  await writeTextFile(join(root, 'web/other.ts'), 'debugger;\n' + asAny);
  const config = normalizeGlobalQualityGateConfig({
    projectDefaults: {
      baselinePreset: false,
      includePaths: ['src/catalog', 'web'],
      ignorePatterns: ['src/catalog/ignored.ts'],
      lintOverrides: [
        { files: ['web/**'], rules: { 'no-debugger': 'off' } },
        { files: ['web/index.ts'], rules: { 'no-debugger': 'error' } },
      ],
    },
    projects: [{ root, entries: ['src/catalog/index.ts', 'web/index.ts', 'web/other.ts'] }],
  });
  expect(config.projects[0]?.baselinePreset).toBe(false);
  const run = await executeQualityGateForCwd(root, { collectAll: true }, config);
  if (run.kind !== 'ran') expect.unreachable('expected a verify result');
  const { diagnostics } = run.result;
  expect(new Set(diagnostics.map(({ location }) => location?.path))).toEqual(
    new Set(['web/index.ts', 'web/other.ts']),
  );
  expect(diagnostics.filter(({ ruleId }) => ruleId === 'no-debugger')).toMatchObject([
    { location: { path: 'web/index.ts' } },
  ]);
  const otherRules = diagnostics
    .filter(({ location }) => location?.path === 'web/other.ts')
    .map(({ ruleId }) => ruleId);
  expect(otherRules).toContain('typescript/no-explicit-any');
  expect(otherRules).not.toContain('eslint-js/no-restricted-syntax');
});

test('scoped verification rejects missing paths and cannot fix outside the scope', async () => {
  for (const [target, fix, message] of [
    ['does-not-exist', false, 'includePaths target "does-not-exist" does not exist'],
    ['scope', true, 'autoFix.fallow cannot be used with includePaths'],
  ] as const) {
    const checked = await prepareVerifySourceScope(fixtures, [target], fix);
    if (!('result' in checked)) expect.unreachable('expected rejection');
    expect(checked.result.exitCode).toBe(2);
    expect(checked.result.failures?.[0]?.message).toContain(message);
  }
});

test('Oxlint fixes only the selected source file', async () => {
  const projectRoot = await projects.createTypeScriptProject('export-value/src/index.ts');
  const index = join(projectRoot, 'src/index.ts');
  const second = join(projectRoot, 'src/second.ts');
  const before = await readTextFile(join(fixtures, 'fix-let.txt'));
  await Promise.all([writeTextFile(index, before), writeTextFile(second, before)]);
  const result = await executeVerify(
    {
      projectRoot,
      entries: ['src/index.ts'],
      includePaths: ['src/index.ts'],
      autoFix: { oxlint: true },
    },
    stubVerifyTools({
      oxlint: async (options) =>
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
    cp(join(jestFixture, 'greeting.js'), join(projectRoot, 'greeting.js')),
    cp(join(jestFixture, 'greeting.test.js'), join(projectRoot, 'greeting.test.js')),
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
  expect(jest.overrides?.find((item) => 'env' in item && item.env)).toMatchObject({
    env: { jest: true },
    rules: { 'aqg-jest/no-production-test-substitution': 'error' },
  });
  await cp(
    join(jestFixture, 'replaces-production.test.js'),
    join(projectRoot, 'replaces-production.test.js'),
  );
  const invalid = await executeVerify(
    {
      projectRoot,
      entries: ['greeting.js'],
      baselinePreset: 'baseline',
      presets: ['jest'],
    },
    onlyOxlint,
  );
  expect(invalid.diagnostics.map((diagnostic) => diagnostic.ruleId)).toEqual([
    'aqg-jest/no-production-test-substitution',
  ]);
});
