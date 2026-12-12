import { expect } from '@playwright/test';
import { scenario } from '../support/aqg-scenario.helpers.ts';

scenario('auth.login-success', async ({ page, given, when, then }) => {
  await given('open login', async () => {
    await page.goto('/login');
  });
  await when({ description: 'submit credentials', covers: 'ui:login.submit' }, async () => {
    await page.getByRole('button', { name: 'Sign in' }).click();
  });
  await then('dashboard opens', async () => {
    await expect(page).toHaveURL('/dashboard');
  });
});
