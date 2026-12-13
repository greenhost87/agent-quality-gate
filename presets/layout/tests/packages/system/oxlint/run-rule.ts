import {
  layoutRunner,
  type LayoutRunner,
} from 'agent-quality-gate/internal/presets/layout/tests/layout-fixtures.ts';
import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/layout/oxlint/package-boundaries.ts';

const run = fixtureRuleRunner(
  plugin,
  resolve(import.meta.dir, '../../../../.quality-fixtures/packages'),
);

export const runRule: LayoutRunner<PackageOptions> = layoutRunner(
  run,
  'packages/package-boundaries',
);
type PackageOptions = {
  allowedRootModules?: string[];
  alwaysAllowedDependencies?: string[];
  compositionDirectories?: string[];
  declaredDependencies?: Record<string, string[]>;
  nonProductionDirectories?: string[];
  testDirectories?: string[];
  testImportablePrivatePackages?: string[];
  privatePackages?: string[];
};
export const phoenixOptions = {
  allowedRootModules: [
    'config.ts',
    'instrumentation.ts',
    'next.config.ts',
    'playwright.config.ts',
    'postcss.config.mjs',
    'utils.ts',
    'validation.ts',
  ],
  alwaysAllowedDependencies: ['system'],
  compositionDirectories: ['app', 'components', 'system'],
  declaredDependencies: {
    fabrics: ['media'],
    http: ['auth'],
    orders: ['shopify'],
  },
  nonProductionDirectories: ['deploy', 'migrations', 'scripts', 'tests'],
  testDirectories: ['tests'],
  testImportablePrivatePackages: ['app'],
};
