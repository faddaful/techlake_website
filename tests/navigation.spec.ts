import type { Page } from '@playwright/test';
import { test, expect, presetConsent, projectSize, TECHLAKE_PAGES } from './fixtures';

const LINKS = ['Services', 'Work', 'About', 'Book a call'];

async function inertState(page: Page): Promise<Record<string, boolean>> {
  return page.evaluate(() => ({
    main: (document.querySelector('main') as HTMLElement).inert,
    footer: (document.querySelector('body > footer') as HTMLElement).inert,
    skip: (document.querySelector('.skip') as HTMLElement).inert,
  }));
}

test.describe('Mobile menu', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'phone-only');
    await presetConsent(page, 'rejected');
  });

  test('button is wired to the nav', async ({ page }) => {
    await page.goto('/');
    const btn = page.locator('#menu');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-label', 'Menu');
    await expect(btn).toHaveAttribute('aria-controls', 'nav');
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('nav#nav')).toHaveAttribute('aria-label', 'Main');
    await expect(page.locator('#nav')).toBeHidden();
  });

  test('opens and closes by tapping, and aria-expanded follows', async ({ page }) => {
    await page.goto('/');
    const btn = page.locator('#menu');
    const nav = page.locator('#nav');

    await btn.tap();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(nav).toHaveClass(/\bopen\b/);
    await expect(page.locator('header#top')).toHaveClass(/\bopen\b/);
    await expect(nav).toBeVisible();
    for (const name of LINKS) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();

    await btn.tap();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(nav).not.toHaveClass(/\bopen\b/);
    await expect(nav).toBeHidden();
  });

  test('tapping a link closes the menu and goes to the section', async ({ page }) => {
    await page.goto('/');
    await page.locator('#menu').tap();
    await page.locator('#nav').getByRole('link', { name: 'About' }).tap();
    await expect(page.locator('#nav')).toBeHidden();
    await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/#about$/);
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('about')?.getBoundingClientRect().top ?? 9999))).toBeLessThan(200);
  });

  test('keyboard: Enter opens, focus can reach the links, Escape closes and returns focus', async ({ page, browserName }) => {
    await page.goto('/');
    await page.locator('#menu').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#nav')).toBeVisible();

    // WebKit only tabs to links with Option held, like Safari's default
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.locator('#nav a').first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('#nav')).toBeHidden();
    await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#menu')).toBeFocused();

    // Space toggles it too
    await page.keyboard.press('Space');
    await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu')).toBeFocused();
  });

  test('while open, main, footer and skip link are inert, and the page does not scroll', async ({ page }) => {
    await page.goto('/');
    expect(await inertState(page)).toEqual({ main: false, footer: false, skip: false });
    await page.locator('#menu').tap();
    expect(await inertState(page)).toEqual({ main: true, footer: true, skip: true });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    await page.locator('#menu').tap();
    expect(await inertState(page)).toEqual({ main: false, footer: false, skip: false });
  });

  test('the cookie banner hides while the menu is open', async ({ page, context }) => {
    // this test wants the banner, so undo the preset choice
    await context.clearCookies();
    await page.addInitScript(() => localStorage.removeItem('cookie_consent'));
    await page.goto('/');
    await expect(page.locator('#cookieOverlay')).toBeVisible();
    await page.locator('#menu').tap();
    await expect(page.locator('#cookieOverlay')).toBeHidden();
    await page.locator('#menu').tap();
    await expect(page.locator('#cookieOverlay')).toBeVisible();
  });

  for (const size of [
    { width: 667, height: 375 },
    { width: 568, height: 320 },
    { width: 320, height: 568 },
  ]) {
    test(`at ${size.width}x${size.height} every menu link fits on screen without scrolling and is not covered`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.locator('#menu').tap();
      await expect(page.locator('#nav')).toBeVisible();
      for (const name of LINKS) {
        const link = page.locator('#nav').getByRole('link', { name, exact: true });
        const hit = await link.evaluate((a) => {
          const r = a.getBoundingClientRect();
          const inView = r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1;
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { inView, onTop: !!top && (top === a || a.contains(top)), h: Math.round(r.height) };
        });
        expect(hit, `${name} at ${size.width}x${size.height}`).toEqual({ inView: true, onTop: true, h: hit.h });
        expect(hit.h, `${name} height`).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test('rotating to a wide landscape with the menu open closes it and frees the page', async ({ page }) => {
    await page.goto('/');
    await page.locator('#menu').tap();
    await page.setViewportSize({ width: 900, height: 390 });
    await expect(page.locator('#menu')).toBeHidden();
    // CSS hides the button at once; the media query listener frees the page just after
    await expect.poll(() => inertState(page)).toEqual({ main: false, footer: false, skip: false });
    await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('Desktop nav', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(projectSize(info) !== 'desktop', 'desktop-only');
    await presetConsent(page, 'rejected');
  });

  test('links show inline, menu button hidden, nothing inert', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#menu')).toBeHidden();
    for (const name of LINKS) await expect(page.locator('#nav').getByRole('link', { name, exact: true })).toBeVisible();
    expect(await inertState(page)).toEqual({ main: false, footer: false, skip: false });
  });

  test('links on other pages go back to home sections', async ({ page }) => {
    await page.goto('/privacy-policy.html');
    await expect(page.locator('#nav').getByRole('link', { name: 'Services' })).toHaveAttribute('href', '/#services');
    await expect(page.locator('#nav').getByRole('link', { name: 'Work', exact: true })).toHaveAttribute('href', '/#products');
    await page.locator('#nav').getByRole('link', { name: 'About' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/#about$/);
  });
});

test.describe('Skip link', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  for (const path of TECHLAKE_PAGES) {
    test(`on ${path}: first Tab shows it, Enter moves focus into main`, async ({ page, browserName }) => {
      await page.goto(path);
      const skip = page.locator('a.skip');
      await expect(skip).toHaveAttribute('href', '#main');
      await expect(page.locator('main#main')).toHaveCount(1);

      // WebKit only tabs to links with Option held, like Safari's default
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      await expect(skip).toBeFocused();
      await expect(skip).toBeInViewport();
      const box = await skip.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

      await page.keyboard.press('Enter');
      await expect
        .poll(() => page.evaluate(() => !!document.activeElement?.closest('#main')))
        .toBe(true);
      // visually hidden again once it loses focus
      await expect(skip).not.toBeFocused();
      expect((await skip.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
    });
  }
});
