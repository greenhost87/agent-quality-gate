import { scenario } from '../support/aqg-scenario.helpers.ts';

scenario('auth.login-success', async ({ given, when, then }) => {
  await given('login is open', async () => {});
  await when({ description: 'submit credentials', covers: 'ui:login.submit' }, async () => {});
  await then('dashboard opens', async () => {});
});
