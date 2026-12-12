import { defineRule, type ESTree } from '@oxlint/plugins';

import { unwrapExpression, walkAst } from 'agent-quality-gate/shared/oxlint';
import {
  mayCallTestMock,
  isExternalTestModule,
  testImportOrigin,
  type TestOriginResolver,
  type TestImportOrigin,
} from 'agent-quality-gate/internal/presets/baseline/oxlint/test-substitution-bindings.ts';
import { createTestContextFilter, testFileOptions } from './no-inline-multiline-test-data.ts';

import {
  staticPropertyName,
  staticStringValue,
} from 'agent-quality-gate/internal/presets/baseline/oxlint/ast.ts';

function isObjectMutation(node: ESTree.CallExpression): boolean {
  const callee = node.callee;
  return (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    ['Object', 'Reflect'].includes(callee.object.name) &&
    ['assign', 'defineProperty', 'defineProperties', 'set', 'deleteProperty'].includes(
      staticPropertyName(callee.property, callee.computed) ?? '',
    )
  );
}

function mockOperation(origin: TestImportOrigin | undefined) {
  const path = origin?.members.join('.');
  if (origin?.source === 'bun:test') return path;
  if (origin?.source !== 'vitest') return undefined;
  if (path === 'vi.spyOn') return 'spyOn';
  return path === 'vi.mock' || path === 'vi.doMock' ? 'mock.module' : undefined;
}

type Mutation = { node: ESTree.Node; target: ESTree.Node; includeInstances: boolean };

function mutationRoot(target: ESTree.Node, includeInstances: boolean): string | undefined {
  let node = unwrapExpression(target);
  for (;;) {
    if (node.type === 'MemberExpression') {
      node = unwrapExpression(node.object);
    } else if (
      includeInstances &&
      (node.type === 'CallExpression' || node.type === 'NewExpression')
    ) {
      node = unwrapExpression(node.callee);
    } else {
      return node.type === 'Identifier' ? node.name : undefined;
    }
  }
}

// Names only exclude impossible targets. The scope lookup still resolves shadowed names.
function possibleTargets(
  program: ESTree.Program,
  declarations: readonly ESTree.VariableDeclarator[],
  includeInstances: boolean,
) {
  const names = new Set<string>();
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue;
    for (const specifier of statement.specifiers) names.add(specifier.local.name);
  }
  for (const { id, init } of declarations) {
    if (init === null || mutationRoot(init, includeInstances) === undefined) continue;
    if (id.type === 'Identifier') {
      names.add(id.name);
      continue;
    }
    walkAst(id, (node) => {
      if (node.type === 'Identifier') names.add(node.name);
    });
  }
  return names;
}

export default defineRule({
  meta: {
    type: 'problem',
    schema: [testFileOptions],
    messages: {
      production:
        'Do not replace production code in tests. Exercise real modules and DAO operations; substitute only external boundaries.',
      module:
        'Module replacements must target a statically known external package or builtin, never project modules or unresolved aliases.',
    },
  },
  createOnce(context) {
    const isTestContext = createTestContextFilter(context);
    let resolver: TestOriginResolver;
    let inspectMocks = false;
    const declarations: ESTree.VariableDeclarator[] = [];
    const mutations: Mutation[] = [];

    function checkMutation(
      node: ESTree.Node,
      target: ESTree.Node | undefined,
      includeInstances = false,
    ): void {
      if (target === undefined) {
        return;
      }
      if (!inspectMocks) {
        mutations.push({ node, target, includeInstances });
        return;
      }
      reportOwned({ node, target, includeInstances });
    }

    function reportOwned({ node, target, includeInstances }: Mutation) {
      const origin = testImportOrigin(resolver, target);
      if (
        origin !== undefined &&
        (includeInstances || !origin.constructed) &&
        !isExternalTestModule(origin.source, context.filename)
      ) {
        context.report({ node, messageId: 'production' });
      }
    }
    return {
      before() {
        if (!isTestContext()) {
          return false;
        }
        declarations.length = 0;
        mutations.length = 0;
        resolver = { context };
        inspectMocks = mayCallTestMock(context);
        return undefined;
      },
      VariableDeclarator(node) {
        if (!inspectMocks && node.init !== null) declarations.push(node);
      },
      CallExpression(node) {
        const method = inspectMocks
          ? mockOperation(testImportOrigin(resolver, node.callee))
          : undefined;
        if (method === 'spyOn') checkMutation(node, node.arguments[0], true);
        if (method === 'mock.module') {
          const target = node.arguments[0];
          const source = staticStringValue(
            target?.type === 'ImportExpression' ? target.source : (target ?? null),
          );
          if (source === null || !isExternalTestModule(source, context.filename))
            context.report({ node, messageId: 'module' });
        }
        if (isObjectMutation(node)) {
          checkMutation(node, node.arguments[0]);
        }
      },
      AssignmentExpression(node) {
        checkMutation(
          node,
          node.left,
          node.right.type === 'ArrowFunctionExpression' || node.right.type === 'FunctionExpression',
        );
      },
      UpdateExpression(node) {
        checkMutation(node, node.argument);
      },
      UnaryExpression(node) {
        if (node.operator === 'delete') {
          checkMutation(node, node.argument);
        }
      },
      after() {
        if (!mutations.length) return;
        // A callback can reference an alias declared later in the file.
        const names = possibleTargets(
          context.sourceCode.ast,
          declarations,
          mutations.some((mutation) => mutation.includeInstances),
        );
        for (const mutation of mutations) {
          const root = mutationRoot(mutation.target, mutation.includeInstances);
          if (root !== undefined && names.has(root)) reportOwned(mutation);
        }
      },
    };
  },
});
