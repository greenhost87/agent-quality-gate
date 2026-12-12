import { expect, test } from 'bun:test';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { executeVerify } from 'agent-quality-gate/shared/verify';

const presetRoot = join(import.meta.dir, '../..');

test('the optional Next.js preset reports a raw image in the UI group', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'aqg-nextjs-smoke-'));
  const previousHome = process.env.AGENT_QUALITY_GATE_HOME;
  const home = join(workspace, 'home');
  const projectRoot = join(workspace, 'project');
  const entry = 'app/page.tsx';
  try {
    await mkdir(join(home, 'presets'), { recursive: true });
    await symlink(presetRoot, join(home, 'presets', 'nextjs'));
    process.env.AGENT_QUALITY_GATE_HOME = home;

    await mkdir(projectRoot);
    await Promise.all([
      cp(join(presetRoot, '.quality-fixtures/no-img-element/invalid'), join(projectRoot, 'app'), {
        recursive: true,
      }),
      writeFile(join(projectRoot, 'package.json'), '{"name":"nextjs-smoke","type":"module"}\n'),
      writeFile(
        join(projectRoot, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve' } }),
      ),
    ]);

    const result = await executeVerify({
      projectRoot,
      entries: [entry],
      presets: ['nextjs'],
      lintGroups: ['ui', 'lint'],
    });
    expect(result).toMatchObject({
      exitCode: 1,
      deferredCount: 1, // The ordinary no-debugger finding stays in the later lint group.
      diagnostics: [
        {
          source: 'oxlint',
          ruleId: 'nextjs/no-img-element',
          severity: 'error',
          location: { path: entry },
        },
      ],
    });
    expect(result.failures ?? []).toEqual([]);
  } finally {
    if (previousHome === undefined) delete process.env.AGENT_QUALITY_GATE_HOME;
    else process.env.AGENT_QUALITY_GATE_HOME = previousHome;
    await rm(workspace, { recursive: true, force: true });
  }
});
