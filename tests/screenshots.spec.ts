import { test, expect, presetConsent, settleStory, scrollStoryTo, STAGES, TECHLAKE_PAGES } from './fixtures';

// Full-page captures for the CI artifact, one folder per project:
// screenshots/<project>/<page>.png. Third parties are already blocked by the
// fixture and the banner is skipped through stored consent: headless Chromium
// can blank the WebGL canvas under the open banner. The home page also gets
// one viewport capture per story stage, in whatever mode the story ended up in.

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

  test('capture the home story at each stage', async ({ page }, info) => {
    await page.goto('/');
    await page.waitForLoadState('load');
    await page.evaluate(() => document.fonts.ready);
    const mode = await settleStory(page);
    info.annotations.push({ type: 'story mode', description: mode });
    if (mode === 'still') return;
    for (const [name, v] of Object.entries(STAGES)) {
      await scrollStoryTo(page, v);
      // the story eases towards the scroll position; give it time to arrive
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `screenshots/${info.project.name}/home-story-${name}.png` });
    }
  });
});
