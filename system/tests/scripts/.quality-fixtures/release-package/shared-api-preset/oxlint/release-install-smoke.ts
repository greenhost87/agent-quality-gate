export default {
  meta: { name: 'release-install-smoke' },
  rules: {
    example: {
      meta: { type: 'problem', schema: [], messages: { example: 'Embedded preset detected' } },
      create(context: { report(issue: { node: unknown; messageId: string }): void }) {
        return {
          Program(node: unknown) {
            context.report({ node, messageId: 'example' });
          },
        };
      },
    },
  },
};
