import {
  layoutRunner,
  type LayoutRunner,
} from 'agent-quality-gate/internal/presets/layout/tests/layout-fixtures.ts';
import { resolve } from 'node:path';
import { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';
import plugin from 'agent-quality-gate/internal/presets/layout/oxlint/module-placement.ts';

const run = fixtureRuleRunner(plugin, resolve(import.meta.dir, '../../../.quality-fixtures'));

export const runRule: LayoutRunner<ModulePlacementOptions> = layoutRunner(
  run,
  'module-placement/module-placement',
);
export const piForemanOptions: ModulePlacementOptions = {
  directories: ['system/agents'],
  rootExceptions: {
    'system/agents': ['agents.types.ts'],
  },
};

export const agentTaskRunnerOptions: ModulePlacementOptions = {
  directories: ['app/app', 'app/components/ui'],
  forbidConcernPrefix: ['app/app', 'app/components/ui'],
  maxDepth: {
    'app/app': 2,
    'app/components/ui': 2,
  },
  rootExceptions: {
    'app/app': ['favicon.ts'],
  },
};

export type ModulePlacementOptions = {
  directories?: string[];
  rootExceptions?: Record<string, string[]>;
  forbidConcernPrefix?: string[];
  maxDepth?: Record<string, number>;
};
