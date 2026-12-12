# Preset: `playwright-scenarios`

Meaningful Given/When/Then journeys and automatic production JSX interaction coverage on top of native Playwright Test. This shipped preset requires the `playwright` preset. `aqg install` downloads and validates `agent-ui-inventory`. AQG runs it once per verification. Verification fails if it is missing.

## Start in the target project

AQG materializes self-contained guidance and examples inside every checked target:

- `.aqg/playwright-scenarios/tests/support/aqg-scenario.helpers.ts` — the managed helper to copy into the project;
- `.aqg/playwright-scenarios/tests/e2e/auth.example.scenario.pw.ts` — a complete scenario example.

Copy the helper to `tests/support/aqg-scenario.helpers.ts` when verify reports it missing. AQG then protects its content hash. The support location is compatible with the `layout.testColocation.policy: application` contract; do not replace it with a symlink.

Keep technical, API, visual, responsive, and other ordinary Playwright coverage in `tests/e2e/**/*.pw.ts` files that do not use the `.scenario.pw.ts` suffix, with the raw `test` runner. Add the reported `@aqg:<id>` to an ordinary Playwright test title. See [UI inventory](../../docs/cli.md#ui-inventory) for an example that verifies the absence of a control. Ordinary tests can also check other behavior.

```ts
import { expect, test } from '@playwright/test';

test('reports that the server is healthy', async ({ page }) => {
  await page.goto('/api/health');
  await expect(page.locator('body')).toContainText('healthy');
});
```

Adapt the staged example into a managed journey named `tests/e2e/**/*.scenario.pw.ts`:

```ts
import { expect, scenario } from '../support/aqg-scenario.helpers.ts';

scenario('auth.login-success', async ({ page, given, when, then }) => {
  await given('the login page is ready', async () => {
    await page.setContent(`
      <button onclick="document.querySelector('h1').hidden = false">Sign in</button>
      <h1 hidden>Dashboard</h1>
    `);
  });

  await when(
    {
      description: 'submit valid credentials',
      covers: 'Page.onSubmit@page.login',
    },
    async () => {
      await page.getByRole('button', { name: 'Sign in' }).click();
    },
  );

  await then('the dashboard opens', async () => {
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });
});
```

The scenario helper uses `covers` as scenario metadata. It does not link a test to an inventory entry. Use an ordinary Playwright test with the reported tag for that link. The managed scenario rules still check the Given/When/Then structure.

## Contract

The two file lanes are intentionally separate:

- ordinary `tests/e2e/**/*.pw.ts` specs without the `.scenario.pw.ts` suffix use `test` from `@playwright/test`;
- managed `tests/e2e/**/*.scenario.pw.ts` specs use `scenario` from `tests/support/aqg-scenario.helpers.ts`;
- do not import `scenario` into an ordinary spec or the raw `test` runner into a managed scenario spec.

## Enable

Enable the preset in project configuration (no separate preset installation):

```yaml
presets:
  playwright: {}
  playwright-scenarios:
    scenarioDirectory: tests/e2e
    helperPath: tests/support/aqg-scenario.helpers.ts
```

`scenarioDirectory` and `helperPath` are project-relative paths. AQG uses them for managed-file placement, lint boundaries, and runtime scenario classification; configure matching paths in the `playwright` preset when the project does not use `tests/e2e`.

Use `requiredScenarios` to require literal scenario titles in managed scenario files.

```yaml
presets:
  playwright-scenarios:
    requiredScenarios:
      - checkout.payment-declined
```

The preset's minimum `@playwright/test` version is declared in `manifest.json`. The preset package typechecks its examples against that version. Run Playwright to check browser behavior.
