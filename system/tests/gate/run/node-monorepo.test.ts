import { cp, readFile, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'bun:test';
import { executeQualityGateForCwd } from '#system/gate/quality-gate-run/quality-gate-run.ts';
import { generateProjectSkill } from '#system/scripts/generate-project-skill/project-skill.ts';
import { onlyFallow, onlyOxlint } from './verify-phases-helpers.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { parseCliConfig } from '#system/config/global-config/global-config.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { verifyProjectDependenciesInstalled } from '#system/gate/preflight/project-install.ts';
import { isConfiguredWorkspaceRoot } from '#system/config/linked-checkout/linked-checkout.ts';
import { verifyPresentedText } from '../support/verify-result-text.ts';

const projects = useExecuteVerifyProjects();
useIsolatedAgentQualityGateHome();
const scope = 'services/app';
const entries = ['src/index.ts', 'web/main.js'];
async function workspace() {
  const root = await projects.makeTempDirectory('node-monorepo-');
  await cp(join(import.meta.dir, '../.quality-fixtures/node-monorepo'), root, { recursive: true });
  return root;
}
test('root and linked checkout analyze only the npm package and preserve decorator imports', async () => {
  const root = await workspace();
  await writeFile(join(root, scope, 'testkit/global.ts'), "vi.mock('../src/index.js');");
  await projects.initializeGitRepository(root);
  const linked = await projects.makeTempDirectory('linked-node-');
  const git = await projects.runCommand(
    'git',
    ['worktree', 'add', '--detach', linked, 'HEAD'],
    root,
  );
  expect(git.exitCode).toBe(0);
  const config = parseCliConfig(
    JSON.stringify({
      projects: [
        {
          root,
          scope,
          entries,
          testRunner: 'vitest',
          testDirectories: ['testkit'],
          autoFix: { oxlint: true },
          fallow: { workspaces: { patterns: ['web'] }, production: { ignore: ['**/testkit/**'] } },
        },
      ],
    }),
  );
  for (const cwd of [root, linked]) {
    expect(isConfiguredWorkspaceRoot(cwd, config.projects)).toBe(true);
    const run = await executeQualityGateForCwd(cwd, {}, config);
    if (run.kind !== 'ran') expect.unreachable(JSON.stringify(run));
    const app = join(cwd, scope);
    expect(existsSync(join(cwd, '.aqg'))).toBe(false);
    expect(existsSync(join(app, '.aqg/cache/oxlint'))).toBe(false);
    expect(await readFile(join(app, 'src/index.ts'), 'utf8')).toContain('import { Repository }');
    const findings = run.result.diagnostics.map((item) => [item.ruleId, item.location?.path]);
    expect(findings, verifyPresentedText(run.result)).toContainEqual([
      'eslint-js/no-restricted-syntax',
      'shared/x.ts',
    ]);
    expect(findings).not.toContainEqual(['no-debugger', 'outside.ts']);
    expect(findings.map(([id]) => id)).not.toContain('typescript/no-extraneous-class');
    expect(findings.filter(([id]) => id === 'aqg/no-production-test-substitution')).toHaveLength(4);
    expect(findings).not.toContainEqual(['no-undef', 'testkit/global.ts']);
    expect(findings).toContainEqual(['aqg/no-inline-multiline-test-data', 'testkit/helpers.ts']);
    expect(run.result.statusStderr).toContain('.gitignore');
  }
}, 30000);

test('nested dependencies belong to the importing package', async () => {
  const root = await workspace();
  const projectRoot = join(root, scope);
  const request = {
    projectRoot,
    entries,
    collectAll: true,
    fallow: { workspaces: { patterns: ['web'] } },
  };
  const first = await executeVerify(request, onlyFallow);
  const reactFindings = (result: typeof first) =>
    result.diagnostics.filter(
      (d) => d.ruleId === 'unlisted-dependency' && d.message.includes('react'),
    );
  expect(reactFindings(first)).toHaveLength(0);
  await cp(join(projectRoot, 'web/main.js'), join(projectRoot, 'src/index.ts'));
  const second = await executeVerify(request, onlyFallow);
  expect(reactFindings(second), verifyPresentedText(second)).toHaveLength(1);
}, 15000);

test('scope rejects missing paths and symlink escapes before writing artifacts', async () => {
  const root = await workspace();
  const other = await projects.makeTempDirectory('outside-');
  await symlink(other, join(root, 'outside'));
  for (const path of ['outside', 'missing']) {
    const text = JSON.stringify({ projects: [{ root, scope: path, entries }] });
    const config = parseCliConfig(text);
    const configPath = join(root, 'config.yaml');
    await writeFile(configPath, text);
    await expect(generateProjectSkill({ cwd: root, configPath })).rejects.toThrow('Invalid scope');
    const run = await executeQualityGateForCwd(root, {}, config);
    expect(run).toMatchObject({ kind: 'ran', result: { exitCode: 2 } });
  }
  expect(existsSync(join(other, '.aqg'))).toBe(false);
  for (const invalid of [
    { scope: '../app' },
    { boundaryFiles: { 'aqg/no-unknown-parameters': ['src/*.ts'] } },
    { fallow: { overrides: [{ files: ['src/**'], rules: { 'unused-files': 'off' } }] } },
  ]) {
    expect(() =>
      parseCliConfig(JSON.stringify({ projects: [{ root, entries, ...invalid }] })),
    ).toThrow();
  }
});
test('package lock selects npm ci for missing dependencies', async () => {
  const root = await projects.makeTempDirectory('npm-project-');
  await writeFile(join(root, 'package-lock.json'), '{}');
  const result = verifyProjectDependenciesInstalled(root, {
    dependencies: { 'missing-pkg': '1.0.0' },
  });
  expect(result?.opaqueText).toContain('npm ci');
});

test('Valibot boundaries require parsing, reject guards and enforce the chosen absence type', async () => {
  const root = await projects.createTypeScriptProject('export-value/src/index.ts');
  await symlink(resolve('node_modules'), join(root, 'node_modules'));
  const source = [
    "import * as v from 'valibot';",
    'export function read(input: unknown) {return v.parse(v.string(),input);}',
    "export function guard(input: unknown): input is string {return typeof input==='string';}",
    'export function leak(input: unknown) {return input;}',
    'export type Good=string|null;',
    'export type Bad=string|undefined;',
    'let parser = v.parse;',
    'parser = () => { throw new Error(); };',
    'export function bypass(input: unknown) {return parser(v.string(),input);}',
    'const readValue = v.parse;',
    'export function alias(input: unknown) {return readValue(v.string(),input);}',
  ].join('\n');
  await writeFile(join(root, 'src/index.ts'), source);
  await writeFile(
    join(root, 'src/second.ts'),
    'export function leak(input: unknown){return input;}',
  );
  const request = {
    projectRoot: root,
    entries: ['src/index.ts'],
    presetConfig: { baseline: { unknownParameters: 'boundary-parse', allowedAbsence: 'null' } },
  };
  for (const option of [{ allowedAbsence: null }, { unknownParameters: 'invalid' }]) {
    const invalid = await executeVerify({
      ...request,
      presetConfig: { baseline: { ...request.presetConfig.baseline, ...option } },
    });
    expect(invalid.exitCode).toBe(2);
    expect(invalid.opaqueText).toContain(Object.keys(option)[0] ?? 'presetConfig');
  }
  const result = await executeVerify(request, onlyOxlint);
  const unknown = 'aqg/no-unknown-parameters';
  expect(
    result.diagnostics
      .filter((d) => d.ruleId === unknown)
      .map((d) => d.location?.line)
      .sort(),
    verifyPresentedText(result),
  ).toEqual([1, 3, 4, 9]);
  expect(
    result.diagnostics
      .filter((d) => d.ruleId === 'aqg/no-nullish-except-undefined')
      .map((d) => d.location?.line),
  ).toEqual([6]);
  const valid = await executeVerify(
    { ...request, boundaryFiles: { [unknown]: ['src/index.ts'] } },
    onlyOxlint,
  );
  expect(
    valid.diagnostics.filter((d) => d.ruleId === unknown).map((d) => d.location?.path),
  ).toEqual(['src/second.ts']);
  expect(valid.diagnostics.some((d) => d.ruleId === 'aqg/no-nullish-except-undefined')).toBe(true);
  const invalidFiles: Record<string, string[]>[] = [
    { [unknown]: ['missing.ts'] },
    { 'no-debugger': ['src/index.ts'] },
  ];
  for (const boundaryFiles of invalidFiles) {
    expect((await executeVerify({ ...request, boundaryFiles })).exitCode).toBe(2);
  }
}, 15000);
