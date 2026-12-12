import { defineRule, type ESTree } from '@oxlint/plugins';

import {
  isExternalModule,
  JEST_GLOBALS,
  jestMethod,
  jestModuleOrigin,
  propertyName,
  staticModuleSpecifier,
} from './jest-bindings.ts';

function isObjectMutation(node: ESTree.CallExpression): boolean {
  const callee = node.callee;
  return (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    ['Object', 'Reflect'].includes(callee.object.name) &&
    ['assign', 'defineProperty', 'defineProperties', 'set', 'deleteProperty'].includes(
      propertyName(callee.property, callee.computed) ?? '',
    )
  );
}

export default defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      production:
        'Do not replace production code in tests. Exercise real implementations and substitute only external boundaries.',
      module:
        'Module replacements must target a statically known external package or builtin, never project modules or unresolved aliases.',
    },
  },
  createOnce(context) {
    function reportOwned(
      node: ESTree.Node,
      target: ESTree.Node | undefined,
      includeInstances = false,
    ): void {
      if (target === undefined) {
        return;
      }
      const origin = jestModuleOrigin(context, target);
      if (
        origin !== undefined &&
        origin.source !== JEST_GLOBALS &&
        (includeInstances || !origin.constructed) &&
        !isExternalModule(origin.source, context.filename)
      ) {
        context.report({ node, messageId: 'production' });
      }
    }
    return {
      CallExpression(node) {
        const method = jestMethod(jestModuleOrigin(context, node.callee));
        if (method === 'spyOn') {
          reportOwned(node, node.arguments[0], true);
        }
        if (method === 'replaceProperty' || isObjectMutation(node)) {
          reportOwned(node, node.arguments[0]);
        }
        if (
          method !== undefined &&
          ['mock', 'doMock', 'setMock', 'unstable_mockModule'].includes(method)
        ) {
          const source = staticModuleSpecifier(node.arguments[0]);
          if (source === undefined || !isExternalModule(source, context.filename)) {
            context.report({ node, messageId: 'module' });
          }
        }
      },
      AssignmentExpression(node) {
        reportOwned(
          node,
          node.left,
          node.right.type === 'ArrowFunctionExpression' || node.right.type === 'FunctionExpression',
        );
      },
      UpdateExpression(node) {
        reportOwned(node, node.argument);
      },
      UnaryExpression(node) {
        if (node.operator === 'delete') {
          reportOwned(node, node.argument);
        }
      },
    };
  },
});
