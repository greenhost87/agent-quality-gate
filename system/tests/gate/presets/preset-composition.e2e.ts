import { file as bunFile } from 'bun';
import { copyFile, mkdir, mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readTextFile, writeTextFile } from '#system/process/files/files.ts';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.ts';
import { inventoryExecutable } from '#system/native-tools/ui-inventory.ts';
import { withSourcePackageResolution } from '#system/scripts/source-package-resolution/source-package-resolution.ts';
import { runRequired } from '#system/scripts/run-required/run-required.ts';

import { describe, expect, it } from 'bun:test';

import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { SHIPPED_PRESET_NAMES, resolvePresetContract } from '#system/presets/preset-catalog.ts';
import type { PresetProjectDependency } from '#system/presets/preset-contract.types.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.integration.ts';

useIsolatedAgentQualityGateHome();

const { tempDirectories } = useTrackedTempDirectories();

function dependencySections(dependencies: readonly PresetProjectDependency[]): {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
} {
  const sections: {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  } = {
    dependencies: {},
    devDependencies: {},
  };
  for (const dependency of dependencies) {
    sections[dependency.section][dependency.name] = dependency.version;
  }
  if (dependencies.length > 0) {
    sections.devDependencies['@types/bun'] = '1.4.0';
  }
  return sections;
}

type CompositionCase = { presets: string[]; database?: { engine: string; driver?: string } };

function compositionCases(): CompositionCase[] {
  return [
    { presets: SHIPPED_PRESET_NAMES.filter((name) => name !== 'database-sqlite') },
    { presets: SHIPPED_PRESET_NAMES.filter((name) => name !== 'database') },
    { presets: ['config', 'database'] },
    { presets: ['config', 'database-sqlite'] },
    { presets: ['database'], database: { engine: 'sqlite' } },
    { presets: ['database'], database: { engine: 'postgres', driver: 'pg' } },
    { presets: ['database'], database: { engine: 'postgres', driver: 'postgres.js' } },
  ];
}

const fixtureRoot = join(import.meta.dir, '../.quality-fixtures/preset-composition');

async function installSharedDependencies(root: string): Promise<void> {
  const contract = await resolvePresetContract(
    SHIPPED_PRESET_NAMES.filter((name) => name !== 'database-sqlite'),
  );
  // Keep the installed fixture on the minimum versions required by the presets.
  expect(await bunFile(join(fixtureRoot, 'package.json')).json()).toMatchObject({
    ...dependencySections(contract.dependencies),
    ignoreScripts: contract.ignoreScripts,
  });
  runRequired(
    'bun',
    ['install', '--no-save', '--config=' + join(import.meta.dir, '../../../../bunfig.toml')],
    fixtureRoot,
    false,
  );
  await symlink(join(fixtureRoot, 'node_modules'), join(root, 'node_modules'));
}

async function createProject(
  root: string,
  contract: Awaited<ReturnType<typeof resolvePresetContract>>,
  variant: string,
): Promise<string> {
  const cwd = join(root, contract.names.join('-') + variant);
  const sections = dependencySections(contract.dependencies);
  if (contract.names.includes('database')) {
    sections.devDependencies['bun-types'] = '1.4.0';
  }
  await mkdir(join(cwd, 'src'), { recursive: true });
  await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'));
  await writeTextFile(
    join(cwd, 'package.json'),
    `${JSON.stringify(
      {
        name: `preset-composition-${contract.names.join('-')}`,
        private: true,
        type: 'module',
        ...(contract.ignoreScripts.length > 0 ? { ignoreScripts: contract.ignoreScripts } : {}),
        ...sections,
      },
      null,
      2,
    )}\n`,
  );
  await writeTextFile(
    join(cwd, 'tsconfig.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          module: 'Preserve',
          moduleResolution: 'Bundler',
          noEmit: true,
          paths: { '@/*': ['./*'] },
          skipLibCheck: true,
          strict: true,
          target: 'ES2022',
          ...(contract.dependencies.length > 0 || contract.names.includes('database-sqlite')
            ? {
                typeRoots: [join(root, 'node_modules', '@types'), join(root, 'node_modules')],
                types:
                  contract.names.includes('database') || contract.names.includes('database-sqlite')
                    ? ['node', 'bun-types']
                    : ['node'],
              }
            : {}),
        },
        include: ['src/**/*.ts', 'system/**/*.ts', 'tests/**/*.ts', 'scripts/**/*.ts'],
      },
      null,
      2,
    )}\n`,
  );
  await writeTextFile(join(cwd, 'src', 'index.ts'), 'export const value = 1;\n');
  if (contract.names.includes('playwright-scenarios')) {
    await copyFile(join(fixtureRoot, 'playwright.config.ts'), join(cwd, 'playwright.config.ts'));
  }
  for (const file of contract.files.filter((file) => file.exampleOnly !== true)) {
    const destinationAbsolute = join(cwd, file.destination);
    await mkdir(dirname(destinationAbsolute), { recursive: true });
    await copyFile(file.absoluteSource, destinationAbsolute);
  }
  return cwd;
}

describe('preset composition', () => {
  it('passes verification for every compatible complete set and dependent pair', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aqg-preset-composition-'));
    tempDirectories.push(root);
    await installSharedDependencies(root);
    const nativeReport = await readTextFile(join(fixtureRoot, 'native-report.json'));

    for (const { presets, database } of compositionCases()) {
      const presetConfig: Record<string, object> = {};
      if (database) presetConfig.database = database;
      if (presets.includes('layout'))
        presetConfig.layout = { testColocation: { policy: 'application' } };
      const contract = await resolvePresetContract(presets, undefined, presetConfig);
      const cwd = await createProject(root, contract, database?.driver ?? database?.engine ?? '');
      const entries = ['src/index.ts'];
      for (const { destination, exampleOnly } of contract.files) {
        if (!exampleOnly && /\.[cm]?[jt]sx?$/u.test(destination)) entries.push(destination);
      }
      let nativeRuns = 0;
      const verified = await withSourcePackageResolution(async () =>
        executeVerify(
          {
            projectRoot: cwd,
            entries,
            presets,
            presetConfig,
            fallowIgnoreDependencies: ['valibot', '@testcontainers/postgresql', 'testcontainers'],
          },
          async (options) => {
            if (options.name !== 'agent-ui-inventory') return runNodeProcess(options);
            // The composition fixture has no JSX; analyzer installation is covered separately.
            expect(options.runtime).toBe('native');
            expect(options.args).toEqual([inventoryExecutable(), cwd]);
            nativeRuns += 1;
            return { exitCode: 0, stdout: nativeReport, stderr: '' };
          },
        ),
      );
      expect(verified.exitCode, `${contract.names.join(' + ')}: ${JSON.stringify(verified)}`).toBe(
        0,
      );
      expect(nativeRuns).toBe(contract.names.includes('playwright-scenarios') ? 1 : 0);
    }
  }, 120_000);
});
