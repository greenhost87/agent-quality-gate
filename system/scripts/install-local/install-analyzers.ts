import { Archive, CryptoHasher, file } from 'bun';
import { constants } from 'node:fs';
import { access, chmod, lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  ANALYZERS,
  analyzerDirectory,
  analyzerExecutable,
  analyzerPackages,
  analyzerVersion,
  type Analyzer,
} from '#system/native-tools/analyzers.js';
import { releasePlatform } from '#system/distribution/platform.js';
import {
  installedInventoryPath,
  INVENTORY_SHA256,
  INVENTORY_VERSION,
} from '#system/native-tools/ui-inventory.js';
import {
  pathExists,
  readTextFile,
  writeBytesFile,
  writeTextFile,
} from '#system/process/files/files.js';
import { contentHash } from '#system/presets/parse-preset-manifest.js';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.js';

declare const AQG_ANALYZER_INTEGRITY: Readonly<Record<string, string>>;

// Oxlint invokes the backend with "headless". The npm launcher adds --lint via Node.
// The native package includes the compiler and its adjacent lib.*.d.ts files.
const LINT_LAUNCHER = '#!/bin/sh\nexec "${0%/*}/tsrs" --lint "$@"\n';

type Download = (url: string, options: { signal: AbortSignal }) => Promise<Response>;

async function downloadBytes(url: string, download: Download): Promise<Uint8Array> {
  const response = await download(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error('HTTP ' + String(response.status) + ' downloading ' + url);
  return new Uint8Array(await response.arrayBuffer());
}

async function extractPackage(
  pkg: string,
  version: string,
  integrity: string,
  staged: string,
  download: Download,
) {
  const url = 'https://registry.npmjs.org/' + pkg + '/-/' + basename(pkg) + '-' + version + '.tgz';
  const bytes = await downloadBytes(url, download);
  const digest = new CryptoHasher('sha512').update(bytes).digest('base64');
  if ('sha512-' + digest !== integrity) throw new Error('Archive checksum mismatch for ' + pkg);
  const target = join(staged, 'node_modules', pkg);
  await mkdir(dirname(target), { recursive: true });
  await new Archive(bytes).extract(staged);
  await rename(join(staged, 'package'), target);
}

/** Check the whole installed tree only during installation, never during verify. */
async function treeDigest(root: string): Promise<string> {
  const hash = new CryptoHasher('sha256');
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  const paths = files
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      if (!entry.isFile()) throw new Error('Unexpected tool directory entry: ' + entry.name);
      return join(entry.parentPath, entry.name);
    })
    .sort();
  for (const path of paths) {
    hash.update(path.slice(root.length)).update('\0');
    hash.update(CryptoHasher.hash('sha256', await file(path).bytes()));
  }
  return hash.digest('hex');
}

type Tool = Analyzer | 'agent-ui-inventory';

function toolVersion(name: Tool): string {
  return name === 'agent-ui-inventory' ? INVENTORY_VERSION : analyzerVersion(name);
}

async function validateTool(name: Tool, executable: string): Promise<void> {
  if (name === 'tsrs') await access(executable + '-lint', constants.X_OK);
  const version = toolVersion(name);
  const result = await runNodeProcess({
    name,
    args: [executable, '--version'],
    runtime: name === 'oxlint' ? undefined : 'native',
    timeoutMs: 15_000,
    failurePrefix: 'Cannot start ',
  });
  const matches =
    name === 'agent-ui-inventory'
      ? result.stdout.trim() === name + ' ' + version
      : result.stdout.split(/[\s,()]+/u).includes(version);
  if (result.exitCode !== 0 || !matches) {
    throw new Error(
      'Expected ' + name + ' ' + version + ', got ' + (result.stderr || result.stdout).trim(),
    );
  }
}

async function installed(name: Analyzer, root: string, fingerprint: string): Promise<boolean> {
  try {
    const saved = await readTextFile(join(root, '.ready'));
    if (saved !== fingerprint + (await treeDigest(join(root, 'node_modules')))) return false;
    await validateTool(name, analyzerExecutable(name, root));
    return true;
  } catch {
    return false;
  }
}

export async function installAnalyzer(
  name: Analyzer,
  integrity: Readonly<Record<string, string>>,
  home?: string,
  download: Download = fetch,
): Promise<void> {
  const root = analyzerDirectory(name, home);
  const packages = analyzerPackages(name).map((pkg) => {
    const sri = integrity[pkg];
    if (!sri) throw new Error('Missing checksum for ' + pkg);
    return { pkg, sri };
  });
  const fingerprint = packages.map((p) => p.sri).join('\n') + '\n';
  if (await installed(name, root, fingerprint)) return;
  await mkdir(dirname(root), { recursive: true });
  const workspace = await mkdtemp(join(dirname(root), '.install-'));
  const staged = join(workspace, 'staged');
  try {
    for (const { pkg, sri } of packages)
      await extractPackage(pkg, analyzerVersion(name), sri, staged, download);
    const executable = analyzerExecutable(name, staged);
    await chmod(executable, 0o755);
    if (name === 'tsrs') {
      await writeTextFile(executable + '-lint', LINT_LAUNCHER);
      await chmod(executable + '-lint', 0o755);
    }
    await validateTool(name, executable);
    await writeTextFile(
      join(staged, '.ready'),
      fingerprint + (await treeDigest(join(staged, 'node_modules'))),
    );
    const previous = join(workspace, 'previous');
    const replacing = await pathExists(root);
    if (replacing) {
      if (await installed(name, root, fingerprint)) return;
      await rename(root, previous);
    }
    try {
      await rename(staged, root);
    } catch (error) {
      if (await installed(name, root, fingerprint)) return;
      if (replacing) await rename(previous, root);
      throw error;
    }
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

export async function installInventory(
  home?: string,
  download: Download = fetch,
  checksum = INVENTORY_SHA256[releasePlatform()],
): Promise<void> {
  const platform = releasePlatform();
  const asset = `agent-ui-inventory-${INVENTORY_VERSION}-${platform}`;
  if (!checksum) throw new Error('Missing SHA-256 for ' + asset);
  const executable = installedInventoryPath(home);
  try {
    if (
      (await lstat(executable)).isFile() &&
      contentHash(await file(executable).bytes()) === checksum
    ) {
      await validateTool('agent-ui-inventory', executable);
      return;
    }
  } catch {
    // Missing or unusable installation. Check the replacement before changing the current file.
  }
  const url = `https://github.com/greenhost87/agent-ui-inventory/releases/download/v${INVENTORY_VERSION}/${asset}`;
  const bytes = await downloadBytes(url, download);
  if (contentHash(bytes) !== checksum) throw new Error('SHA-256 checksum mismatch for ' + asset);
  const root = dirname(executable);
  await mkdir(root, { recursive: true });
  const workspace = await mkdtemp(join(root, '.install-'));
  try {
    const staged = join(workspace, 'agent-ui-inventory');
    await writeBytesFile(staged, bytes);
    await chmod(staged, 0o755);
    await validateTool('agent-ui-inventory', staged);
    await rename(staged, executable);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

export async function installAnalyzers(): Promise<void> {
  for (const name of [...ANALYZERS, 'agent-ui-inventory'] as const) {
    try {
      if (name === 'agent-ui-inventory') await installInventory();
      else await installAnalyzer(name, AQG_ANALYZER_INTEGRITY);
    } catch (error) {
      throw new Error('Cannot install ' + name + ' ' + toolVersion(name) + ': ' + String(error), {
        cause: error,
      });
    }
  }
}
