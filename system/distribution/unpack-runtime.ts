import { chmod, mkdir, mkdtemp, rename, rm, stat, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Archive, file, sleep } from 'bun';
import { agentQualityGateHome } from '../config/agent-quality-gate-home.js';
import { contentHash } from '../presets/parse-preset-manifest.js';
import { embeddedPackage as distribution } from './embedded-package.js';
import { initializeStandalonePackageRoot } from './standalone-runtime.js';
import { validateStandaloneResources } from './validate-package.js';

async function cachedRuntime(root: string, hash: string): Promise<boolean> {
  try {
    if ((await file(join(root, '.ready')).text()) !== hash) return false;
    await validateStandaloneResources(root);
    return true;
  } catch {
    return false;
  }
}

// Serialize only the final check and rename. A crashed publisher can leave an empty lock.
async function acquirePublishLock(lock: string, root: string) {
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      await mkdir(lock);
      return true;
    } catch (error) {
      if (
        !(error instanceof Error && 'code' in error && error.code === 'EEXIST') ||
        Date.now() > deadline
      )
        throw error;
      if (await cachedRuntime(root, distribution.sha256)) return false;
      const info = await stat(lock).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs > 10000) await rmdir(lock).catch(() => undefined);
      await sleep(25);
    }
  }
}

async function publishRuntime(workspace: string, root: string) {
  const lock = root + '.lock';
  if (!(await acquirePublishLock(lock, root))) return;
  try {
    if (await cachedRuntime(root, distribution.sha256)) return;
    try {
      await rename(root, join(workspace, 'damaged'));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    await rename(join(workspace, 'package'), root);
  } finally {
    await rmdir(lock);
  }
}

/** Publish complete trees atomically so simultaneous MCP/hook starts can share one cache. */
export async function prepareStandaloneRuntime(): Promise<void> {
  if (distribution.path === '') throw new Error('AQG executable has no embedded distribution');
  const parent = join(agentQualityGateHome(), 'runtime');
  const root = join(parent, distribution.sha256);
  if (!(await cachedRuntime(root, distribution.sha256))) {
    await mkdir(parent, { recursive: true });
    const workspace = await mkdtemp(join(parent, '.unpack-'));
    try {
      const bytes = await file(distribution.path).bytes();
      if (contentHash(bytes) !== distribution.sha256)
        throw new Error('AQG embedded distribution checksum mismatch');
      await new Archive(bytes).extract(workspace);
      const staged = join(workspace, 'package');
      await validateStandaloneResources(staged);
      await chmod(staged, 0o700);
      await file(join(staged, '.ready')).write(distribution.sha256);
      await publishRuntime(workspace, root);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }
  initializeStandalonePackageRoot(root);
}
