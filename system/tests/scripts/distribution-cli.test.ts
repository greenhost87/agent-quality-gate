import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { compareDebt } from '#system/distribution/debt.js';

const cli = resolve(import.meta.dir, '../../distribution/cli.ts');
let base: string, home: string, root: string, config: string, entry: string;
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'aqg cli ')));
  home = join(base, 'home');
  root = join(base, 'app');
  config = join(home, 'config.yaml');
  entry = join(root, 'src/index.ts');
  mkdirSync(home);
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(entry, 'export const value = 1;\n');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
function run(...args: string[]) {
  const child = Bun.spawnSync([process.execPath, cli, ...args], {
    cwd: root,
    env: { ...process.env, HOME: home, AGENT_QUALITY_GATE_HOME: home },
    stdin: 'ignore',
  });
  return { code: child.exitCode, text: child.stdout.toString(), error: child.stderr.toString() };
}
test('CLI separates missing project, malformed configuration and successful verification', () => {
  expect(run('verify', '--json').code).toBe(4);
  const invalid = 'projects: [';
  writeFileSync(config, invalid);
  const result = run('verify', '--json');
  expect(result.code).toBe(2);
  expect(result.text + result.error).not.toContain(home);
  expect(JSON.parse(result.text).status).toBe('invalid_config');
  expect(run('init', '--yes').code).not.toBe(0);
  expect(readFileSync(config, 'utf8')).toBe(invalid);
  writeFileSync(config, '# owner\nprojects: []\n');
  expect(run('init', '--yes').code).toBe(0);
  expect(readFileSync(config, 'utf8')).toContain('# owner');
  expect(run('init', '--yes').code).not.toBe(0);
  expect(run('verify', '--new-only').code).toBe(2);
});
test('init previews a nested project without changing its parent policy', () => {
  const parent =
    'projects:\n  - root: ' + JSON.stringify(base) + '\n    entries: [app/src/index.ts]\n';
  writeFileSync(config, parent);
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ dependencies: { next: '1', jest: '1', '@playwright/test': '1' } }),
  );
  const preview = run('init', '--dry-run');
  expect(preview.text + preview.error).not.toContain(home);
  expect(preview.text).toContain('nextjs');
  expect(preview.text).toContain('testRunner: jest');
  expect(preview.text).toContain('playwright:');
  expect(preview.text).not.toContain('playwright-scenarios');
  expect(readFileSync(config, 'utf8')).toBe(parent);
});
test('audit finds lint and hygiene violations and compares a full snapshot', () => {
  writeFileSync(config, JSON.stringify({ projects: [{ root, entries: ['src/index.ts'] }] }));
  writeFileSync(
    entry,
    '// eslint-disable-next-line no-debugger\ndebugger;\nexport const value = 1;\n',
  );
  writeFileSync(join(root, 'src/unused.ts'), 'export const unused = 2;\n');
  const audit = run('audit', '--json');
  expect(audit.code).toBe(1);
  const items = JSON.parse(audit.text).diagnostics;
  expect(items).toContainEqual(expect.objectContaining({ ruleId: 'no-debugger' }));
  expect(items).toContainEqual(expect.objectContaining({ source: 'fallow' }));
  expect(run('debt', 'snapshot').code).toBe(2);
  return compareDebt(root, items, true, home).then(() => {
    expect(run('verify', '--new-only').code).toBe(0);
    writeFileSync(entry, readFileSync(entry, 'utf8') + 'debugger;\n');
    const delta = run('verify', '--new-only', '--json');
    expect(delta.code).toBe(1);
    expect(JSON.parse(delta.text).diagnostics).toHaveLength(1);
    expect(JSON.parse(run('report', '--json').text).rules['no-debugger']).toBeGreaterThan(0);
  });
});
test('a failed preset preflight blocks snapshot replacement and comparison', async () => {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ peerDependencies: { '@playwright/test': '1.66.0' } }),
  );
  writeFileSync(
    config,
    JSON.stringify({
      projects: [
        { root, entries: ['src/index.ts'], baselinePreset: false, presets: ['playwright'] },
      ],
    }),
  );
  const audit = JSON.parse(run('audit', '--json').text);
  expect(audit.diagnostics).toMatchObject([{ ruleId: 'playwright/config' }]);
  await compareDebt(root, audit.diagnostics, true, home);
  expect(run('debt', 'snapshot').code).toBe(1);
  expect(run('verify', '--new-only').code).toBe(1);
  expect((await compareDebt(root, audit.diagnostics, false, home)).known).toBe(1);
});

test('report isolates sessions and project history', () => {
  writeFileSync(config, JSON.stringify({ projects: [{ root, entries: ['src/index.ts'] }] }));
  mkdirSync(join(home, 'stats'));
  const row = { path: root, t: Math.floor(Date.now() / 1000), ms: 15, r: 1, session: 'a' };
  writeFileSync(
    join(home, 'stats/verify-runs.jsonl'),
    [row, { ...row, session: 'b' }, { ...row, r: 0 }, { ...row, path: base }]
      .map((item) => JSON.stringify(item))
      .join('\n') + '\n{',
  );
  const doctor = JSON.parse(run('doctor', '--json').text);
  expect(doctor.presets).toContain('baseline');
  expect(doctor.latest).toMatchObject({ ...row, r: 0 });
  expect(JSON.parse(run('report', '--last', '7d', '--json').text)).toMatchObject({
    runs: 3,
    firstRetry: 1,
    pending: 1,
  });
});

test('verify --cwd checks all scopes and prefixes findings with the package path', () => {
  const other = join(base, 'second');
  mkdirSync(other);
  writeFileSync(join(other, 'index.ts'), 'debugger; export const value=1;');
  writeFileSync(
    config,
    JSON.stringify({
      projects: [
        { root: base, scope: 'app', entries: ['src/index.ts'] },
        { root: base, scope: 'second', entries: ['index.ts'] },
      ],
    }),
  );
  const result = run('verify', '--cwd', base, '--json');
  expect(result.code).toBe(1);
  expect(JSON.parse(result.text)).toMatchObject({
    projectRoot: realpathSync(base),
    diagnostics: [{ ruleId: 'no-debugger', location: { path: 'second/index.ts' } }],
  });
  expect(run('verify', '--cwd', join(base, 'missing'), '--json').code).toBe(2);
}, 15000);
