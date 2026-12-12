import { test as check, expect } from '@playwright/test';

// check('comment @aqg:comment', run);
check.skip('ignored @aqg:skipped', async () => {
  run();
});
check('stub @aqg:empty', async () => {});
// prettier-ignore
check('empty @aqg:semicolon', async () => { ; });
check('skip @aqg:skip', async () => {
  check.skip();
});
check('fix @aqg:fixme', async () => check.fixme(true));
check.describe('permissions @aqg:group', () => {
  check('reader @aqg:hidden @aqg:second', async ({ page }) => {
    check.skip(!page, 'no page');
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});
