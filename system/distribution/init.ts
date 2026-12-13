import {
  existsSync,
  lstatSync,
  realpathSync,
  readFileSync,
  readdirSync,
  statSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { YAML } from 'bun';
import * as v from 'valibot';
import { defaultGlobalConfigPath, parseCliConfig } from '../config/global-config/global-config.js';
import {
  isConfiguredWorkspaceRoot,
  projectRegistrationLocation,
} from '../config/linked-checkout/linked-checkout.js';
import { loadOxcParser } from '../process/oxc-parser/oxc-parser.js';
import { verifyCli } from './verify-cli.js';

const deps = v.optional(v.record(v.string(), v.unknown()), {});
const manifest = v.object({ dependencies: deps, devDependencies: deps });
const sourceExtension = /\.[cm]?[jt]sx?$/u;

declare const HTMLRewriter: new () => HTMLRewriter;

function isFile(path: string) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

const ignoredDirectories = new Set(['node_modules', 'build', 'dist', 'coverage', 'vendor', 'tmp']);

function moduleFiles(root: string, directory = '', depth = 0): string[] {
  const files: string[] = [];
  for (const item of readdirSync(join(root, directory), { withFileTypes: true })) {
    if (item.name.startsWith('.')) continue;
    const path = join(directory, item.name);
    if (item.isFile() && item.name.endsWith('.module.ts')) files.push(path);
    if (!item.isDirectory() || depth >= 2 || ignoredDirectories.has(item.name)) continue;
    if (!existsSync(join(root, path, 'package.json')))
      files.push(...moduleFiles(root, path, depth + 1));
  }
  return files;
}

function nestEntry(root: string) {
  const candidates = moduleFiles(root);
  if (candidates.length === 0) return undefined;
  const parser = loadOxcParser();
  const modules = candidates.filter((path) => {
    const parsed = parser.parseSync(path, readFileSync(join(root, path), 'utf8'));
    if (parsed.errors.length) return false;
    const aliases = new Set<string>();
    for (const statement of parsed.program.body) {
      if (statement.type !== 'ImportDeclaration' || statement.source.value !== '@nestjs/common')
        continue;
      for (const specifier of statement.specifiers) {
        if (
          specifier.type === 'ImportSpecifier' &&
          specifier.imported.type === 'Identifier' &&
          specifier.imported.name === 'Module'
        )
          aliases.add(specifier.local.name);
      }
    }
    return parsed.program.body.some((statement) => {
      const declaration =
        statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
          ? statement.declaration
          : statement;
      return (
        declaration?.type === 'ClassDeclaration' &&
        declaration.decorators.some(
          ({ expression }) =>
            expression.type === 'CallExpression' &&
            expression.callee.type === 'Identifier' &&
            aliases.has(expression.callee.name),
        )
      );
    });
  });
  return modules.length === 1 ? modules[0] : undefined;
}

function viteEntry(root: string) {
  const html = join(root, 'index.html');
  const pkg = join(root, 'package.json');
  if (!isFile(html) || !isFile(pkg)) return undefined;
  const result = v.safeParse(
    v.pipe(v.string(), v.parseJson(), manifest),
    readFileSync(pkg, 'utf8'),
  );
  if (
    !result.success ||
    !('vite' in { ...result.output.dependencies, ...result.output.devDependencies })
  )
    return undefined;
  const entries = new Set<string>();
  new HTMLRewriter()
    .on('script[type=module][src]', {
      element(element) {
        const src = element.getAttribute('src') ?? '';
        const path = src.replace(/^(?:\/|\.\/)/u, '');
        if (
          /^(?:[\w-]+\/)*[\w.-]+$/u.test(path) &&
          sourceExtension.test(path) &&
          isFile(join(root, path))
        )
          entries.add(path);
      },
    })
    .transform(readFileSync(html, 'utf8'));
  return entries.size === 1 ? [...entries][0] : undefined;
}

function additionalEntries(root: string, paths: string[]) {
  const vite = viteEntry(root);
  if (vite) paths.push(vite);
  if (!paths.length) {
    const nest = nestEntry(root);
    if (nest) paths.push(nest);
  }
  if (paths.length) {
    const nested = readdirSync(root, { withFileTypes: true })
      .filter(
        (item) =>
          item.isDirectory() && !ignoredDirectories.has(item.name) && !item.name.startsWith('.'),
      )
      .flatMap((item) => {
        const entry = viteEntry(join(root, item.name));
        return entry ? [item.name + '/' + entry] : [];
      });
    if (nested.length === 1) paths.push(...nested);
  }
  return [...new Set(paths)];
}

function detect(entries?: string[]) {
  const cwd = process.cwd();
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
      .filter((path) => isFile(join(cwd, path)));
  const detected = entries ?? additionalEntries(cwd, paths);
  if (!detected.length) throw new Error('No entry detected. Specify aqg init --entry src/app.ts');
  return {
    ...projectRegistrationLocation(cwd),
    entries: detected,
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
  if (updated === original)
    throw new Error('Use a block list under projects in the AQG configuration.');
  parseCliConfig(updated);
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
