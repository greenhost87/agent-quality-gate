#!/usr/bin/env bun

import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'bun';
import { analyzerIntegrity } from './analyzer-integrity.js';
import packageJson from '#package' with { type: 'json' };
import { createCli, reportCommandError, runCli } from '#system/process/command/command.js';
import { readBytesFileSync, readTextFile, writeTextFile } from '#system/process/files/files.js';
import { releasePlatform, standaloneArchiveName } from '#system/distribution/platform.js';
import { contentHash } from '#system/presets/parse-preset-manifest.js';
import { collectStandalonePresets, standalonePresetImports } from './standalone-presets.js';
import { releasePathPrefixesOption } from './build-release-package.js';
import { pinnedTarballPath } from '../install-local/download-release.js';
import { runRequired } from '../run-required/run-required.js';

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));

type StandaloneOptions = { pathPrefixes: string; embedPreset: string[] };

async function buildStandalone(options: StandaloneOptions): Promise<void> {
  const platform = releasePlatform();
  const workspace = await mkdtemp(join(tmpdir(), 'aqg-standalone-build-'));
  const packageRoot = join(workspace, 'package');
  const artifacts = join(REPO_ROOT, 'artifacts');
  try {
    runRequired(
      'tar',
      ['-xzf', pinnedTarballPath(artifacts, packageJson.version), '-C', workspace],
      REPO_ROOT,
      true,
    );
    const manifests = await collectStandalonePresets(packageRoot, options.embedPreset);
    runRequired('bun', ['install', '--production', '--ignore-scripts'], packageRoot, true);
    await writeTextFile(
      join(packageRoot, 'standalone.json'),
      `${JSON.stringify({ version: packageJson.version, platform, presets: [...manifests.keys()] }, null, 2)}\n`,
    );
    const payload = join(workspace, 'runtime.tar.gz');
    runRequired(
      'tar',
      [
        '-czf',
        payload,
        '--exclude=package/docs',
        '--exclude=package/README.md',
        ...[...manifests.keys()].map((name) => `--exclude=package/dist/presets/${name}/README.md`),
        '--exclude=package/node_modules/*/README.md',
        '--exclude=package/node_modules/*/readme.md',
        '-C',
        workspace,
        'package',
      ],
      REPO_ROOT,
      true,
    );
    const payloadHash = contentHash(readBytesFileSync(payload));
    const binaryName = `aqg-${packageJson.version}-${platform}`;
    const binary = join(artifacts, binaryName);
    const integrity = analyzerIntegrity(await readTextFile(join(REPO_ROOT, 'bun.lock')), platform);
    const compiled = await build({
      entrypoints: [join(REPO_ROOT, 'system/distribution/standalone.ts')],
      target: 'bun',
      format: 'esm',
      minify: true,
      bytecode: true,
      optimize: { bytecode: true },
      define: {
        AQG_STANDALONE: 'true',
        AQG_ANALYZER_INTEGRITY: JSON.stringify(integrity),
        AQG_PATH_PREFIXES: String(options.pathPrefixes === 'on'),
      },
      compile: {
        outfile: binary,
        autoloadPackageJson: true,
        autoloadTsconfig: true,
      },
      plugins: [
        {
          name: 'embed-aqg-distribution',
          setup(plugin) {
            plugin.onLoad({ filter: /\/distribution\/embedded-presets\.ts$/u }, () => ({
              loader: 'js',
              contents: `export const embeddedPresets = new Map(${JSON.stringify([...manifests])});${standalonePresetImports(packageRoot)}`,
            }));
            plugin.onLoad({ filter: /\/distribution\/embedded-package\.ts$/u }, () => ({
              loader: 'ts',
              contents: `import path from ${JSON.stringify(payload)} with { type: 'file' };\nexport const embeddedPackage = { path, sha256: ${JSON.stringify(payloadHash)} };\n`,
            }));
          },
        },
      ],
    });
    if (!compiled.success) throw new Error(compiled.logs.map(String).join('\n'));
    const name = standaloneArchiveName(packageJson.version, platform);
    const archive = join(artifacts, name);
    const transportRoot = join(workspace, 'transport');
    await mkdir(join(transportRoot, 'package'), { recursive: true });
    await cp(binary, join(transportRoot, 'package', 'aqg'));
    runRequired('tar', ['-czf', archive, '-C', transportRoot, 'package'], REPO_ROOT, true);
    for (const asset of [binaryName, name]) {
      const path = join(artifacts, asset);
      await writeTextFile(`${path}.sha256`, `${contentHash(readBytesFileSync(path))}  ${asset}\n`);
    }
    process.stdout.write(`Standalone release: ${archive}\n`);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const program = createCli('build:standalone')
    .description(
      'Build a ready-to-run AQG archive for the current platform from build:release output',
    )
    .addOption(releasePathPrefixesOption())
    .option('--embed-preset <presets...>', 'Include extra preset names or directory paths', []);
  await runCli(program, process.argv.slice(2), program.helpInformation(), async () => {
    await buildStandalone(program.opts<StandaloneOptions>());
  });
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    reportCommandError('build:standalone', error instanceof Error ? error : String(error));
    process.exitCode = 1;
  }
}
