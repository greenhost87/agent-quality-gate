import { defineRule, type Context, type ESTree } from '@oxlint/plugins';

import {
  astParentOf,
  isAstNode,
  type AstParentOf,
  unwrapExpression,
} from 'agent-quality-gate/shared/oxlint';
import {
  createEmptyBunFileBindings,
  isBunFileFactoryCall,
  isConstBunFileBinding,
  noteBunFileImport,
  noteConstBunFileBinding,
} from './bun-file-bindings.ts';
import type { BunFileBindings } from './bun-file-bindings.ts';
import { memberName } from './member-name.ts';
import { isUnderPathSegment, projectPath } from './project-path.ts';
import { collectParseValibotBindings, type ParseValibotBindings } from './valibot-bindings.ts';
import {
  createRawJsonValidationTracker,
  isDeferredRawJsonValidated,
  isValidationInput,
  noteTrackedRawJsonIdentifier,
  registerDeferredRawJsonValidation,
  trackedRawJsonEntries,
  type RawJsonValidationTracker,
} from './valibot-raw-validation.ts';
import { sourceImportsValibot, sourceUsesParseJson } from './source-fast-path.ts';
import { scanBareParseJsonViolations } from './valibot-bare-parse-json.ts';

function isIdentifierNamed(node: ESTree.Expression, name: string): boolean {
  const unwrapped = unwrapExpression(node);
  return unwrapped.type === 'Identifier' && unwrapped.name === name;
}

function isAllowedJsonReceiver(
  context: Context,
  node: ESTree.Expression,
  fileBindings: BunFileBindings,
): boolean {
  const receiver = unwrapExpression(node);
  if (receiver.type === 'CallExpression') {
    return isBunFileFactoryCall(context, receiver, fileBindings);
  }
  return receiver.type === 'Identifier' && isConstBunFileBinding(context, receiver, fileBindings);
}

function jsonCallKind(
  context: Context,
  node: ESTree.CallExpression,
  fileBindings: BunFileBindings,
): 'jsonMethod' | 'jsonParse' | 'bun' | null {
  const callee = unwrapExpression(node.callee);
  if (callee.type !== 'MemberExpression') return null;
  switch (memberName(callee)) {
    case 'parse':
      return isIdentifierNamed(callee.object, 'JSON') ? 'jsonParse' : null;
    case 'json':
      return isAllowedJsonReceiver(context, callee.object, fileBindings) ? 'bun' : 'jsonMethod';
    case 'readableStreamToJSON':
      return isIdentifierNamed(callee.object, 'Bun') ? 'bun' : null;
    default:
      return null;
  }
}

function visitRawJsonCallExpression(
  context: Context,
  node: ESTree.CallExpression,
  fileBindings: BunFileBindings,
  valibotBindings: ParseValibotBindings,
  rawJsonTracker: RawJsonValidationTracker,
  parentOf: AstParentOf,
): void {
  const kind = jsonCallKind(context, node, fileBindings);
  if (kind === null) return;
  if (kind !== 'bun') {
    context.report({ node, messageId: kind });
    return;
  }
  if (isValidationInput(node, valibotBindings, parentOf)) {
    return;
  }
  if (registerDeferredRawJsonValidation(rawJsonTracker, node, parentOf)) {
    return;
  }
  context.report({ node, messageId: 'unvalidatedBunJson' });
}

const EMPTY_VALIBOT_BINDINGS: ParseValibotBindings = { named: new Set(), namespaces: new Set() };

export const noRawJsonParse = defineRule({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      jsonParse: 'JSON.parse is banned outside tests.',
      jsonMethod: 'Non-Bun .json() is banned outside tests.',
      unvalidatedBunJson: 'Pass Bun JSON into v.parse(Schema, raw) before use.',
      unvalidatedParseJson:
        'Parse JSON text with v.pipe(v.string(), v.parseJson(), Schema); do not stop at unknown.',
    },
  },
  createOnce(context) {
    let trackValibot = false;
    let trackFiles = false;
    let scanBareParseJson = false;
    let valibotBindings: ParseValibotBindings = EMPTY_VALIBOT_BINDINGS;
    let fileBindings = createEmptyBunFileBindings();
    let rawJsonTracker = createRawJsonValidationTracker();

    function parentOf(node: ESTree.Node): ESTree.Node | null {
      const parentLink = astParentOf(node);
      if (parentLink) return parentLink;
      const ancestors = context.sourceCode.getAncestors(node);
      const parent: unknown = ancestors[ancestors.length - 1];
      return isAstNode(parent) ? parent : null;
    }

    return {
      before() {
        const relativePath = projectPath(context);
        const sourceText = context.sourceCode.text;
        if (
          isUnderPathSegment(relativePath, 'tests') ||
          !/\b(?:JSON|json|readableStreamToJSON|parseJson)\b/u.test(sourceText)
        ) {
          return false;
        }
        // A JSON.stringify call alone needs neither validation nor a visitor walk.
        const escaped = sourceText.includes('\\u');
        const jsonMethod = escaped || /\bjson\b/u.test(sourceText);
        const bunJson = jsonMethod || sourceText.includes('readableStreamToJSON');
        const bareParse = sourceUsesParseJson(sourceText);
        if (!bunJson && !bareParse && !sourceText.includes('parse')) return false;
        trackFiles = jsonMethod && (sourceText.includes('file') || sourceText.includes('\\'));
        trackValibot = (bunJson || bareParse) && sourceImportsValibot(sourceText);
        valibotBindings = trackValibot
          ? collectParseValibotBindings(context.sourceCode.ast)
          : EMPTY_VALIBOT_BINDINGS;
        fileBindings = createEmptyBunFileBindings();
        rawJsonTracker = createRawJsonValidationTracker();
        scanBareParseJson = trackValibot && bareParse;
        return undefined;
      },
      ImportDeclaration(node) {
        if (trackFiles && node.source.value === 'bun') {
          for (const specifier of node.specifiers) {
            noteBunFileImport(context, specifier, fileBindings);
          }
        }
      },
      VariableDeclarator(node) {
        if (trackFiles) noteConstBunFileBinding(context, node, parentOf(node), fileBindings);
      },
      CallExpression(node) {
        visitRawJsonCallExpression(
          context,
          node,
          fileBindings,
          valibotBindings,
          rawJsonTracker,
          parentOf,
        );
      },
      Identifier(node) {
        if (trackValibot && rawJsonTracker.byName.size > 0) {
          noteTrackedRawJsonIdentifier(node, valibotBindings, rawJsonTracker, parentOf);
        }
      },
      after() {
        for (const entry of trackedRawJsonEntries(rawJsonTracker)) {
          if (!isDeferredRawJsonValidated(entry)) {
            context.report({ node: entry.initCall, messageId: 'unvalidatedBunJson' });
          }
        }
        if (scanBareParseJson) {
          scanBareParseJsonViolations(context, context.sourceCode.ast, context.sourceCode.text);
        }
      },
    };
  },
});
