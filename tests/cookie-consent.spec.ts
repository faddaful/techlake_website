import type { Locator } from '@playwright/test';
import type { Page } from '@playwright/test';
import { test, expect, BROKEN_MOUSE_REASON, NO_WEBGL_REASON, presetConsent, projectSize, settleStory, TECHLAKE_PAGES, webglAvailable, type BlockedRequest } from './fixtures';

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

const SWEEP_SIZES = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];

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

  const cases = SWEEP_SIZES.flatMap((size) => (['the top', 'Services'] as const).map((from) => ({ size, from })));
  for (const { size, from } of cases) {
    test(`tabbing on from ${from} at ${size.width}x${size.height} never parks focus out of sight`, async ({ page, browserName }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.setViewportSize(size);
      await page.goto('/');
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      // let the rise-in finish so the reserved space is measured at full height
      await page.waitForTimeout(800);
      if (from === 'Services') {
        await settleStory(page);
        await page.locator('#nav a[href="#services"]').evaluate((a) => (a as HTMLAnchorElement).click());
        // straight on with Tab, without a pause
        await expect.poll(async () => Math.abs(await sectionOffset(page, 'services')), { timeout: 8000 }).toBeLessThanOrEqual(4);
      }

      const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      const hidden: string[] = [];
      const overlapped: string[] = [];
      const faded: string[] = [];
      let controls = 0;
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
        controls++;
        // a story step fades in as the scroll eases along, so give it a moment
        const shows = () => page.evaluate(() => Number(getComputedStyle(document.activeElement?.closest('.step') ?? document.body).opacity));
        if ((await shows()) < 0.5) {
          await expect.poll(shows, { timeout: 3000 }).toBeGreaterThan(0.5).catch(() => faded.push(r.id));
        }
        if (r.hidden) {
          hidden.push(r.id);
          await page.screenshot({ path: info.outputPath(`hidden-${hidden.length}.png`) });
        } else if (r.overlap) overlapped.push(r.id);
      }
      if (overlapped.length) info.annotations.push({ type: 'partly under the banner', description: overlapped.join(', ') });
      expect(controls, 'controls reached').toBeGreaterThan(15);
      // WCAG 2.4.11 (AA): a focused control must not be entirely hidden
      expect(hidden, 'behind the banner').toEqual([]);
      expect(faded, 'focused while invisible').toEqual([]);
    });
  }
});

// px between where a section should sit (just under the header, or the Systems
// stage for Services in the scroll story) and where it does
function sectionOffset(page: Page, id: string): Promise<number> {
  return page.evaluate((id) => {
    const story = document.getElementById('story') as HTMLElement;
    const stage = document.getElementById('stage') as HTMLElement;
    const live = !story.classList.contains('still');
    const max = document.documentElement.scrollHeight - innerHeight;
    const want =
      id === 'services' && live
        ? story.offsetTop + 0.25 * (story.offsetHeight - stage.offsetHeight)
        : (document.getElementById(id) as HTMLElement).getBoundingClientRect().top + scrollY - (document.getElementById('top') as HTMLElement).offsetHeight;
    return Math.round(scrollY - Math.min(want, max));
  }, id);
}

// gets there, and is still there a second later
async function expectAtSection(page: Page, id: string): Promise<void> {
  const off = async () => Math.abs(await sectionOffset(page, id));
  await expect.poll(off, { timeout: 8000, message: `lands on ${id}` }).toBeLessThanOrEqual(4);
  await page.waitForTimeout(1000);
  expect(await off(), `still on ${id} a second later`).toBeLessThanOrEqual(4);
}

// a jump is a smooth scroll that other scripts, and the visitor, can run into
test.describe('Things that happen during a jump', () => {
  const press = (page: Page, href: string) => page.evaluate((h) => (document.querySelector(`#nav a[href="${h}"]`) as HTMLAnchorElement).click(), href);
  const seen = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const r = el.getBoundingClientRect();
      const banner = document.getElementById('cookieOverlay') as HTMLElement;
      const floor = banner.offsetHeight ? banner.getBoundingClientRect().top : innerHeight;
      const roof = (document.getElementById('top') as HTMLElement).getBoundingClientRect().bottom;
      return { control: el.tabIndex >= 0, visible: r.bottom > roof && r.top < floor };
    });

  for (const banner of [true, false]) {
    test.describe(banner ? 'banner open' : 'banner answered', () => {
      test.beforeEach(async ({ page }) => {
        if (!banner) await presetConsent(page, 'rejected');
        await page.goto('/');
        await settleStory(page);
        if (banner) await expect(page.locator('#cookieOverlay')).toBeVisible();
      });

      for (const href of ['#contact', '#services']) {
        test(`Tab part of the way to ${href} finishes it, and the next control is in sight`, async ({ page, browserName }) => {
          await press(page, href);
          await page.waitForTimeout(120);
          await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
          await page.waitForTimeout(300);
          expect(await seen(page)).toEqual({ control: true, visible: true });
          // and nothing is still moving the page
          const y = await page.evaluate(() => scrollY);
          await page.waitForTimeout(800);
          expect(Math.abs((await page.evaluate(() => scrollY)) - y), 'page has stopped').toBeLessThanOrEqual(1);
          const at = await page.evaluate(() => ({
            opacity: Number(getComputedStyle(document.activeElement?.closest('.step') ?? document.body).opacity),
            contact: !!document.activeElement?.closest('#contact'),
          }));
          expect(at.opacity, 'the step it sits in shows').toBeGreaterThan(0.5);
          expect(at.contact, 'focus follows the link').toBe(href === '#contact');
        });
      }

      test('a second link part of the way wins', async ({ page }) => {
        await press(page, '#contact');
        await page.waitForTimeout(120);
        await press(page, '#services');
        await expectAtSection(page, 'services');
      });

      test('Tab long after it, with the page moved since, still shows the control', async ({ page, browserName }) => {
        await press(page, '#products');
        await expectAtSection(page, 'products');
        // dragging the scrollbar or finding text sends the page no input events
        await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        await page.waitForTimeout(200);
        await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
        await page.waitForTimeout(300);
        expect(await seen(page)).toEqual({ control: true, visible: true });
      });
    });
  }

  // Chromium can put the page back at the end of the jump just after Tab has placed
  // focus, but only when Tab lands within a pixel or so of the end, and not every
  // time. So this plays the late step itself, a frame after the site's own scripts
  test('a late step of the smooth scroll cannot pull the page off the control just tabbed to', async ({ page, browserName }, info) => {
    test.skip(projectSize(info) !== 'phone', 'sets its own size; once per browser');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    const mode = await settleStory(page);
    if (mode === 'still') test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
    expect(mode).toBe('live');
    await expect(page.locator('#cookieOverlay')).toBeVisible();
    await press(page, '#services');
    await expectAtSection(page, 'services');
    await page.evaluate(() => {
      const end = scrollY;
      const w = window as unknown as { __late?: { from: number; to: number } };
      document.addEventListener(
        'focusin',
        () =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const from = scrollY;
              scrollTo({ top: end, behavior: 'instant' });
              w.__late = { from, to: scrollY };
            }),
          ),
        { once: true },
      );
    });
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.locator('#sw button').first()).toBeFocused();
    const late = () => page.evaluate(() => (window as unknown as { __late?: { from: number; to: number } }).__late);
    await expect.poll(late).toBeTruthy();
    const step = await late();
    expect((step?.from ?? 0) - (step?.to ?? 0), 'the late step really moved the page').toBeGreaterThan(200);

    await page.waitForTimeout(500);
    expect(await seen(page), 'the swatch is back in sight').toEqual({ control: true, visible: true });
    await expect.poll(() => page.evaluate(() => Number(getComputedStyle(document.activeElement?.closest('.step') as Element).opacity))).toBeGreaterThan(0.9);
  });

  test('hero buttons lift clear of the banner while focused, then the copy goes back', async ({ page, browserName }, info) => {
    test.skip(projectSize(info) !== 'phone', 'sets its own size; once per browser');
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    const live = (await settleStory(page)) === 'live';
    await expect(page.locator('#cookieOverlay')).toBeVisible();
    await page.waitForTimeout(800);
    const btn = page.locator('#story .step').first().locator('a:visible').first();
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    for (let i = 0; i < 8 && !(await btn.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press(tab);
    await expect(btn).toBeFocused();
    const gap = () => btn.evaluate((b) => (document.getElementById('cookieOverlay') as HTMLElement).getBoundingClientRect().top - b.getBoundingClientRect().bottom);
    await expect.poll(gap, { message: 'whole button above the banner' }).toBeGreaterThanOrEqual(0);
    if (!live) return;
    await expect(page.locator('#top')).not.toHaveClass(/\bclear\b/);
    await page.locator('#cookieReject').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.locator('#story .step').first().evaluate((el) => (el as HTMLElement).style.translate)).toBe('');
    await expect(page.locator('#top')).toHaveClass(/\bclear\b/);
  });
});

test.describe('Menu links with the cookie banner still open', () => {
  const PHONES = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 667, height: 375 },
  ];

  for (const size of PHONES) {
    test.describe(`${size.width}x${size.height}`, () => {
      test.beforeEach(async ({ page }, info) => {
        test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
        await page.setViewportSize(size);
      });

      for (const [name, id] of [['Services', 'services'], ['Work', 'products'], ['About', 'about'], ['Book a call', 'contact']]) {
        test(`tapping ${name} in the menu lands on it`, async ({ page }) => {
          await page.goto('/');
          await settleStory(page);
          await expect(page.locator('#cookieOverlay')).toBeVisible();
          await page.locator('#menu').tap();
          await page.locator('#nav').getByRole('link', { name, exact: true }).tap();
          await expect(page.locator('#nav')).toBeHidden();
          await expectAtSection(page, id);
          await expect(page.locator('#cookieOverlay'), 'the banner is back').toBeVisible();
        });
      }

      test('arriving at /#services from another page lands on it', async ({ page }) => {
        await page.goto('/privacy-policy.html');
        await expect(page.locator('#cookieOverlay')).toBeVisible();
        await page.locator('#menu').tap();
        await page.locator('#nav').getByRole('link', { name: 'Services', exact: true }).tap();
        await page.waitForURL(/\/#services$/);
        await page.waitForLoadState('load');
        await settleStory(page);
        await expect(page.locator('#cookieOverlay')).toBeVisible();
        await expectAtSection(page, 'services');
      });
    });
  }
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
