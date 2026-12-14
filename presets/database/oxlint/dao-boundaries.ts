import { definePlugin, eslintCompatPlugin } from '@oxlint/plugins';

import { sqliteBoundaries, sqliteTestBoundaries } from './sqlite-rules.ts';
import { daoBoundaries } from './dao-boundaries-rule.ts';
import { testDatabaseBoundaries } from './test-database-boundaries-rule.ts';

export default eslintCompatPlugin(
  definePlugin({
    meta: {
      name: 'database',
    },
    rules: {
      'dao-boundaries': daoBoundaries,
      'sqlite-boundaries': sqliteBoundaries,
      'sqlite-test-boundaries': sqliteTestBoundaries,
      'test-database-boundaries': testDatabaseBoundaries,
    },
  }),
);

export interface DaoScanFlags {
  isDatabaseFile: boolean;
  isConnectionFile: boolean;
  isTestDatabaseSetup: boolean;
  isManagedMigrate: boolean;
  isManagedMigrateSatellite: boolean;
  isDatabaseResultHelper: boolean;
  isTestFile: boolean;
  isDaoFile: boolean;
  isProductionDaoImplementation: boolean;
  isTestDaoImplementation: boolean;
  hasValidDaoPlacement: boolean;
  isMigrationPath: boolean;
}
