import { test, expect, presetConsent, TECHLAKE_PAGES } from './fixtures';

// Full-page captures for the CI artifact, one folder per project:
// screenshots/<project>/<page>.png. Third parties are already blocked by the
// fixture and the banner is skipped through stored consent.

const PAGES = [...TECHLAKE_PAGES, '/cribfin/'] as const;

function fileName(path: string): string {
  const slug = path.replace(/^\/|\/$/g, '').replace(/\.html$/, '').replace(/\//g, '-');
  return `${slug || 'home'}.png`;
}

test.describe('Screenshots', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  for (const path of PAGES) {
    test(`capture ${path}`, async ({ page }, info) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);

      if (path !== '/cribfin/') await expect(page.locator('#cookieOverlay')).toBeHidden();

      await page.screenshot({
        path: `screenshots/${info.project.name}/${fileName(path)}`,
        fullPage: true,
        animations: 'disabled',
      });
    });
  }
});
