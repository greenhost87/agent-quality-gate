import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import * as v from 'valibot';
import { readTextFile, writeTextFile } from '#system/process/files/files.js';

type InventorySetup = {
  workspace: string;
  prefix: string;
  project: string;
  gateHome: string;
  fixtures: string;
  invoke: (
    binary: string,
    args: string[],
  ) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
};
export async function checkInventory({ workspace, prefix, invoke }: InventorySetup) {
  const directory = join(workspace, 'unregistered UI project');
  await mkdir(directory, { recursive: true });
  await writeTextFile(
    join(directory, 'Save.tsx'),
    'export const Save = () => <button onClick={save}>Save</button>;\n',
  );
  const result = await invoke(join(prefix, 'aqg'), ['inventory', directory]);
  assert.equal(result.exitCode, 0, JSON.stringify(result));
  assert.equal(result.stderr, '');
  const row = v.object({
    file: v.string(),
    component: v.string(),
    interaction: v.string(),
    attribute: v.string(),
  });
  const report = v.parse(
    v.pipe(v.string(), v.parseJson(), v.object({ interactions: v.array(row) })),
    result.stdout,
  );
  assert.deepEqual(report.interactions, [
    { file: 'Save.tsx', component: 'button', interaction: 'click', attribute: 'onClick' },
  ]);
  console.log('PASS offline UI inventory in an unregistered directory');
}

export async function checkInventoryRequirement({
  project,
  prefix,
  gateHome,
  fixtures,
  invoke,
}: InventorySetup) {
  const config = join(gateHome, 'config.yaml');
  const current = await readTextFile(config);
  await writeTextFile(config, current + '    uiInventory: true\n');
  await writeTextFile(
    join(project, 'src/Admin.jsx'),
    'export const Admin = () => <button hidden>Delete</button>;\n',
  );
  const result = await invoke(join(prefix, 'aqg'), ['audit', '--json']);
  assert.equal(result.exitCode, 1, JSON.stringify(result));
  assert.match(result.stdout, /missing-playwright-test/);
  const tag = result.stdout.match(/@aqg:[a-f0-9]{20}/u)?.[0];
  assert.ok(tag, result.stdout);
  await mkdir(join(project, 'tests/e2e'), { recursive: true });
  await writeTextFile(
    join(project, 'tests/e2e/access.pw.ts'),
    (await readTextFile(join(fixtures, 'access.txt'))).replace('TAG', tag),
  );
  const linked = await invoke(join(prefix, 'aqg'), ['audit', '--json']);
  assert.ok(linked.exitCode === 0 || linked.exitCode === 1, JSON.stringify(linked));
  assert.doesNotMatch(linked.stdout, /missing-playwright-test/);
  await writeTextFile(config, current);
  console.log('PASS offline Playwright requirement and absence assertion');
}
