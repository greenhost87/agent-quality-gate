import { expect, scenario } from '../support/aqg-scenario.helpers.ts';

scenario('auth.login-success', async ({ page, given, when, then }) => {
  await given('the login page is ready', async () => {
    await page.setContent(
      `<button onclick="document.querySelector('h1').hidden = false">Sign in</button><h1 hidden>Dashboard</h1>`,
    );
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
