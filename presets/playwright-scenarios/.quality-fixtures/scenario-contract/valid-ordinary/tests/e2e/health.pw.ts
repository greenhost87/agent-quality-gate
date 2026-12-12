import { expect, test } from '@playwright/test';

test('reports healthy', async ({ page }) => {
  await page.goto('/api/health');
  await expect(page.locator('body')).toContainText('healthy');
});
