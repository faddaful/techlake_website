import type { Page } from '@playwright/test';
import { test, expect, presetConsent, projectSize } from './fixtures';

async function overflowPx(page: Page): Promise<number> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return Math.max(doc.scrollWidth, document.body.scrollWidth) - doc.clientWidth;
  });
}

test.describe('No sideways overflow at phone size', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'phone-only');
    await presetConsent(page, 'rejected');
  });

  for (const path of ['/', '/terms-and-conditions.html', '/thank-you.html']) {
    test(`${path} has no sideways overflow`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('load');
      expect(await overflowPx(page)).toBeLessThanOrEqual(0);
    });
  }

  test('/privacy-policy.html has no sideways overflow', async ({ page }) => {
    test.fixme(true, 'Known issue carried over from the live site: privacy policy overflows sideways on phones. Fix during the redesign.');
    await page.goto('/privacy-policy.html');
    await page.waitForLoadState('load');
    expect(await overflowPx(page)).toBeLessThanOrEqual(0);
  });

  test('/cribfin/ overflow is recorded (out of scope, never fails)', async ({ page }, info) => {
    await page.goto('/cribfin/');
    await page.waitForLoadState('load');
    const px = await overflowPx(page);
    info.annotations.push({ type: 'cribfin-overflow', description: `${px > 0 ? px : 0}px` });
    console.log(`[${info.project.name}] /cribfin/ sideways overflow: ${px > 0 ? px : 0}px`);
  });
});
