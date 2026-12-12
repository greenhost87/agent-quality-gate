import {
  definePlugin,
  defineRule,
  eslintCompatPlugin,
  type ESTree,
  type Options,
} from '@oxlint/plugins';
import * as v from 'valibot';

import { createOptionsRefCache } from 'agent-quality-gate/shared/oxlint';

import { projectPath } from './project-path.ts';
export type ParsedOptions = {
  allowedRootModules: ReadonlySet<string>;
  alwaysAllowedDependencies: ReadonlySet<string>;
  compositionDirectories: ReadonlySet<string>;
  declaredDependencies: ReadonlyMap<string, ReadonlySet<string>>;
  nonProductionDirectories: ReadonlySet<string>;
  privatePackages: ReadonlySet<string>;
  testDirectories: ReadonlySet<string>;
  testImportablePrivatePackages: ReadonlySet<string>;
};

const PackageBoundariesOptionsSchema = v.object({
  allowedRootModules: v.optional(v.array(v.string()), []),
  alwaysAllowedDependencies: v.optional(v.array(v.string()), []),
  compositionDirectories: v.optional(v.array(v.string()), []),
  declaredDependencies: v.optional(v.record(v.string(), v.array(v.string())), {}),
  nonProductionDirectories: v.optional(v.array(v.string()), []),
  privatePackages: v.optional(v.array(v.string()), []),
  testDirectories: v.optional(v.array(v.string()), []),
  testImportablePrivatePackages: v.optional(v.array(v.string()), []),
});

function packageName(
  path: string,
  compositionDirectories: ReadonlySet<string>,
  nonProductionDirectories: ReadonlySet<string>,
): string | null {
  const slash = path.indexOf('/');
  if (slash < 0) return null;
  const topLevel = path.slice(0, slash);
  if (compositionDirectories.has(topLevel) || nonProductionDirectories.has(topLevel)) return null;
  return topLevel;
}

function resolveRelativeImport(importerDir: string, source: string): string {
  const segments = importerDir.length === 0 ? [] : importerDir.split('/');
  for (const part of source.split('/')) {
    if (part === '.' || part.length === 0) {
      continue;
    }
    if (part === '..') {
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  return segments.join('/');
}

function resolveProjectImport(importerPath: string, source: string): string | null {
  if (source.startsWith('@/')) {
    return source.slice(2);
  }
  if (!source.startsWith('.')) {
    return null;
  }
  const importerDir = importerPath.includes('/')
    ? importerPath.slice(0, importerPath.lastIndexOf('/'))
    : '';
  const resolved = resolveRelativeImport(importerDir, source);
  if (resolved === '..' || resolved.startsWith('../')) {
    return null;
  }
  return resolved;
}

function isUnderDirectory(path: string, directories: ReadonlySet<string>): boolean {
  for (const directory of directories) {
    if (path === directory || path.startsWith(`${directory}/`)) {
      return true;
    }
  }
  return false;
}

function privateDependency(
  source: string,
  resolved: string,
  options: ParsedOptions,
): string | null {
  if (!options.privatePackages.size || source.includes(':')) return null;
  const slash = resolved.indexOf('/');
  if (slash < 0 && source.startsWith('@/')) return null;
  const name = slash < 0 ? resolved : resolved.slice(0, slash);
  if (!name && source.startsWith('.')) return null;
  return options.privatePackages.has(name) ? name : null;
}

function readOptions(options: Readonly<Options>): ParsedOptions {
  const parsed = v.safeParse(PackageBoundariesOptionsSchema, options[0]);
  if (!parsed.success) {
    return {
      allowedRootModules: new Set(),
      alwaysAllowedDependencies: new Set(),
      compositionDirectories: new Set(),
      declaredDependencies: new Map(),
      nonProductionDirectories: new Set(),
      privatePackages: new Set(),
      testDirectories: new Set(),
      testImportablePrivatePackages: new Set(),
    };
  }
  const allowedRootModules = new Set(parsed.output.allowedRootModules);
  const declaredDependencies = new Map<string, Set<string>>();
  for (const [owner, dependencies] of Object.entries(parsed.output.declaredDependencies)) {
    declaredDependencies.set(owner, new Set(dependencies));
  }
  return {
    allowedRootModules,
    alwaysAllowedDependencies: new Set(parsed.output.alwaysAllowedDependencies),
    compositionDirectories: new Set(parsed.output.compositionDirectories),
    declaredDependencies,
    nonProductionDirectories: new Set(parsed.output.nonProductionDirectories),
    privatePackages: new Set(parsed.output.privatePackages),
    testDirectories: new Set(parsed.output.testDirectories),
    testImportablePrivatePackages: new Set(parsed.output.testImportablePrivatePackages),
  };
}

function allowsDependency(owner: string, dependency: string, options: ParsedOptions): boolean {
  return (
    owner === dependency ||
    options.alwaysAllowedDependencies.has(dependency) ||
    options.declaredDependencies.get(owner)?.has(dependency) === true
  );
}

export const packageBoundaries = defineRule({
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          allowedRootModules: {
            type: 'array',
            items: { type: 'string' },
          },
          alwaysAllowedDependencies: {
            type: 'array',
            items: { type: 'string' },
          },
          compositionDirectories: {
            type: 'array',
            items: { type: 'string' },
          },
          declaredDependencies: {
            type: 'object',
            additionalProperties: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          nonProductionDirectories: {
            type: 'array',
            items: { type: 'string' },
          },
          privatePackages: {
            type: 'array',
            items: { type: 'string' },
          },
          testDirectories: {
            type: 'array',
            items: { type: 'string' },
          },
          testImportablePrivatePackages: {
            type: 'array',
            items: { type: 'string' },
          },
        },
      },
    ],
    messages: {
      dependency: 'Package "{{owner}}" must not import package "{{dependency}}".',
      placement: 'Place production modules in a named package instead of the project root.',
      privatePackage:
        'Package "{{dependency}}" is private; import it only from inside that package.',
      testsImport: 'Production modules must not import test modules under tests/.',
    },
  },
  createOnce(context) {
    const optionsCache = createOptionsRefCache(readOptions);

    function inspectModuleEdge(
      sourceNode: ESTree.Node | null,
      importerPath: string,
      owner: string | null,
      isTest: boolean,
      options: ParsedOptions,
    ): void {
      if (sourceNode?.type !== 'Literal' || typeof sourceNode.value !== 'string') return;
      const source = sourceNode.value;
      const resolved = resolveProjectImport(importerPath, source);
      if (resolved === null) return;
      if (!isTest && isUnderDirectory(resolved, options.testDirectories)) {
        context.report({ node: sourceNode, messageId: 'testsImport' });
        return;
      }

      const restricted = privateDependency(source, resolved, options);
      if (
        restricted !== null &&
        !(isTest && options.testImportablePrivatePackages.has(restricted)) &&
        importerPath !== restricted &&
        !importerPath.startsWith(restricted + '/')
      ) {
        context.report({
          node: sourceNode,
          messageId: 'privatePackage',
          data: { dependency: restricted },
        });
        return;
      }
      if (!owner || !source.startsWith('@/')) return;
      const dependency = packageName(
        resolved,
        options.compositionDirectories,
        options.nonProductionDirectories,
      );
      if (dependency && !allowsDependency(owner, dependency, options)) {
        context.report({
          node: sourceNode,
          messageId: 'dependency',
          data: { dependency, owner },
        });
      }
    }

    return {
      before() {
        const path = projectPath(context);
        const options = optionsCache.get(context.options);
        const owner = packageName(
          path,
          options.compositionDirectories,
          options.nonProductionDirectories,
        );
        const isInvalidRootModule =
          !path.includes('/') &&
          /\.[cm]?[jt]sx?$/u.test(path) &&
          !options.allowedRootModules.has(path);
        if (isInvalidRootModule) {
          context.report({ node: context.sourceCode.ast, messageId: 'placement' });
        }
        const isTest = isUnderDirectory(path, options.testDirectories);
        if (
          isTest &&
          !owner &&
          [...options.privatePackages].every((name) =>
            options.testImportablePrivatePackages.has(name),
          )
        )
          return false;
        // Only project aliases and relative specifiers can cross package boundaries.
        const text = context.sourceCode.text;
        if (!text.includes('@/') && !/["']\.|\\/u.test(text)) return false;
        for (const statement of context.sourceCode.ast.body) {
          if (
            statement.type === 'ImportDeclaration' ||
            statement.type === 'ExportAllDeclaration' ||
            statement.type === 'ExportNamedDeclaration'
          ) {
            inspectModuleEdge(statement.source, path, owner, isTest, options);
          }
        }
        return false;
      },
      Program() {},
    };
  },
});

export default eslintCompatPlugin(
  definePlugin({
    meta: {
      name: 'packages',
    },
    rules: {
      'package-boundaries': packageBoundaries,
    },
  }),
);
