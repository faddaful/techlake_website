import type { Browser, Page } from '@playwright/test';
import { test, expect, layoutReport, projectSize, TECHLAKE_PAGES } from './fixtures';

// With JavaScript off every word of copy is still there and readable, the
// sample app shows its first state, and nothing scrolls sideways.

async function visibleHeadings(page: Page): Promise<string[]> {
  return page.locator('main h1, main h2, main h3').evaluateAll((els) =>
    els
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      })
      .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
}

async function headingsWithJs(browser: Browser, path: string, viewport: { width: number; height: number }): Promise<string[]> {
  const ctx = await browser.newContext({ viewport });
  // the blocked-hosts fixture only covers the test's own context
  await ctx.route((u) => u.hostname !== 'localhost' && u.hostname !== 'host.docker.internal', (r) => r.abort());
  await ctx.addInitScript(() => localStorage.setItem('cookie_consent', 'rejected'));
  const page = await ctx.newPage();
  await page.goto(path);
  const out = await visibleHeadings(page);
  await ctx.close();
  return out;
}

test.describe('Without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const path of TECHLAKE_PAGES) {
    test(`${path}: all copy visible, no sideways scroll`, async ({ page, browser }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.locator('main#main')).toBeVisible();
      await expect(page.locator('main h1')).toBeVisible();

      const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
      expect(await visibleHeadings(page)).toEqual(await headingsWithJs(browser, new URL(page.url()).pathname, viewport));

      const hiddenCopy = await page.locator('main p, main li, main td').evaluateAll((els) =>
        els
          .filter((el) => (el.textContent ?? '').trim() && !el.closest('[aria-hidden="true"], .hp, #said, .err'))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return r.width < 1 || r.height < 1 || s.visibility === 'hidden' || Number(s.opacity) < 0.5;
          })
          .map((el) => (el.textContent ?? '').trim().slice(0, 50)),
      );
      expect(hiddenCopy).toEqual([]);

      const report = await layoutReport(page);
      expect(report.scrollWidthOver).toBeLessThanOrEqual(0);
      expect(report.cutOff).toEqual([]);
    });
  }

  test('home: hero, every section and the sample app in its first state', async ({ page }, info) => {
    await page.goto('/');
    await expect(page.locator('section#story.story.still')).toBeVisible();
    await expect(page.locator('h1')).toHaveText('From SaaS idea to designed, buildable product.');
    await expect(page.getByRole('link', { name: 'Book a discovery call' })).toBeVisible();
    for (const id of ['#services', '#products', '#cribfin', '#mectek', '#about', '#contact']) {
      await expect(page.locator(id), id).toBeVisible();
    }
    await expect(page.locator('#mock')).toBeVisible();
    await expect(page.locator('#cnt')).toHaveText('2 of 5');
    await expect(page.locator('#list .v')).toHaveCount(5);
    await expect(page.locator('#add')).toHaveText('Add visit');
    await expect(page.getByText('Sample app, made up for this page.')).toBeVisible();
    // the swatches need JS to do anything, so they go
    await expect(page.locator('#sw')).toBeHidden();
    // the agreed exception: the address works as a plain link
    await expect(page.locator('#contact a.js-email-link')).toHaveAttribute('href', 'mailto:info@techlake.co');
    await expect(page.locator('#cookieOverlay')).toBeHidden();

    if (projectSize(info) === 'phone') {
      // no menu button without JS: the links sit in a row instead
      await expect(page.locator('#menu')).toBeHidden();
      for (const name of ['Services', 'Products', 'About']) {
        await expect(page.locator('#nav').getByRole('link', { name, exact: true })).toBeVisible();
      }
    }
  });

  test('phone widths: nav links show in a row and nothing overflows', async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'phone-only');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/');
      await expect(page.locator('#menu')).toBeHidden();
      const boxes = await page.locator('#nav a:not(.btn)').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height, right: r.right };
        }),
      );
      expect(boxes.length).toBe(3);
      for (const b of boxes) {
        expect(b.w).toBeGreaterThan(0);
        expect(b.h).toBeGreaterThanOrEqual(44);
        expect(b.right).toBeLessThanOrEqual(width);
      }
      // the header isn't fixed without JS, so it can't cover the hero
      const overlap = await page.evaluate(() => {
        const top = document.getElementById('top')?.getBoundingClientRect();
        const h1 = document.querySelector('h1')?.getBoundingClientRect();
        return !top || !h1 || h1.top < top.bottom;
      });
      expect(overlap, `header overlaps h1 at ${width}`).toBe(false);
      expect((await layoutReport(page)).cutOff).toEqual([]);
    }
  });
});
