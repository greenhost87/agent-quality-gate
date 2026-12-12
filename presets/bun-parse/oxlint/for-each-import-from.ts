import type { ESTree } from '@oxlint/plugins';

import { walkAst } from 'agent-quality-gate/shared/oxlint';

export function forEachImportSpecifierFrom(
  root: ESTree.Node,
  moduleSource: string,
  visit: (specifier: ESTree.Node) => void,
): void {
  const visitImport = (node: ESTree.Node): void => {
    if (node.type !== 'ImportDeclaration' || node.source.value !== moduleSource) {
      return;
    }
    for (const specifier of node.specifiers) {
      visit(specifier);
    }
  };

  if (root.type !== 'Program') {
    walkAst(root, visitImport);
    return;
  }

  // Static imports occur in the program body or inside TypeScript modules.
  for (const statement of root.body) {
    if (statement.type === 'ImportDeclaration') {
      visitImport(statement);
      continue;
    }
    const declaration =
      statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type === 'TSModuleDeclaration') {
      walkAst(declaration, visitImport);
    }
  }
}
