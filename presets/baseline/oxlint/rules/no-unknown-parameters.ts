import * as v from 'valibot';
import {
  testImportOrigin,
  type TestOriginResolver,
} from 'agent-quality-gate/internal/presets/baseline/oxlint/test-substitution-bindings.ts';
import { defineRule, type ESTree } from '@oxlint/plugins';

import {
  functionParamVisitors,
  astParentOf,
  paramTypeAnnotation,
  walkAst,
} from 'agent-quality-gate/shared/oxlint';

function hasTypePredicateReturn(node: ESTree.Node): boolean {
  if (
    node.type !== 'ArrowFunctionExpression' &&
    node.type !== 'FunctionDeclaration' &&
    node.type !== 'FunctionExpression'
  ) {
    return false;
  }
  return node.returnType?.typeAnnotation.type === 'TSTypePredicate';
}

function isParsedParameter(resolver: TestOriginResolver, owner: ESTree.Node, param: ESTree.Node) {
  if (param.type !== 'Identifier') return false;
  const variable = resolver.context.sourceCode.getScope(owner).set.get(param.name);
  if (!variable?.references.length) return false;
  return variable.references.every((ref) => {
    const call = astParentOf(ref.identifier);
    if (call?.type !== 'CallExpression' || call.arguments[1] !== ref.identifier) return false;
    const origin = testImportOrigin(resolver, call.callee);
    return (
      origin?.source === 'valibot' &&
      !origin.constructed &&
      ['parse', 'safeParse', 'parseAsync', 'safeParseAsync'].includes(origin.members.join('.'))
    );
  });
}

function reportUnknownInType(
  context: { report: (diagnostic: { node: ESTree.Node; messageId: string }) => void },
  node: ESTree.Node,
): void {
  walkAst(node, (child) => {
    if (child.type === 'TSUnknownKeyword') {
      context.report({ node: child, messageId: 'unknown' });
    }
  });
}

export default defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { mode: { enum: ['type-guard-only', 'boundary-parse'] } },
        additionalProperties: false,
      },
    ],
    messages: {
      boundary:
        'Pass unknown input directly to Valibot parse or safeParse. Do not use a type guard.',
      unknown: 'Do not use unknown in ordinary implementation parameters.',
    },
  },
  createOnce(context) {
    let resolver: TestOriginResolver | undefined;
    return {
      before() {
        const source = context.sourceCode.text;
        if (!source.includes('unknown') && !source.includes('\\u')) return false;
        resolver = v.is(v.object({ mode: v.literal('boundary-parse') }), context.options[0])
          ? { context, immutableAliasesOnly: true }
          : undefined;
        return undefined;
      },
      ...functionParamVisitors((params, owner) => {
        if (!resolver && hasTypePredicateReturn(owner)) {
          return;
        }
        for (const param of params) {
          const typeNode = paramTypeAnnotation(param);
          if (resolver && typeNode?.type === 'TSUnknownKeyword') {
            if (hasTypePredicateReturn(owner) || !isParsedParameter(resolver, owner, param))
              context.report({ node: typeNode, messageId: 'boundary' });
            continue;
          }
          if (typeNode != null) {
            reportUnknownInType(context, typeNode);
          }
        }
      }),
    };
  },
});
