import { testLayout } from 'agent-quality-gate/internal/presets/layout/tests/layout-fixtures.ts';
import { phoenixOptions, runRule } from './run-rule';

const privateAppOptions = { ...phoenixOptions, privatePackages: ['app'] };
const privateVisualOptions = { ...phoenixOptions, privatePackages: ['visual'] };
const placementMessage = 'Place production modules in a named package instead of the project root.';
const privateAppMessage = 'Package "app" is private; import it only from inside that package.';
const privatePackageMessage =
  'Package "visual" is private; import it only from inside that package.';
const testsImportMessage = 'Production modules must not import test modules under tests/.';
const dependencyMessage = 'Package "media" must not import package "orders".';
testLayout(runRule, [
  {
    title: 'package boundaries reject unclassified root production modules',
    files: [['package-boundaries/invalid/unclassified-root', 'inventory.ts']],
    options: phoenixOptions,
    messages: [placementMessage],
  },
  {
    title: 'package boundaries ignore package-boundaries.json in the target project',
    files: [['package-boundaries/invalid/ignored-project-json', 'inventory.ts']],
    options: phoenixOptions,
    messages: [placementMessage],
  },
  {
    title: 'package boundaries allow configured root entrypoints and shared modules',
    files: [
      ['package-boundaries/valid/instrumentation', 'instrumentation.ts'],
      ['package-boundaries/valid/config', 'config.ts'],
      ['package-boundaries/valid/utils', 'utils.ts'],
      ['package-boundaries/valid/validation', 'validation.ts'],
      ['package-boundaries/valid/next-config', 'next.config.ts'],
    ],
    options: phoenixOptions,
  },
  {
    title: 'package boundaries reject undeclared cross-package dependencies',
    files: [['package-boundaries/invalid/undeclared-dependency', 'media/media-service.ts']],
    options: phoenixOptions,
    messages: [dependencyMessage],
  },
  {
    title:
      'package boundaries allow own-package, shared, infrastructure, and declared package dependencies',
    files: [
      ['package-boundaries/valid/own-package-type', 'media/media-service.ts'],
      ['package-boundaries/valid/shared-validation', 'media/media-service.ts'],
      ['package-boundaries/valid/infrastructure', 'fabrics/import-service.ts'],
      ['package-boundaries/valid/declared-dependency', 'fabrics/editor-data.ts'],
      ['package-boundaries/valid/shopify-dependency', 'orders/order-sync.ts'],
    ],
    options: phoenixOptions,
  },
  {
    title: 'package boundaries allow composition and infrastructure layers to depend on packages',
    files: [
      ['package-boundaries/valid/composition-app', 'app/orders/page.tsx'],
      [
        'package-boundaries/valid/composition-components',
        'components/features/orders/order-list.tsx',
      ],
      ['package-boundaries/valid/composition-system', 'system/database/orders/order-list.dao.ts'],
    ],
    options: phoenixOptions,
  },
  {
    title: 'package boundaries reject imports of private packages from outside that package',
    files: [
      ['package-boundaries/invalid/private-package-app', 'app/visual/page.tsx'],
      ['package-boundaries/invalid/private-package-relative', 'tests/edge-routing.test.ts'],
    ],
    options: privateVisualOptions,
    messages: [privatePackageMessage],
  },
  {
    title: 'package boundaries allow imports inside a private package',
    files: [['package-boundaries/valid/private-package-internal', 'visual/edge-routing/use.ts']],
    options: privateVisualOptions,
  },
  {
    title: 'package boundaries reject imports of private composition roots from outside',
    files: [['package-boundaries/invalid/private-composition-root', 'visual/auto-layout/use.ts']],
    options: privateAppOptions,
    messages: [privateAppMessage],
  },
  {
    title: 'package boundaries allow imports inside a private composition root',
    files: [
      ['package-boundaries/valid/private-composition-internal', 'app/workflow-editor/use.ts'],
    ],
    options: privateAppOptions,
  },
  {
    title: 'package boundaries allow root tests and helpers to import private app',
    files: [
      ['package-boundaries/valid/private-app-from-tests', 'tests/components/card.test.ts'],
      ['package-boundaries/valid/private-app-from-tests', 'tests/support/card-render.ts'],
      ['package-boundaries/valid/private-app-from-tests', 'tests/setup/app-seed.ts'],
      ['package-boundaries/valid/private-app-from-tests', 'tests/e2e/login.pw.ts'],
      ['package-boundaries/valid/private-app-from-e2e-helper-import', 'tests/e2e/helper.ts'],
      ['package-boundaries/valid/private-app-relative-from-tests', 'tests/components/card.test.ts'],
    ],
    options: privateAppOptions,
  },
  {
    title: 'package boundaries reject private app imports from production and non-root tests trees',
    files: [
      ['package-boundaries/invalid/private-app-from-system', 'system/example.ts'],
      ['package-boundaries/invalid/private-app-from-system-tests', 'system/tests/example.test.ts'],
      ['package-boundaries/invalid/private-app-from-tests-other', 'tests-other/example.ts'],
      ['package-boundaries/invalid/private-app-from-testlike-name', 'system/card.test.ts'],
    ],
    options: privateAppOptions,
    messages: [privateAppMessage],
  },
  {
    title: 'package boundaries reject production imports of root tests modules',
    files: [
      ['package-boundaries/invalid/production-imports-tests', 'system/example.ts'],
      ['package-boundaries/invalid/app-imports-tests', 'app/page.ts'],
      ['package-boundaries/invalid/production-reexports-tests', 'system/example.ts'],
    ],
    options: privateAppOptions,
    messages: [testsImportMessage],
  },
  {
    title: 'package boundaries keep other private packages closed to root tests',
    files: [['package-boundaries/invalid/private-other-from-tests', 'tests/edge.test.ts']],
    options: privateVisualOptions,
    messages: [privatePackageMessage],
  },
  {
    title: 'package boundaries have no hidden root-module defaults',
    files: [
      ['package-boundaries/valid/default-config', 'config.ts'],
      ['package-boundaries/invalid/default-next-config', 'next.config.ts'],
    ],
    messages: [placementMessage],
  },
]);
