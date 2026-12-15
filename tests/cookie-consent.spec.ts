import { test, expect, BROKEN_MOUSE_REASON, TECHLAKE_PAGES } from './fixtures';

for (const path of TECHLAKE_PAGES) {
  test.describe(`Cookie banner on ${path}`, () => {
    test('shows when no choice has been made', async ({ page, blocked }) => {
      await page.goto(path);
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      await expect(page.locator('#cookieAccept')).toBeVisible();
      await expect(page.locator('#cookieReject')).toBeVisible();
      expect(blocked.filter((b) => b.label === 'tawk')).toEqual([]);
    });

    test('Accept stores "accepted" and requests Tawk', async ({ page, blocked, mouseInputWorks }) => {
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      await page.goto(path);
      await page.locator('#cookieAccept').click();
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('accepted');
      await expect.poll(() => blocked.filter((b) => b.label === 'tawk').length).toBeGreaterThan(0);
    });

    test('Reject stores "rejected" and no Tawk request follows', async ({ page, blocked, mouseInputWorks }) => {
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      await page.goto(path);
      await page.locator('#cookieReject').click();
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('rejected');

      // the choice has to hold on the next visit too
      await page.reload();
      await page.waitForLoadState('load');
      await page.waitForTimeout(1000);
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      expect(blocked.filter((b) => b.label === 'tawk')).toEqual([]);
    });
  });
}
