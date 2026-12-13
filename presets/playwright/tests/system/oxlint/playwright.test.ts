import { expect, test } from 'bun:test';
import { runRule } from './run-rule.ts';

const runnerRule = 'playwright/e2e-runner';
const blackBoxRule = 'playwright/e2e-black-box';
const configRule = 'playwright/config';

async function expectRejected(fixture: string, entry: string, rule: string, message: string) {
  const result = await runRule(fixture, entry, rule);
  expect(result).toContain(message);
}

async function expectAllowed(fixture: string, entry: string, rule: string) {
  const result = await runRule(fixture, entry, rule);
  expect(result).toEqual([]);
}

test('Foreman-shaped visualizer e2e is rejected as a custom Playwright runner', async () => {
  const result = await runRule(
    'e2e-runner/invalid/foreman-visualizer',
    'tests/e2e/visualizer.test.ts',
    runnerRule,
  );
  expect(result).toContain('Playwright e2e specs must be named tests/e2e/**/*.pw.ts.');
  expect(result).toContain('Playwright e2e must import test from @playwright/test, not bun:test.');
  expect(result).toContain(
    'Playwright e2e must use the page fixture; do not call chromium.launch, firefox.launch, or webkit.launch.',
  );
  expect(result).toContain(
    'Playwright e2e must not spawn the app server; declare webServer in the Playwright configuration.',
  );
  expect(result).toContain(
    'Playwright e2e must not import the Bun test database helper; start the app through Playwright webServer.',
  );
});

for (const [fixture, rule, message] of [
  [
    'e2e-runner/invalid/bun-test',
    runnerRule,
    'Playwright e2e must import test from @playwright/test, not bun:test.',
  ],
  [
    'e2e-runner/invalid/launch-page',
    runnerRule,
    'Playwright e2e must use the page fixture; do not call chromium.launch, firefox.launch, or webkit.launch.',
  ],
  [
    'e2e-runner/invalid/spawn-spec',
    runnerRule,
    'Playwright e2e must not spawn the app server; declare webServer in the Playwright configuration.',
  ],
  [
    'e2e-runner/invalid/test-database',
    runnerRule,
    'Playwright e2e must not import the Bun test database helper; start the app through Playwright webServer.',
  ],
  [
    'e2e-black-box/invalid/dao-import',
    blackBoxRule,
    'Playwright e2e must not import DAO modules; drive the app through the UI.',
  ],
  [
    'e2e-black-box/invalid/database-import',
    blackBoxRule,
    'Playwright e2e must not import system/database; drive the app through the UI.',
  ],
] as const) {
  test(fixture, async () => {
    await expectRejected(fixture, 'tests/e2e/visualizer.pw.ts', rule, message);
  });
}
test('e2e runner allows a Playwright page-fixture spec and helper', async () => {
  await expectAllowed('e2e-runner/valid/page-fixture', 'tests/e2e/visualizer.pw.ts', runnerRule);
  await expectAllowed('e2e-runner/valid/helper', 'tests/e2e/visualizer.helpers.ts', runnerRule);
});

test('e2e black box allows UI-only Playwright specs', async () => {
  await expectAllowed('e2e-black-box/valid/ui-only', 'tests/e2e/visualizer.pw.ts', blackBoxRule);
});

test('Playwright config requires use.baseURL and webServer', async () => {
  await expectRejected(
    'config/invalid/missing-web-server',
    'playwright.config.ts',
    configRule,
    'Playwright config must set use.baseURL and webServer.',
  );
  await expectAllowed('config/valid/web-server', 'playwright.config.ts', configRule);
});
