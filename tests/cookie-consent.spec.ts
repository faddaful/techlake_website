import type { Locator } from '@playwright/test';
import { test, expect, BROKEN_MOUSE_REASON, projectSize, TECHLAKE_PAGES } from './fixtures';


// number of lines a button's label is laid out on
async function lines(button: Locator): Promise<number> {
  return button.evaluate((b) => {
    const r = document.createRange();
    r.selectNodeContents(b);
    const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
    return tops.size;
  });
}

for (const path of TECHLAKE_PAGES) {
  test.describe(`Cookie banner on ${path}`, () => {
    test('shows when no choice has been made, as a plain region', async ({ page, blocked }) => {
      await page.goto(path);
      const banner = page.locator('section#cookieOverlay');
      await expect(banner).toHaveClass(/\bactive\b/);
      await expect(banner).toBeVisible();
      await expect(banner).not.toHaveAttribute('role', 'dialog');
      await expect(banner).not.toHaveAttribute('aria-modal', /.*/);
      await expect(banner.locator('#cookie-h')).toHaveText('We value your privacy');
      await expect(page.locator('#cookieAccept')).toHaveText('Accept all');
      await expect(page.locator('#cookieReject')).toHaveText('Reject optional');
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

    test('nothing from Google loads before a choice or after Reject', async ({ page, blocked, mouseInputWorks }) => {
      test.fixme(true, 'Known problem: gtag.js loads from the head before consent. Fixed with the consent work.');
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      await page.goto(path);
      await page.waitForLoadState('load');
      expect(blocked.filter((b) => b.label === 'google')).toEqual([]);
      await page.locator('#cookieReject').click();
      await page.reload();
      await page.waitForTimeout(1000);
      expect(blocked.filter((b) => b.label === 'google')).toEqual([]);
    });
  });
}

test.describe('Cookie banner layout', () => {
  test('labels stay on one line from 320px up', async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'phone project sweeps the narrow widths');
    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto('/');
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      for (const id of ['#cookieAccept', '#cookieReject']) {
        const n = await lines(page.locator(id));
        if (n !== 1) await page.locator('#cookieOverlay').screenshot({ path: info.outputPath(`wrap-${width}.png`) });
        expect.soft(n, `${id} at ${width}px`).toBe(1);
        expect((await page.locator(id).boundingBox())?.height ?? 0, `${id} height at ${width}px`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test('tabbing through the page never parks focus fully behind the banner', async ({ page, browserName }, info) => {
    test.skip(projectSize(info) !== 'phone', 'the banner covers most at phone size');
    await page.goto('/');
    await expect(page.locator('#cookieOverlay')).toBeVisible();
    // let the rise-in finish so the reserved space is measured at full height
    await page.waitForTimeout(800);

    const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const hidden: string[] = [];
    const overlapped: string[] = [];
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press(key);
      const r = await page.evaluate(async () => {
        // let the focus scroll settle before measuring
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const el = document.activeElement as HTMLElement | null;
        const banner = document.getElementById('cookieOverlay');
        if (!el || el === document.body || !banner) return null;
        if (banner.contains(el)) return { inBanner: true, id: '', hidden: false, overlap: false };
        const a = el.getBoundingClientRect();
        const b = banner.getBoundingClientRect();
        const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        const covered = (w * h) / Math.max(1, a.width * a.height);
        const id = el.id ? '#' + el.id : el.tagName.toLowerCase() + ' "' + (el.textContent ?? '').trim().slice(0, 30) + '"';
        return { inBanner: false, id, hidden: covered >= 0.99, overlap: covered > 0 };
      });
      if (!r) continue;
      if (r.inBanner) break; // reached the banner's own buttons, the end of the page
      if (r.hidden) {
        hidden.push(r.id);
        await page.screenshot({ path: info.outputPath(`hidden-${hidden.length}.png`) });
      }
      else if (r.overlap) overlapped.push(r.id);
    }
    if (overlapped.length) info.annotations.push({ type: 'partly under the banner', description: overlapped.join(', ') });
    // WCAG 2.4.11 (AA): a focused control must not be entirely hidden
    expect(hidden).toEqual([]);
  });
});

test.describe('Cookie banner in phone landscape', () => {
  for (const size of [
    { width: 667, height: 375 },
    { width: 844, height: 390 },
  ]) {
    test(`floats as a bordered panel at ${size.width}x${size.height}`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'phone project covers landscape');
      await page.setViewportSize(size);
      await page.goto('/');
      const banner = page.locator('#cookieOverlay');
      await expect(banner).toBeVisible();
      // the rise-in has to finish before the position means anything
      await banner.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
      const box = await banner.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          bottom: r.bottom,
          height: r.height,
          border: parseFloat(getComputedStyle(el).borderTopWidth),
        };
      });
      await banner.screenshot({ path: info.outputPath(`landscape-${size.width}.png`) });
      expect(box.border, 'border').toBeGreaterThanOrEqual(1);
      expect(box.left, 'gap on the left').toBeGreaterThan(0);
      expect(box.right, 'inside the viewport').toBeLessThanOrEqual(size.width);
      expect(box.bottom, 'lifted off the bottom edge').toBeLessThan(size.height);
      // a phone in landscape has little height; the panel can't eat most of it
      expect(box.height, 'height').toBeLessThanOrEqual(size.height * 0.5);
      for (const id of ['#cookieAccept', '#cookieReject']) {
        expect(await lines(page.locator(id)), id).toBe(1);
        await expect(page.locator(id)).toBeInViewport({ ratio: 1 });
      }
    });
  }
});
