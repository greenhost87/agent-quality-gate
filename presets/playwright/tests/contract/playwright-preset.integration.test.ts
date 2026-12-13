import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { preflight } from 'agent-quality-gate/internal/presets/playwright/check.ts';

const tempDirectories: string[] = [];

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempDirectories.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map(async (root) => rm(root, { recursive: true, force: true })),
  );
});

describe('playwright config preflight', () => {
  it('accepts a nested config selected relative to the scope', async () => {
    const root = await makeTempDirectory('playwright-preflight-');
    await mkdir(join(root, 'web/e2e'), { recursive: true });
    await writeFile(join(root, 'web/browser-test.config.ts'), 'export default {};\n');
    const options = { e2eDirectory: 'web/e2e' };
    const result = await preflight?.(root, options);
    expect(result?.diagnostics[0]?.message).toContain(
      'set presets.playwright.configPath to web/playwright.config.ts',
    );
    expect(
      await preflight?.(root, { ...options, configPath: 'web/browser-test.config.ts' }),
    ).toBeUndefined();
  });

  it('requires the selected config to be a file inside the scope', async () => {
    const root = await makeTempDirectory('playwright-preflight-');
    const outside = await makeTempDirectory('playwright-outside-scope-');
    const basename = 'browser-test.config.ts';
    await writeFile(join(root, 'playwright.config.ts'), 'export default {};\n');
    const options = { configPath: basename };
    expect((await preflight?.(root, options))?.exitCode).toBe(1);
    await writeFile(join(outside, basename), 'export default {};\n');
    await symlink(join(outside, basename), join(root, basename));
    expect((await preflight?.(root, options))?.exitCode).toBe(1);
  });
});
