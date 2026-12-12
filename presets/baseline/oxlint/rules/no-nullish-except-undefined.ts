import { defineRule, type ESTree } from '@oxlint/plugins';
import * as v from 'valibot';
import { astParentOf } from 'agent-quality-gate/shared/oxlint';
import { nullishAbsenceVisitors } from 'agent-quality-gate/internal/presets/baseline/oxlint/nullish-absence.ts';

export default defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { allowed: { enum: ['null', 'undefined'] } },
        additionalProperties: false,
      },
    ],
    messages: {
      nonUndefinedAbsence:
        'Only `T | undefined` absence or standalone `void` returns are allowed, found: {{forms}}.',
      nonNullAbsence:
        'Only `T | null` absence or standalone `void` returns are allowed, found: {{forms}}.',
    },
  },
  createOnce(context) {
    return nullishAbsenceVisitors(context, (forms, node) => {
      const allowNull = v.is(v.object({ allowed: v.literal('null') }), context.options[0]);
      if (
        !forms.has(allowNull ? 'undefined' : 'null') &&
        !forms.has('optional') &&
        (!forms.has('void') || isStandaloneVoidReturn(node))
      )
        return undefined;
      return {
        messageId: allowNull ? 'nonNullAbsence' : 'nonUndefinedAbsence',
        forms: [...forms].sort().join(', '),
      };
    });
  },
});
function isStandaloneVoidReturn(node: ESTree.Node): boolean {
  if (node.type !== 'TSTypeAnnotation') {
    return false;
  }
  const owner = astParentOf(node);
  if (!owner || !('returnType' in owner) || owner.returnType !== node) {
    return false;
  }
  let type = node.typeAnnotation;
  while (type.type === 'TSParenthesizedType') {
    type = type.typeAnnotation;
  }
  return type.type === 'TSVoidKeyword';
}
