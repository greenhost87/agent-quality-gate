import { defineRule, type ESTree } from '@oxlint/plugins';

import { findHandmadeJsonExportedReturns } from './handmade-export-returns.ts';
import { scanHandmadeJsonSchemas } from './handmade-json-schema.ts';
import { collectTypeTables, findHandmadeJsonTypeNames } from './handmade-json-shape.ts';

export const noHandmadeJsonTypes = defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      handmadeType: 'Replace generic JSON types and schemas with v.InferOutput<typeof Schema>.',
    },
  },
  createOnce(context) {
    return {
      Program(program) {
        const sourceText = context.sourceCode.text;
        const tables = collectTypeTables(program);
        const reported = new Set<ESTree.Node>();
        const report = (node: ESTree.Node): void => {
          if (reported.has(node)) {
            return;
          }
          reported.add(node);
          context.report({ node, messageId: 'handmadeType' });
        };
        for (const id of findHandmadeJsonTypeNames(tables).values()) {
          report(id);
        }
        const schemas = scanHandmadeJsonSchemas(program, sourceText);
        for (const id of schemas.reported.values()) {
          report(id);
        }
        const returns = findHandmadeJsonExportedReturns(program, tables, schemas.looseSchemaNames);
        for (const id of returns.values()) {
          report(id);
        }
      },
    };
  },
});

export type TypeAliasEntry = {
  id: ESTree.BindingIdentifier;
  annotation: ESTree.TSType;
};

export type InterfaceEntry = {
  id: ESTree.BindingIdentifier;
  body: ESTree.TSInterfaceBody;
};

export type TypeTables = {
  aliases: Map<string, TypeAliasEntry>;
  interfaces: Map<string, InterfaceEntry>;
};

export type UnionShape = {
  handmade: boolean;
  partners: Set<string>;
};
