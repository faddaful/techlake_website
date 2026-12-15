import { test, expect, presetConsent, projectSize } from './fixtures';

test.describe('Mobile menu', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'phone-only');
    await presetConsent(page, 'rejected');
  });

  test('opens and closes by tapping the button', async ({ page }) => {
    await page.goto('/');
    const btn = page.locator('.mobile-menu-btn');
    const links = page.locator('.nav-links');

    await expect(btn).toBeVisible();
    await expect(links).toBeHidden();

    await btn.tap();
    await expect(links).toBeVisible();
    await expect(links.getByRole('link', { name: 'Services' })).toBeVisible();

    await btn.tap();
    await expect(links).toBeHidden();
  });

  test('tapping a link closes the menu', async ({ page }) => {
    await page.goto('/');
    await page.locator('.mobile-menu-btn').tap();
    await page.locator('.nav-links').getByRole('link', { name: 'Services' }).tap();
    await expect(page.locator('.nav-links')).toBeHidden();
  });
});
