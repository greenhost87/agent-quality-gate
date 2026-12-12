import type { CheckResult } from 'agent-quality-gate/shared/preset';
import { parsePresetConfig } from './gate-config.ts';

export function preflight(_projectRoot: string, raw?: object): CheckResult | undefined {
  if (parsePresetConfig(raw)) return undefined;
  return {
    exitCode: 1,
    diagnostics: [
      {
        source: 'playwright-scenarios',
        ruleId: 'playwright-scenarios/config',
        severity: 'error',
        message:
          'Check scenarioDirectory, helperPath and requiredScenarios. Use unique lowercase scenario IDs.',
      },
    ],
  };
}
