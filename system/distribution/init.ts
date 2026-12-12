import {
  existsSync,
  lstatSync,
  realpathSync,
  readFileSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { YAML } from 'bun';
import * as v from 'valibot';
import { defaultGlobalConfigPath, parseCliConfig } from '../config/global-config/global-config.js';
import { isConfiguredWorkspaceRoot } from '../config/linked-checkout/linked-checkout.js';
import { verifyCli } from './verify-cli.js';

const deps = v.optional(v.record(v.string(), v.unknown()), {});
const manifest = v.object({ dependencies: deps, devDependencies: deps });
function detect(entries?: string[]) {
  const root = process.cwd();
  const pkg = existsSync('package.json')
    ? v.parse(v.pipe(v.string(), v.parseJson(), manifest), readFileSync('package.json', 'utf8'))
    : undefined;
  const packages = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const presets: Record<string, object> = {};
  if ('next' in packages) presets.nextjs = {};
  if ('@playwright/test' in packages) {
    presets.playwright = {};
  }
  const paths =
    entries ??
    [
      'src/index',
      'src/main',
      'index',
      'main',
      'src/app/page',
      'app/page',
      'pages/index',
      'src/pages/index',
      'src/server',
      'server',
    ]
      .flatMap((base) =>
        ['ts', 'tsx', 'js', 'jsx', 'mjs', 'mts', 'cjs'].map((ext) => base + '.' + ext),
      )
      .filter((path) => existsSync(join(root, path)));
  if (!paths.length) throw new Error('No entry detected. Specify aqg init --entry src/app.ts');
  return {
    root,
    entries: paths,
    ...('jest' in packages
      ? { testRunner: 'jest' }
      : 'vitest' in packages
        ? { testRunner: 'vitest' }
        : {}),
    presets,
  };
}
export async function initialize(options: { entry?: string[]; yes?: boolean; dryRun?: boolean }) {
  const file = defaultGlobalConfigPath();
  const path = lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()
    ? realpathSync(file)
    : file;
  const read = () => (existsSync(path) ? readFileSync(path, 'utf8') : 'projects: []\n');
  const original = read();
  const config = parseCliConfig(original);
  if (isConfiguredWorkspaceRoot(process.cwd(), config.projects))
    throw new Error('Project already registered. Run aqg doctor.');
  const project = detect(options.entry);
  const block = YAML.stringify([project], null, 2)
    .trimEnd()
    .split('\n')
    .map((line) => '  ' + line)
    .join('\n');
  const updated = original.replace(
    /^projects:[ \t]*(?:\[[ \t]*\])?[ \t]*(#.*)?$/mu,
    (_line, comment: string | undefined) =>
      'projects:' + (comment ? ' ' + comment : '') + '\n' + block,
  );
  if (!parseCliConfig(updated).projects.some((item) => item.root === project.root))
    throw new Error('Use a block list under projects in the AQG configuration.');
  process.stdout.write(block + '\n');
  if (options.dryRun) return;
  if (
    !options.yes &&
    (!process.stdin.isTTY || !confirm('Register this project and run verification?'))
  )
    throw new Error('No changes. Use --yes to register.');
  mkdirSync(dirname(path), { recursive: true });
  if (read() !== original) throw new Error('Config changed. Retry init.');
  const tmp = path + '.' + crypto.randomUUID();
  writeFileSync(tmp, updated, { flag: 'wx', mode: 0o600 });
  renameSync(tmp, path);
  await verifyCli({});
}
