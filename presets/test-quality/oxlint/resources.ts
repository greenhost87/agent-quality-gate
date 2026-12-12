import { relative } from 'node:path';
import { defineRule, type Context, type ESTree } from '@oxlint/plugins';
import { binding, literal } from './bindings.ts';

const RELEASE = /(?:^|[/.-])release(?:[/.-]|$)/u;
const INTEGRATION = /(?:^|[/.])(?:integration|e2e|pw)(?:[/.]|$)/u;
const BOOTSTRAP = /(?:^|\/)setup\/[^/]+\.bootstrap\.[cm]?[jt]s$/u;
const PROCESS =
  /^(?:bun\.spawn(?:Sync)?|child_process\.(?:spawn|exec|execFile|fork)(?:Sync)?|execa\.(?:execa|execaSync))$/u;
const FILES =
  /^(?:bun\.write|fs(?:\/promises|\.promises)?\.(?:mkdtemp|mkdir|writeFile|appendFile|copyFile|cp|createWriteStream)(?:Sync)?)$/u;
const NETWORK =
  /^(?:fetch|bun\.connect|https?\.(?:get|request)|net\.(?:connect|createConnection))$/u;
const INSTALL =
  /(?:^|[\s;&|])(?:[^\s]*\/)?(?:bun|npm|pnpm|yarn)\s+(?:add|i|install|ci)(?:[\s;&|]|$)/u;

function filePath(context: Context) {
  return relative(context.cwd, context.filename).replaceAll('\\', '/');
}

export function unitFile(context: Context) {
  const path = filePath(context);
  return !INTEGRATION.test(path) && !RELEASE.test(path) && !BOOTSTRAP.test(path);
}

function command(node: ESTree.Node | undefined): string {
  if (node?.type === 'ObjectExpression') {
    for (const prop of node.properties) {
      if (prop.type === 'Property' && prop.key.type === 'Identifier' && prop.key.name === 'cmd')
        return command(prop.value);
    }
  }
  if (node?.type === 'ArrayExpression')
    return node.elements.map((item) => literal(item ?? undefined) ?? '?').join(' ');
  return literal(node) ?? '';
}

function install(context: Context, node: ESTree.CallExpression) {
  if (!PROCESS.test(binding(context, node.callee) ?? '')) return false;
  const [tool, args] = node.arguments;
  return INSTALL.test(command(tool) + ' ' + command(args));
}

export const noTestInstall = defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      install:
        'Install dependencies once before tests. Test package installation in a release suite.',
    },
  },
  createOnce(context) {
    return {
      before: () => !RELEASE.test(filePath(context)),
      CallExpression(node) {
        if (install(context, node)) context.report({ node, messageId: 'install' });
      },
      TaggedTemplateExpression(node) {
        if (
          binding(context, node.tag) === 'bun.$' &&
          INSTALL.test(node.quasi.quasis[0]?.value.raw ?? '')
        )
          context.report({ node, messageId: 'install' });
      },
    };
  },
});

export const noUnitIo = defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      process:
        'Call the implementation directly. Put process and container checks in an integration suite.',
      files:
        'Use in-memory data or a read-only fixture. Put filesystem mutations in an integration suite.',
      network: 'Keep network calls in an integration suite.',
    },
  },
  createOnce(context) {
    return {
      before: () => unitFile(context),
      CallExpression(node) {
        const name = binding(context, node.callee) ?? '';
        if (PROCESS.test(name) && !install(context, node))
          context.report({ node, messageId: 'process' });
        if (FILES.test(name)) context.report({ node, messageId: 'files' });
        if (NETWORK.test(name)) context.report({ node, messageId: 'network' });
      },
      TaggedTemplateExpression(node) {
        if (
          binding(context, node.tag) === 'bun.$' &&
          !INSTALL.test(node.quasi.quasis[0]?.value.raw ?? '')
        )
          context.report({ node, messageId: 'process' });
      },
      NewExpression(node) {
        if (
          /^(?:@testcontainers\/[^.]+|testcontainers)\.\w*Container$/u.test(
            binding(context, node.callee) ?? '',
          )
        )
          context.report({ node, messageId: 'process' });
      },
    };
  },
});
