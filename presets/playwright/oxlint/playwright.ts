import {
  definePlugin,
  defineRule,
  eslintCompatPlugin,
  type Context,
  type ESTree,
} from '@oxlint/plugins';
import * as v from 'valibot';

import {
  isInConfiguredDirectory,
  PlaywrightOptionsSchema,
} from 'agent-quality-gate/internal/presets/playwright/playwright-options.ts';
import { externalNetworkOnly, staticName } from './external-network-only.ts';

const playwrightConfigPattern = /(?:^|\/)playwright\.config\.[cm]?[jt]s$/u;
const testApiNames = new Set(['test', 'it', 'describe']);
const browserLaunchNames = new Set(['chromium', 'firefox', 'webkit']);
const childProcessModules = new Set(['node:child_process', 'child_process']);
const daoImportPattern = /\.dao(?:\.[cm]?[jt]s)?$/u;
const databaseImportPattern = /(?:^|\/)system\/database(?:\/|$)/u;
const testDatabaseImportPattern = /(?:^|\/)testDatabase(?:\.[cm]?[jt]s)?$/u;
const playwrightSpecPattern = /(?:^|\/)[^/]+\.pw\.[jt]sx?$/u;
const otherSpecPattern = /\.(?:spec|test|e2e)\.[cm]?[jt]sx?$/u;
const testModifiers = new Set(['describe', 'only', 'skip', 'fixme', 'fail', 'serial', 'parallel']);

function declaresTest(node: ESTree.CallExpression, names: ReadonlySet<string>): boolean {
  if (names.size === 0) return false;
  let target: ESTree.Node = node.callee;
  while (target.type === 'MemberExpression') {
    const method = staticName(target.property, target.computed);
    if (!method || !testModifiers.has(method)) return false;
    target = target.object;
  }
  return target.type === 'Identifier' && names.has(target.name);
}

const playwrightBoundarySchema = [
  {
    type: 'object',
    additionalProperties: false,
    properties: {
      configPath: { type: 'string' },
      e2eDirectory: { type: 'string' },
      externalMockOrigins: { type: 'array', items: { type: 'string' } },
      processRunnerImports: { type: 'array', items: { type: 'string' } },
    },
  },
];

function normalizedFilename(context: Context): string {
  return context.filename.replaceAll('\\', '/');
}

function projectPath(context: Context): string {
  const root = context.cwd.replaceAll('\\', '/');
  const filename = normalizedFilename(context);
  return filename.startsWith(`${root}/`) ? filename.slice(root.length + 1) : filename;
}

function importSource(node: ESTree.ImportDeclaration): string | null {
  return typeof node.source.value === 'string' ? node.source.value : null;
}

function importedName(specifier: ESTree.Node): string | null {
  return specifier.type === 'ImportSpecifier' && specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : null;
}

function identifierName(node: ESTree.Node): string | null {
  return node.type === 'Identifier' ? node.name : null;
}

function objectProperty(object: ESTree.ObjectExpression, name: string): ESTree.Node | null {
  for (const property of object.properties) {
    if (property.type !== 'Property' || property.computed) {
      continue;
    }
    if (staticName(property.key) === name) {
      return property;
    }
  }
  return null;
}

function isDefineConfigCallee(node: ESTree.Node): boolean {
  if (identifierName(node) === 'defineConfig') {
    return true;
  }
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    staticName(node.property) === 'defineConfig'
  );
}

function configObjectFromDefaultExport(
  node: ESTree.ExportDefaultDeclaration,
): ESTree.ObjectExpression | null {
  const declaration = node.declaration;
  if (declaration.type === 'ObjectExpression') {
    return declaration;
  }
  if (
    declaration.type === 'CallExpression' &&
    isDefineConfigCallee(declaration.callee) &&
    declaration.arguments[0]?.type === 'ObjectExpression'
  ) {
    return declaration.arguments[0];
  }
  return null;
}

function hasBaseUrl(useProperty: ESTree.Node): boolean {
  if (useProperty.type !== 'Property') {
    return false;
  }
  const value = useProperty.value;
  return value.type === 'ObjectExpression' && objectProperty(value, 'baseURL') !== null;
}

function isPlaywrightConfigComplete(config: ESTree.ObjectExpression): boolean {
  const useProperty = objectProperty(config, 'use');
  return (
    objectProperty(config, 'webServer') !== null && useProperty !== null && hasBaseUrl(useProperty)
  );
}

function reportE2eImports(
  context: Context,
  node: ESTree.ImportDeclaration,
  processRunnerImports: ReadonlySet<string>,
): void {
  const source = importSource(node);
  if (source === 'bun:test') {
    for (const specifier of node.specifiers) {
      if (testApiNames.has(importedName(specifier) ?? '')) {
        context.report({ node: specifier, messageId: 'bunTest' });
      }
    }
  }
  if (source !== null && (childProcessModules.has(source) || processRunnerImports.has(source))) {
    context.report({ node: node.source, messageId: 'spawn' });
  }
  if (source !== null && testDatabaseImportPattern.test(source)) {
    context.report({ node: node.source, messageId: 'bunHook' });
  }
}

function reportBrowserLaunch(context: Context, node: ESTree.CallExpression): void {
  if (node.callee.type !== 'MemberExpression' || node.callee.computed) {
    return;
  }
  if (staticName(node.callee.property) !== 'launch') {
    return;
  }
  if (browserLaunchNames.has(identifierName(node.callee.object) ?? '')) {
    context.report({ node, messageId: 'launch' });
  }
}

function reportBunSpawn(context: Context, node: ESTree.MemberExpression): void {
  if (node.computed) {
    return;
  }
  if (identifierName(node.object) !== 'Bun' || staticName(node.property) !== 'spawn') {
    return;
  }
  context.report({ node, messageId: 'spawn' });
}

function reportBlackBoxImport(context: Context, node: ESTree.ImportDeclaration): void {
  const source = importSource(node);
  if (source === null) {
    return;
  }
  if (daoImportPattern.test(source)) {
    context.report({ node: node.source, messageId: 'dao' });
    return;
  }
  if (databaseImportPattern.test(source)) {
    context.report({ node: node.source, messageId: 'database' });
  }
}

export const e2eRunner = defineRule({
  meta: {
    type: 'problem',
    schema: playwrightBoundarySchema,
    messages: {
      bunTest: 'Playwright e2e must import test from @playwright/test, not bun:test.',
      launch:
        'Playwright e2e must use the page fixture; do not call chromium.launch, firefox.launch, or webkit.launch.',
      spawn:
        'Playwright e2e must not spawn the app server; declare webServer in the Playwright configuration.',
      filename: 'Playwright e2e specs must be named {{ directory }}/**/*.pw.ts.',
      bunHook:
        'Playwright e2e must not import the Bun test database helper; start the app through Playwright webServer.',
    },
  },
  createOnce(context) {
    let relativePath = '';
    let checkName = false;
    const testNames = new Set<string>();
    let e2eDirectory = '';
    let processRunnerImports: ReadonlySet<string> = new Set();
    return {
      before() {
        relativePath = projectPath(context);
        const options = v.parse(PlaywrightOptionsSchema, context.options[0] ?? {});
        e2eDirectory = options.e2eDirectory;
        processRunnerImports = new Set(options.processRunnerImports);
        if (
          relativePath === options.configPath ||
          !isInConfiguredDirectory(relativePath, e2eDirectory)
        ) {
          return false;
        }
        testNames.clear();
        checkName = !playwrightSpecPattern.test(relativePath);
        return undefined;
      },
      Program(node) {
        if (!checkName) return;
        if (otherSpecPattern.test(relativePath)) {
          context.report({ node, messageId: 'filename', data: { directory: e2eDirectory } });
          checkName = false;
          return;
        }
        for (const statement of node.body) {
          if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue;
          for (const specifier of statement.specifiers) {
            if (
              specifier.type === 'ImportSpecifier' &&
              specifier.importKind !== 'type' &&
              testApiNames.has(importedName(specifier) ?? '')
            ) {
              testNames.add(specifier.local.name);
            }
          }
        }
      },
      ImportDeclaration(node) {
        reportE2eImports(context, node, processRunnerImports);
      },
      CallExpression(node) {
        if (checkName && declaresTest(node, testNames)) {
          context.report({ node, messageId: 'filename', data: { directory: e2eDirectory } });
          checkName = false;
        }
        reportBrowserLaunch(context, node);
      },
      MemberExpression(node) {
        reportBunSpawn(context, node);
      },
    };
  },
});

export const e2eBlackBox = defineRule({
  meta: {
    type: 'problem',
    schema: playwrightBoundarySchema,
    messages: {
      dao: 'Playwright e2e must not import DAO modules; drive the app through the UI.',
      database: 'Playwright e2e must not import system/database; drive the app through the UI.',
    },
  },
  createOnce(context) {
    return {
      before() {
        const options = v.parse(PlaywrightOptionsSchema, context.options[0] ?? {});
        if (!isInConfiguredDirectory(projectPath(context), options.e2eDirectory)) {
          return false;
        }
        return undefined;
      },
      ImportDeclaration(node) {
        reportBlackBoxImport(context, node);
      },
    };
  },
});

export const playwrightConfig = defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: { configPath: { type: 'string' } },
      },
    ],
    messages: {
      required: 'Playwright config must set use.baseURL and webServer.',
    },
  },
  createOnce(context) {
    return {
      before() {
        const { configPath } = v.parse(PlaywrightOptionsSchema, context.options[0] ?? {});
        const filename = projectPath(context);
        if (
          configPath === undefined
            ? !playwrightConfigPattern.test(filename)
            : filename !== configPath
        ) {
          return false;
        }
        return undefined;
      },
      ExportDefaultDeclaration(node) {
        const config = configObjectFromDefaultExport(node);
        if (config === null || isPlaywrightConfigComplete(config)) {
          return;
        }
        context.report({ node, messageId: 'required' });
      },
    };
  },
});

export const playwrightPlugin = {
  meta: {
    name: 'playwright',
  },
  rules: {
    'e2e-runner': e2eRunner,
    'e2e-black-box': e2eBlackBox,
    'external-network-only': externalNetworkOnly,
    config: playwrightConfig,
  },
};

export default eslintCompatPlugin(definePlugin(playwrightPlugin));
