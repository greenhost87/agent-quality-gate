import { existsSync } from 'node:fs';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { writeTextFile } from '#system/process/files/files.ts';

import { describe, expect, it } from 'bun:test';

import { verifyProjectDependenciesInstalled } from '#system/gate/preflight/project-install.ts';
import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { packagedAssetsDirectory } from '#system/config/packaged-assets/packaged-assets.ts';
import { readOxlintConfig } from '#system/config/verify-config-files/verify-config-files.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import {
  expectVerifyFailureText,
  expectVerifySuccessText,
} from '#system/tests/support/verify-assertions.ts';
import { readFixture } from '#system/tests/support/fixture-files.ts';
import {
  EXECUTE_VERIFY_FIXTURES_ROOT,
  runCleanProjectVerify,
  useExecuteVerifyProjects,
} from '#system/tests/support/execute-verify-fixture.ts';

import { verifyPresentedText } from '#system/tests/support/verify-result-text.ts';
import {
  cacheRecordingFallowRunner,
  onlyFallow,
  onlyOxlint,
  stubVerifyTools,
} from './verify-phases-helpers.js';

async function installWorkspaceOxlintConfig(cwd: string): Promise<void> {
  const config = await readFixture(
    EXECUTE_VERIFY_FIXTURES_ROOT,
    'oxlint-config-off-debugger/oxlint.config.ts',
  );
  await writeTextFile(join(cwd, 'oxlint.config.ts'), config);
}

const IGNORED_PATHS = (readOxlintConfig(packagedAssetsDirectory()).ignorePatterns ?? []).map(
  (pattern) => (pattern.endsWith('/**') ? pattern.slice(0, -3) : pattern),
);

function ignoredDirectoryPaths(): string[] {
  return IGNORED_PATHS.filter((path) => {
    if (path.startsWith('!')) return false;
    if (path === '.*') {
      return true;
    }
    const name = path.split('/').at(-1) ?? path;
    return name.startsWith('.') || !name.includes('.');
  });
}

useIsolatedAgentQualityGateHome();
const projects = useExecuteVerifyProjects();
const { createTypeScriptProject, makeTempDirectory, runVerifyWithLauncher } = projects;

describe('verify', () => {
  it('reports missing runtime and development dependencies but skips optional dependencies', () => {
    const result = verifyProjectDependenciesInstalled(EXECUTE_VERIFY_FIXTURES_ROOT, {
      dependencies: { 'missing-runtime-pkg': '1.0.0' },
      devDependencies: { 'missing-dev-pkg': '1.0.0' },
      optionalDependencies: { optional: '1.0.0' },
    });
    expect(result?.exitCode).toBe(1);
    expect(result?.opaqueText).toContain('project dependencies are not installed');
    expect(result?.opaqueText).toContain(
      'missing from node_modules: missing-dev-pkg, missing-runtime-pkg',
    );
    expect(result?.opaqueText).toContain("install them with your project's package manager");
    expect(result?.opaqueText).not.toContain('optional');
  });

  it('ignores locked roots, dot directories, symlinks and project-specific exclusions', async () => {
    const cwd = await createTypeScriptProject('export-public-value/src/index.ts');
    const fixture = (name: string) => readFixture(EXECUTE_VERIFY_FIXTURES_ROOT, name);
    const generated = await fixture('ignored-paths/generated.txt');
    const target = await makeTempDirectory('quality-gate-dot-directory-target-');
    await writeTextFile(join(target, 'generated.ts'), generated);
    await symlink(target, join(cwd, '.worktree'), 'dir');
    for (const directory of ignoredDirectoryPaths()) {
      await writeTextFile(
        join(cwd, directory === '.*' ? '.metadata' : directory, 'generated.ts'),
        generated,
      );
    }
    const checkout = join(cwd, '.worktrees/feature');
    await writeTextFile(
      join(checkout, 'generated.ts'),
      await fixture('dot-checkout-generated/generated.ts'),
    );
    await writeTextFile(join(checkout, 'invalid.ts'), 'const = ;\n');
    await writeTextFile(join(checkout, 'unused.ts'), await fixture('fallow-unused/unused.ts'));
    await writeTextFile(
      join(cwd, 'src/testdata/generated.ts'),
      await fixture('ignored-project-directory/generated.ts'),
    );
    await installWorkspaceOxlintConfig(cwd);
    const result = await executeVerify({
      projectRoot: cwd,
      entries: ['src/index.ts'],
      ignorePatterns: ['src/testdata/**'],
    });
    expectVerifySuccessText(result);
    expect(existsSync(join(cwd, '.fallowrc.json'))).toBe(false);
  });

  it('enforces locked rules even under nested names excluded at the project root', async () => {
    const cwd = await createTypeScriptProject('locked-rules-directive/src/index.ts');
    await installWorkspaceOxlintConfig(cwd);
    const source = await readFixture(EXECUTE_VERIFY_FIXTURES_ROOT, 'nested-src-index/index.ts');
    const paths = IGNORED_PATHS.map((path) =>
      join('src', path === '.*' ? '.hidden' : path, 'index.ts'),
    );
    for (const path of paths) await writeTextFile(join(cwd, path), source);
    const invalid = ['.invalid.ts', 'migrations/001-invalid.ts'];
    for (const path of invalid) await writeTextFile(join(cwd, path), 'const = ;\n');
    const result = await executeVerify(
      { projectRoot: cwd, entries: ['src/index.ts'], collectAll: true },
      onlyOxlint,
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        ruleId: 'no-debugger',
        location: expect.objectContaining({ path: 'src/index.ts' }),
      }),
    );
    const directives = result.diagnostics
      .filter(({ ruleId }) => ruleId === 'aqg/no-oxlint-disable-directives')
      .map(({ location }) => location?.path);
    expect(directives).toEqual(expect.arrayContaining(paths));
    expectVerifyFailureText(result, ...invalid);
  });

  it('prints only actionable Fallow findings', async () => {
    const cwd = await createTypeScriptProject('fallow-workflow-import/src/index.ts');
    await writeTextFile(
      join(cwd, 'src', 'workflows.dao.ts'),
      await readFixture(
        EXECUTE_VERIFY_FIXTURES_ROOT,
        'fallow-workflow-import/src/workflows.dao.ts',
      ),
    );

    await writeTextFile(
      join(cwd, 'worktrees/feature/unused.ts'),
      await readFixture(EXECUTE_VERIFY_FIXTURES_ROOT, 'fallow-unused/unused.ts'),
    );
    const result = await runVerifyWithLauncher(cwd, onlyFallow);
    const outputLines = verifyPresentedText(result).split('\n');
    expectVerifyFailureText(result, 'unused-class-member', 'worktrees/feature/unused.ts');
    expect(verifyPresentedText(result)).toContain('workflows.dao.ts');
    expect(outputLines.some((line) => line.startsWith('vital-signs:'))).toBe(false);
    expect(outputLines.some((line) => line.startsWith('file-score:'))).toBe(false);
  });

  it('points each Fallow launch at its .aqg/cache/fallow cache', async () => {
    const cacheEnvs: string[] = [];
    const configCacheDirs: Array<string | undefined> = [];

    const { cwd, result } = await runCleanProjectVerify(
      projects,
      stubVerifyTools({ fallow: cacheRecordingFallowRunner(cacheEnvs, configCacheDirs) }),
    );

    expect(result.exitCode).toBe(0);
    // First launch on the `combined` cache, dupes launch on the `dupes` cache.
    expect(cacheEnvs).toEqual([
      join(cwd, '.aqg', 'cache', 'fallow', 'combined'),
      join(cwd, '.aqg', 'cache', 'fallow', 'dupes'),
    ]);
    expect(configCacheDirs).toEqual([undefined, undefined]);
  });
});
