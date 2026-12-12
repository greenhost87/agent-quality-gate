import { expect, test } from 'bun:test';
import { normalizeGlobalQualityGateConfig } from '#system/config/global-config/global-config.ts';
import { selectedPackages } from '#system/config/linked-checkout/linked-checkout.ts';
import { inspectionPlan } from '#system/distribution/doctor.ts';
import { compareDebt } from '#system/distribution/debt.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';

useIsolatedAgentQualityGateHome();
const root = '/projects/app';

test('disabling inherited scenarios keeps Playwright and removes the inventory check', async () => {
  const { projects } = normalizeGlobalQualityGateConfig({
    projectDefaults: {
      entries: ['src/index.ts'],
      presets: {
        playwright: {},
        'playwright-scenarios': { requiredScenarios: ['checkout.success'] },
      },
    },
    projects: [
      { root, presets: { 'playwright-scenarios': { enabled: false } } },
      { root: '/projects/second' },
    ],
  });
  const [disabled, inherited] = await Promise.all(projects.map(inspectionPlan));
  const inventory = expect.objectContaining({ name: 'agent-ui-inventory' });
  expect(disabled?.names).toContain('playwright');
  expect(disabled?.names).not.toContain('playwright-scenarios');
  expect(disabled?.tools).not.toContainEqual(inventory);
  expect(inherited?.tools).toContainEqual(inventory);
});

test('the workspace selects all scopes and a normalized package path selects one', () => {
  const { projects } = normalizeGlobalQualityGateConfig({
    projects: ['first', 'second'].map((scope) => ({ root, scope, entries: ['src/index.ts'] })),
  });
  const project = projects[0];
  if (!project) expect.unreachable('missing project');
  expect(selectedPackages(root, project, projects).packages.map((item) => item.root)).toEqual([
    root + '/first',
    root + '/second',
  ]);
  const selected = selectedPackages(root + '/first/../second', project, projects);
  expect(selected.packages.map((item) => item.root)).toEqual([root + '/second']);
});

test('a different TypeScript configuration error is new debt', async () => {
  const diagnostic = {
    source: 'typescript',
    ruleId: 'typescript/tsconfig-error',
    severity: 'error' as const,
    message: 'Invalid tsconfig',
    help: 'Missing first.json',
  };
  await compareDebt(root, [diagnostic], true);
  const changed = { ...diagnostic, help: 'Missing second.json' };
  expect(await compareDebt(root, [changed], false)).toEqual({
    known: 0,
    resolved: 1,
    diagnostics: [changed],
  });
});
