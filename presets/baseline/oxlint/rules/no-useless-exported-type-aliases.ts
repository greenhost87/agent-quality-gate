import { defineRule } from '@oxlint/plugins';

import { exportedTypeAliasVisitor } from 'agent-quality-gate/internal/presets/baseline/oxlint/ast.ts';

export default defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      uselessAlias: 'Do not export a type alias that only renames another type.',
    },
  },
  createOnce(context) {
    return exportedTypeAliasVisitor((declaration) => {
      if (
        declaration.typeAnnotation.type === 'TSTypeReference' &&
        declaration.typeAnnotation.typeName.type === 'Identifier' &&
        declaration.typeAnnotation.typeArguments == null
      ) {
        context.report({ node: declaration.id, messageId: 'uselessAlias' });
      }
    });
  },
});
