import { test } from '@playwright/test';

test('save @aqg:save', async ({ page }) => page.getByText('Save').click());
