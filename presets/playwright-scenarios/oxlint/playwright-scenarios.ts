import { dirname, isAbsolute, resolve } from 'node:path';

import {
  definePlugin,
  defineRule,
  eslintCompatPlugin,
  type Context,
  type ESTree,
} from '@oxlint/plugins';
import * as v from 'valibot';

const OptionsSchema = v.object({
  helperPath: v.optional(v.string(), 'tests/support/aqg-scenario.helpers.ts'),
  scenarioDirectory: v.optional(v.string(), 'tests/e2e'),
});
const e2eSpecPattern = /(?:^|\/)[^/]+\.pw\.[jt]sx?$/u;
const scenarioSpecPattern = /(?:^|\/)[^/]+\.scenario\.pw\.[jt]sx?$/u;
const forbiddenScenarioMethods = new Set(['describe', 'fail', 'fixme', 'only', 'skip', 'step']);

function projectPath(context: Context): string {
  const root = context.cwd.replaceAll('\\', '/');
  const filename = context.filename.replaceAll('\\', '/');
  return filename.startsWith(`${root}/`) ? filename.slice(root.length + 1) : filename;
}

function staticName(node: ESTree.Node): string | null {
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  return null;
}

function importSource(node: ESTree.ImportDeclaration): string | null {
  return typeof node.source.value === 'string' ? node.source.value : null;
}

function isFunction(node: ESTree.Node | undefined): boolean {
  return node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression';
}

function isManagedHelperImport(context: Context, source: string, helperPath: string): boolean {
  if (!source.startsWith('.')) {
    return false;
  }
  const filename = isAbsolute(context.filename)
    ? context.filename
    : resolve(context.cwd, context.filename);
  const imported = resolve(dirname(filename), source);
  const candidate = /\.[cm]?[jt]sx?$/u.test(imported) ? imported : `${imported}.ts`;
  return candidate === resolve(context.cwd, helperPath);
}

function reportDirectRunnerImports(context: Context, node: ESTree.ImportDeclaration): boolean {
  if (importSource(node) !== '@playwright/test') {
    return false;
  }
  for (const specifier of node.specifiers) {
    if (specifier.type !== 'ImportSpecifier' || staticName(specifier.imported) === 'test') {
      context.report({ node: specifier, messageId: 'directRunner' });
    }
  }
  return true;
}

function importsManagedScenario(
  context: Context,
  node: ESTree.ImportDeclaration,
  helperPath: string,
): boolean {
  const source = importSource(node);
  if (source === null || !isManagedHelperImport(context, source, helperPath)) {
    return false;
  }
  let found = false;
  for (const specifier of node.specifiers) {
    if (specifier.type !== 'ImportSpecifier' || staticName(specifier.imported) !== 'scenario') {
      continue;
    }
    if (specifier.local.name === 'scenario') {
      found = true;
    } else {
      context.report({ node: specifier, messageId: 'helperImport' });
    }
  }
  return found;
}

export const scenarioContract = defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          helperPath: { type: 'string' },
          scenarioDirectory: { type: 'string' },
        },
      },
    ],
    messages: {
      directRunner:
        'Playwright scenario specs must use scenario from aqg-scenario.helpers.ts, not the raw Playwright test runner.',
      helperImport:
        'Playwright scenario specs must import scenario without aliasing from aqg-scenario.helpers.ts.',
      missingScenario:
        'Playwright scenario specs must import the managed scenario helper and declare at least one scenario(id, body).',
      invalidCall:
        'Declare scenarios as scenario("lowercase.dotted-id", async ({ given, when, then }) => ...).',
      method:
        'Do not call scenario methods such as skip, only, fixme, describe, or step; declare executable scenarios directly.',
      reserved:
        'AQG phase metadata is reserved for the managed scenario helper; use given, when, and then.',
      scenarioFile:
        'Managed scenarios must be declared in tests/e2e/**/*.scenario.pw.ts; use the raw Playwright test runner in ordinary *.pw.ts specs.',
    },
  },
  createOnce(context) {
    let program: ESTree.Program | undefined;
    let importsScenario = false;
    let scenarioCalls = 0;
    let scenarioSpec = false;
    let helperPath = 'tests/support/aqg-scenario.helpers.ts';

    return {
      before() {
        const path = projectPath(context);
        const options = v.parse(OptionsSchema, context.options[0] ?? {});
        helperPath = options.helperPath;
        if (
          !(
            path === options.scenarioDirectory || path.startsWith(`${options.scenarioDirectory}/`)
          ) ||
          !e2eSpecPattern.test(path)
        ) {
          return false;
        }
        scenarioSpec = scenarioSpecPattern.test(path);
        return undefined;
      },
      Program(node) {
        program = node;
      },
      ImportDeclaration(node) {
        if (scenarioSpec && reportDirectRunnerImports(context, node)) {
          return;
        }
        if (importsManagedScenario(context, node, helperPath)) {
          importsScenario = true;
          if (!scenarioSpec) {
            context.report({ node, messageId: 'scenarioFile' });
          }
        }
      },
      Property(node) {
        if (staticName(node.key) === 'aqgPhase' || staticName(node.key) === 'aqgObligations') {
          context.report({ node, messageId: 'reserved' });
        }
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'scenario') {
          scenarioCalls += 1;
          if (node.arguments.length !== 2) {
            context.report({ node, messageId: 'invalidCall' });
            return;
          }
          const id = node.arguments[0];
          const body = node.arguments[1];
          const validId =
            id.type === 'Literal' &&
            typeof id.value === 'string' &&
            /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/u.test(id.value);
          if (!validId || !isFunction(body)) {
            context.report({ node, messageId: 'invalidCall' });
          }
          return;
        }
        if (
          node.callee.type === 'MemberExpression' &&
          !node.callee.computed &&
          node.callee.object.type === 'Identifier' &&
          node.callee.object.name === 'scenario' &&
          forbiddenScenarioMethods.has(staticName(node.callee.property) ?? '')
        ) {
          context.report({ node, messageId: 'method' });
        }
      },
      after() {
        if (scenarioSpec && program !== undefined && (!importsScenario || scenarioCalls === 0)) {
          context.report({ node: program, messageId: 'missingScenario' });
        }
      },
    };
  },
});

export const playwrightScenariosPlugin = {
  meta: { name: 'playwright-scenarios' },
  rules: { 'scenario-contract': scenarioContract },
};

export default eslintCompatPlugin(definePlugin(playwrightScenariosPlugin));
