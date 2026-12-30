import type { Locator } from '@playwright/test';
import type { Page } from '@playwright/test';
import { test, expect, BROKEN_MOUSE_REASON, presetConsent, projectSize, TECHLAKE_PAGES, type BlockedRequest } from './fixtures';

// the approved wording, from the Copy section of the brief
const BANNER_TEXT =
  "We'd like to load Google Ads, to measure which of our ads work, and Tawk.to, for live chat. Both set cookies. " +
  "If you reject them, they don't load at all. You can change your mind any time from \"Cookie settings\" at the bottom of each page. Privacy policy";

const google = (blocked: BlockedRequest[]) => blocked.filter((b) => b.label === 'google');
const tawk = (blocked: BlockedRequest[]) => blocked.filter((b) => b.label === 'tawk');

// keyboard, so these don't depend on mouse input
async function press(page: Page, selector: string): Promise<void> {
  await page.locator(selector).focus();
  await page.keyboard.press('Enter');
}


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

    test('Accept stores "accepted" and requests Google Ads and Tawk', async ({ page, blocked, mouseInputWorks }) => {
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      await page.goto(path);
      await page.locator('#cookieAccept').click();
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('accepted');
      await expect.poll(() => tawk(blocked).length).toBeGreaterThan(0);
      await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
      expect(google(blocked).some((b) => b.url.includes('googletagmanager.com/gtag/js?id=AW-17937524967'))).toBe(true);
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

    test('nothing from Google or Tawk loads before a choice or after Reject', async ({ page, blocked }) => {
      await page.goto(path);
      await page.waitForLoadState('load');
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      await page.waitForTimeout(1000);
      expect(google(blocked)).toEqual([]);
      expect(tawk(blocked)).toEqual([]);
      expect(await page.evaluate(() => typeof (window as unknown as { gtag?: unknown }).gtag)).toBe('undefined');
      await press(page, '#cookieReject');
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      await page.waitForTimeout(500);
      await page.reload();
      await page.waitForLoadState('load');
      await page.waitForTimeout(1000);
      expect(google(blocked)).toEqual([]);
      expect(tawk(blocked)).toEqual([]);
    });

    test('the banner has the approved wording and a privacy policy link', async ({ page }) => {
      await page.goto(path);
      const banner = page.locator('#cookieOverlay');
      await expect(banner).toBeVisible();
      await expect(banner.locator('p')).toHaveText(BANNER_TEXT);
      await expect(banner.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy-policy.html');
      expect(await banner.locator('p').textContent()).not.toMatch(/\u2014/);
    });

    test('"Cookie settings" in the footer reopens the banner, and focus goes back after', async ({ page, browserName }) => {
      await presetConsent(page, 'rejected');
      await page.goto(path);
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      const settings = page.locator('footer #cookieSettings');
      await expect(settings).toHaveText('Cookie settings');
      await expect(settings).toHaveAttribute('type', 'button');
      await press(page, 'footer #cookieSettings');
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      await expect(page.locator('#cookieAccept')).toBeFocused();
      // answering the same way again needs no reload. WebKit tabs to buttons only with Option held
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      await expect(page.locator('#cookieReject')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      await expect(settings).toBeFocused();
    });

    test('Accepted, then Reject from Cookie settings: clears Google and Tawk cookies, reloads, loads nothing', async ({ page, blocked }) => {
      // set once rather than with an init script, which would put "accepted" back on the reload
      await page.goto(path);
      await page.evaluate(() => localStorage.setItem('cookie_consent', 'accepted'));
      await page.reload();
      await page.waitForLoadState('load');
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
      await expect.poll(() => tawk(blocked).length).toBeGreaterThan(0);
      expect(await page.evaluate(() => typeof (window as unknown as { gtag_report_conversion?: unknown }).gtag_report_conversion)).toBe('function');

      // what gtag and Tawk would have left on our domain, plus one that must survive
      await page.evaluate(() => {
        for (const c of ['_ga=GA1.1.1', '_ga_TEST=GS1.1', '_gcl_au=1.1.1', '__tawkuuid=e::test', 'TawkConnectionTime=0', 'twk_idm_key=test', 'keep_me=1']) {
          document.cookie = `${c}; path=/`;
        }
        localStorage.setItem('twk_test', '1');
      });

      await press(page, 'footer #cookieSettings');
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      const reloaded = page.waitForEvent('load');
      await press(page, '#cookieReject');
      await reloaded;
      const seen = blocked.length;

      expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('rejected');
      const cookies = (await page.context().cookies()).map((c) => c.name);
      expect(cookies).toContain('keep_me');
      expect(cookies.filter((n) => /^(_ga|_gcl_|__tawk|Tawk|twk_)/.test(n))).toEqual([]);
      expect(await page.evaluate(() => localStorage.getItem('twk_test'))).toBeNull();
      await page.waitForTimeout(1000);
      expect(await page.evaluate(() => typeof (window as unknown as { gtag?: unknown }).gtag)).toBe('undefined');
      expect(blocked.slice(seen).filter((b) => b.label === 'google' || b.label === 'tawk')).toEqual([]);
      await expect(page.locator('#cookieOverlay')).toBeHidden();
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

// /cribfin/ keeps its own banner, but shares the cookie_consent choice
test.describe('Cookie choices on /cribfin/', () => {
  test('the banner names Google Ads and Tawk.to, and links to the privacy policy', async ({ page }) => {
    await page.goto('/cribfin/');
    const banner = page.locator('#cfCookieOverlay');
    await expect(banner).toBeVisible();
    await expect(banner.locator('.cf-cookie-title')).toHaveText('We value your privacy');
    await expect(banner.locator('p')).toHaveText(
      "We'd like to load Google Ads, to measure which of our ads work, and Tawk.to, for live chat. Both set cookies. " +
        "If you reject them, they don't load at all. You can change your mind any time from \"Cookie settings\" at the bottom of this page. " +
        'See our Privacy Policy for details.',
    );
    await expect(page.locator('#cfCookieAccept')).toHaveText('Accept all');
    await expect(page.locator('#cfCookieReject')).toHaveText('Reject optional');
    const policy = await banner.locator('a').evaluate((a) => (a as HTMLAnchorElement).href);
    expect(new URL(policy).pathname).toBe('/privacy-policy.html');
    expect((await page.request.get(policy)).status()).toBe(200);
  });

  test('nothing from Google or Tawk before a choice or after Reject', async ({ page, blocked }) => {
    await page.goto('/cribfin/');
    await page.waitForLoadState('load');
    await expect(page.locator('#cfCookieOverlay')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(google(blocked)).toEqual([]);
    expect(tawk(blocked)).toEqual([]);
    await press(page, '#cfCookieReject');
    expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('rejected');
    await page.reload();
    await page.waitForLoadState('load');
    await page.waitForTimeout(1000);
    await expect(page.locator('#cfCookieOverlay')).toBeHidden();
    expect(google(blocked)).toEqual([]);
    expect(tawk(blocked)).toEqual([]);
  });

  test('Accept loads Google Ads and Tawk', async ({ page, blocked }) => {
    await page.goto('/cribfin/');
    await expect(page.locator('#cfCookieOverlay')).toBeVisible();
    await press(page, '#cfCookieAccept');
    expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('accepted');
    await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
    await expect.poll(() => tawk(blocked).length).toBeGreaterThan(0);
  });

  test('a choice made on the main site carries over', async ({ page, blocked }) => {
    await presetConsent(page, 'rejected');
    await page.goto('/cribfin/');
    await page.waitForLoadState('load');
    await page.waitForTimeout(1000);
    await expect(page.locator('#cfCookieOverlay')).toBeHidden();
    expect(google(blocked)).toEqual([]);
    expect(tawk(blocked)).toEqual([]);
  });

  test('accepted on the main site loads Google on /cribfin/ with no banner', async ({ page, blocked }) => {
    await presetConsent(page, 'accepted');
    await page.goto('/cribfin/');
    await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
    await expect(page.locator('#cfCookieOverlay')).toBeHidden();
  });
});

// the footer button brings the banner back, whatever was chosen before
test.describe('Cookie settings on /cribfin/', () => {
  const settings = '#cfCookieSettings';
  const choice = (page: Page) => page.evaluate(() => localStorage.getItem('cookie_consent'));

  test('is a real button in the footer, big enough to press', async ({ page }) => {
    await page.goto('/cribfin/');
    const btn = page.locator(`footer ${settings}`);
    await expect(btn).toHaveText('Cookie settings');
    await expect(btn).toHaveAttribute('type', 'button');
    const box = await btn.boundingBox();
    expect(Math.min(box?.height ?? 0, box?.width ?? 0)).toBeGreaterThanOrEqual(24);
  });

  test('Rejected, then Accept: loads both, focus goes in and comes back', async ({ page, blocked }) => {
    // set once and not on every load, so the new choice survives
    await page.goto('/cribfin/');
    await page.evaluate(() => localStorage.setItem('cookie_consent', 'rejected'));
    await page.reload();
    await page.waitForLoadState('load');
    await expect(page.locator('#cfCookieOverlay')).toBeHidden();
    await press(page, settings);
    await expect(page.locator('#cfCookieOverlay')).toBeVisible();
    await expect(page.locator('#cfCookieAccept')).toBeFocused();
    expect(google(blocked)).toEqual([]);
    expect(tawk(blocked)).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(page.locator('#cfCookieOverlay')).toBeHidden();
    await expect(page.locator(settings)).toBeFocused();
    expect(await choice(page)).toBe('accepted');
    await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
    await expect.poll(() => tawk(blocked).length).toBeGreaterThan(0);
  });

  test('Rejected, then Reject again: nothing loads and focus comes back', async ({ page, blocked }) => {
    await presetConsent(page, 'rejected');
    await page.goto('/cribfin/');
    await press(page, settings);
    await expect(page.locator('#cfCookieOverlay')).toBeVisible();
    await press(page, '#cfCookieReject');
    await expect(page.locator('#cfCookieOverlay')).toBeHidden();
    await expect(page.locator(settings)).toBeFocused();
    await page.waitForTimeout(500);
    expect(google(blocked)).toEqual([]);
    expect(tawk(blocked)).toEqual([]);
  });

  test('Accepted, then Reject: clears what they left, reloads, and nothing loads again, here or on /', async ({ page, blocked }) => {
    await page.goto('/cribfin/');
    await page.evaluate(() => localStorage.setItem('cookie_consent', 'accepted'));
    await page.reload();
    await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
    await page.evaluate(() => {
      document.cookie = '_gcl_au=test; path=/';
      document.cookie = 'twk_test=test; path=/';
      document.cookie = 'keep_me=test; path=/';
      localStorage.setItem('twk_test', '1');
      (window as unknown as { __before?: boolean }).__before = true;
    });
    await press(page, settings);
    await expect(page.locator('#cfCookieAccept')).toBeFocused();
    await press(page, '#cfCookieReject');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __before?: boolean }).__before ?? false).catch(() => true), { message: 'page reloads' })
      .toBe(false);
    await page.waitForLoadState('load');
    blocked.length = 0;

    expect(await choice(page)).toBe('rejected');
    const names = await page.evaluate(() => document.cookie.split(';').map((c) => c.split('=')[0].trim()));
    expect(names).toContain('keep_me');
    expect(names.filter((n) => /^(_gcl|twk)/.test(n))).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('twk_test'))).toBeNull();

    for (const path of ['/cribfin/', '/']) {
      await page.goto(path);
      await page.waitForLoadState('load');
      await page.waitForTimeout(1000);
      await expect(page.locator('#cfCookieOverlay, #cookieOverlay')).toBeHidden();
    }
    expect(google(blocked)).toEqual([]);
    expect(tawk(blocked)).toEqual([]);
  });

  test('Accept here counts on the main site too', async ({ page, blocked }) => {
    await page.goto('/cribfin/');
    await expect(page.locator('#cfCookieOverlay')).toBeVisible();
    await press(page, '#cfCookieAccept');
    await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
    blocked.length = 0;
    await page.goto('/');
    await expect.poll(() => google(blocked).length).toBeGreaterThan(0);
    await expect(page.locator('#cookieOverlay')).toBeHidden();
  });
});
