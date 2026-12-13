import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { resolvePresetContract } from 'agent-quality-gate/shared/verify';
import { preflight } from 'agent-quality-gate/internal/presets/playwright/check.ts';
import { parsePresetConfig } from 'agent-quality-gate/internal/presets/playwright/gate-config.ts';

const fixtures = join(import.meta.dir, '../../.quality-fixtures/preflight');
describe('playwright preset contract', () => {
  it('accepts playwright as a builtin independent preset', async () => {
    const contract = await resolvePresetContract(['playwright']);
    expect(contract.names).toEqual(['baseline', 'playwright']);
    expect(contract.plugins.map((plugin) => plugin.name)).toEqual(['aqg', 'playwright']);
    expect(contract.rules['playwright/e2e-runner']).toEqual({
      severity: 'error',
      phase: 'boundaries',
    });
    expect(contract.rules['playwright/e2e-black-box']).toEqual({
      severity: 'error',
      phase: 'boundaries',
    });
    expect(contract.rules['playwright/config']).toEqual({
      severity: 'error',
      phase: 'boundaries',
    });
    expect(contract.files).toEqual([]);
  });

  it('does not require a Playwright config without an e2e surface', async () => {
    expect(await preflight?.(join(fixtures, 'idle'))).toBeUndefined();
  });

  it('requires a Playwright config when @playwright/test is a dependency', async () => {
    const result = await preflight?.(join(fixtures, 'dependency'));
    expect(result).toMatchObject({
      exitCode: 1,
      diagnostics: [
        {
          ruleId: 'playwright/config',
          message: 'add playwright.config.ts with use.baseURL and webServer',
        },
      ],
    });
  });

  it.each(['', '../config.ts', 'web/../config.ts', '/config.ts', 'C:\\config.ts', 'C:config.ts'])(
    'rejects unsafe configPath %j',
    (configPath) => {
      expect(parsePresetConfig({ configPath })).toBeUndefined();
    },
  );
});
