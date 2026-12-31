import type { Locator, Page } from '@playwright/test';
import { test, expect, BROKEN_MOUSE_REASON, layoutReport, presetConsent, projectSize, settleStory, touchScrollWorks } from './fixtures';

// "Our work": our two products, side by side or stacked. Then "Clients": names in one
// strip that scrolls sideways.
// Links are read, never followed. The client sites are blocked in the fixture too.

const CLIENTS = [
  { name: 'Sterling Bank', href: 'https://sterling.ng/' },
  { name: 'PHD Media', href: 'https://www.phdmedia.com/nigeria/' },
  { name: 'Lafarge Africa, now HBM Nigeria', href: 'https://www.hbmngplc.com/' },
  { name: 'WorldRemit', href: 'https://www.worldremit.com/' },
  { name: 'Red Bull', href: 'https://www.redbull.com/ng-en/' },
  { name: 'Algorithm Media', href: 'https://algorithmmedia.com/' },
];

const PRODUCTS = [
  { id: 'cribfin', name: 'Cribfin', href: '/cribfin/', line: 'Remote management for property in Nigeria.' },
  { id: 'mectek', name: 'Mectek', href: 'https://mectek.app', line: 'Workshop management software for Nigerian mechanics.' },
];

const SIZES = [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 640, height: 400 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

const box = (page: Page) => page.locator('#work-strip .work-scroll');
const buttons = (page: Page) => page.locator('#work-move button');
const left = (page: Page) => box(page).evaluate((b) => b.scrollLeft);
const room = (page: Page) => box(page).evaluate((b) => b.scrollWidth - b.clientWidth);

async function toStrip(page: Page): Promise<void> {
  await page.evaluate(() => document.getElementById('work-strip')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
}

// waits for a glide or a snap to finish
async function atRest(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await left(page);
      const still = now === last;
      last = now;
      return still;
    }, { intervals: [150] })
    .toBe(true);
  return last;
}

// what each entry in a list shows and links to
const entries = (section: Locator) =>
  section.locator('li').evaluateAll((lis) =>
    lis.map((li) => ({
      // a name can hold a line break; screen readers get it as a space
      name: li.querySelector('a, span')?.textContent?.replace(/\s+/g, ' ').trim(),
      href: li.querySelector('a')?.getAttribute('href'),
      links: li.querySelectorAll('a').length,
      target: li.querySelector('a')?.getAttribute('target') ?? null,
      // whatever is left once the name is taken out
      rest: (li.textContent ?? '').replace(li.querySelector('a, span')?.textContent ?? '', '').trim(),
      images: [...li.querySelectorAll('img')].map((i) => i.getAttribute('alt')),
    })),
  );

test('the sections come in order: services, our work, clients, about, contact', async ({ page }) => {
  await presetConsent(page, 'rejected');
  await page.goto('/');
  const found = await page.locator('main section[id]').evaluateAll((els) => els.map((e) => ({ id: e.id, top: e.getBoundingClientRect().top + scrollY })));
  expect(found.map((f) => f.id)).toEqual(['story', 'products', 'clients', 'about', 'contact']);
  // and on screen too: clients sits right below our work
  const y = Object.fromEntries(found.map((f) => [f.id, f.top]));
  expect(y.products).toBeGreaterThan(y.story);
  expect(y.clients).toBeGreaterThan(y.products);
  expect(Math.min(y.about, y.contact)).toBeGreaterThan(y.clients);
});

test.describe('Our work', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('has our two products, in order, each linked to the right place', async ({ page, blocked }) => {
    await page.goto('/');
    const section = page.locator('section#products');
    await expect(section.getByRole('heading', { level: 2 })).toHaveText('Our work');
    await expect(section.locator('.work-head p')).toHaveText('Two products of our own, one for property and one for workshops.');
    await expect(section.getByRole('list')).toHaveCount(1);
    expect(await entries(section)).toEqual(
      PRODUCTS.map(({ name, href, line }) => ({ name, href, links: 1, target: null, rest: line, images: [''] })),
    );
    for (const [i, { id }] of PRODUCTS.entries()) await expect(section.locator('li').nth(i)).toHaveId(id);

    await section.scrollIntoViewIfNeeded();
    await expect
      .poll(() => section.locator('img').evaluateAll((els) => els.every((i) => (i as HTMLImageElement).naturalWidth > 0)), { message: 'both marks load' })
      .toBe(true);
    // showing the list must not touch anyone's site
    expect(blocked.filter((b) => b.label === 'work-link')).toEqual([]);
  });

  for (const size of SIZES) {
    test(`at ${size.width}x${size.height} both products show in full, with nothing to scroll`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.setViewportSize(size);
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const section = page.locator('section#products');
      await expect(section.locator('button')).toHaveCount(0);
      await expect(section.locator('[tabindex], [role="region"]')).toHaveCount(0);

      for (const { id, name } of PRODUCTS) {
        const li = section.locator(`#${id}`);
        await li.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        for (const part of ['a', 'img', 'p']) await expect(li.locator(part), `${name} ${part}`).toBeInViewport({ ratio: 1 });
      }

      const problems = await section.evaluate((s) => {
        const out: string[] = [];
        const vw = document.documentElement.clientWidth;
        for (const el of [s, ...s.querySelectorAll<HTMLElement>('*:not(svg *)')]) {
          const o = getComputedStyle(el);
          if (/auto|scroll/.test(o.overflowX + o.overflowY)) out.push(`${el.tagName}.${el.className} is a scroller`);
          if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth) out.push(`${el.tagName}.${el.className} spills by ${el.scrollWidth - el.clientWidth}`);
        }
        const items = [...s.querySelectorAll('li')].map((li) => li.getBoundingClientRect());
        const [a, b] = items;
        if (items.some((r) => r.left < 0 || r.right > vw)) out.push('an entry runs off the screen');
        if (a.right > b.left + 0.5 && a.bottom > b.top + 0.5) out.push('the entries overlap');
        for (const l of s.querySelectorAll('li a')) {
          const h = l.getBoundingClientRect().height;
          if (h < 44) out.push(`${l.textContent?.trim()} is ${h}px tall`);
        }
        return out;
      });
      expect(problems).toEqual([]);
      const report = await layoutReport(page);
      expect(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
      expect(report.scrolledX, 'page scrolls sideways').toBe(0);
      expect(report.cutOff).toEqual([]);
    });
  }
});

test.describe('Clients list', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('has the six clients, in order, each linked to the right place', async ({ page, blocked }) => {
    await page.goto('/');
    const section = page.locator('section#clients');
    await expect(section.getByRole('heading', { level: 2 })).toHaveText('Clients');
    await expect(section.locator('.work-head p')).toHaveText("Companies we've worked with.");
    await expect(section.getByRole('list')).toHaveCount(1);
    expect(await entries(section)).toEqual(CLIENTS.map(({ name, href }) => ({ name, href, links: 1, target: null, rest: '', images: [] })));
    for (const [i, { name }] of CLIENTS.entries()) await expect(section.getByRole('link').nth(i)).toHaveAccessibleName(name);

    await toStrip(page);
    // showing the list must not touch anyone's site
    expect(blocked.filter((b) => b.label === 'work-link')).toEqual([]);
  });

  for (const size of SIZES) {
    test(`at ${size.width}x${size.height} the strip scrolls and the page does not`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.setViewportSize(size);
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      await toStrip(page);
      expect(await room(page), 'six entries are wider than the strip').toBeGreaterThan(1);

      // at both ends, so an entry that spills out at the far end counts too
      for (const end of [0, 1]) {
        await box(page).evaluate((b, end) => b.scrollTo({ left: end * b.scrollWidth, behavior: 'instant' }), end);
        const report = await layoutReport(page);
        expect(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
        expect(report.scrolledX, 'page scrolls sideways').toBe(0);
        expect(report.cutOff).toEqual([]);
      }

      const problems = await box(page).evaluate((b) => {
        const out: string[] = [];
        const vw = document.documentElement.clientWidth;
        const h = (document.querySelector('#clients h2') as HTMLElement).getBoundingClientRect();
        for (const btn of document.querySelectorAll('#work-move button')) {
          const r = btn.getBoundingClientRect();
          const name = btn.getAttribute('aria-label');
          if (r.width < 44 || r.height < 44) out.push(`${name} is ${r.width}x${r.height}`);
          if (r.left < 0 || r.right > vw) out.push(`${name} runs off the screen`);
          if (vw < 600 && (r.top >= h.bottom || r.bottom <= h.top)) out.push(`${name} is not on the heading's row`);
        }
        const strip = b.getBoundingClientRect();
        if (strip.left < -0.5 || strip.right > vw + 0.5) out.push(`strip runs ${strip.left}..${strip.right} of ${vw}`);
        if (b.scrollHeight > b.clientHeight + 1) out.push(`strip scrolls down by ${b.scrollHeight - b.clientHeight}`);
        for (const a of b.querySelectorAll('a')) {
          const r = a.getBoundingClientRect();
          const name = a.textContent?.trim();
          if (r.height < 44) out.push(`${name} is ${r.height}px tall`);
          if (r.width > strip.width) out.push(`${name} is wider than the strip`);
          if (r.top < strip.top || r.bottom > strip.bottom) out.push(`${name} is cut off top or bottom`);
          if (a.scrollWidth > a.clientWidth + 1) out.push(`${name} spills out of its link`);
        }
        const items = [...b.querySelectorAll('li')].map((li) => li.getBoundingClientRect());
        items.forEach((r, i) => {
          if (i && r.left < items[i - 1].right - 0.5) out.push(`entry ${i + 1} overlaps entry ${i}`);
          if (Math.abs(r.top - items[0].top) > 1) out.push(`entry ${i + 1} wrapped to another row`);
        });
        return out;
      });
      expect(problems).toEqual([]);
    });
  }

  test('the Lafarge name sits on two lines, broken after "Africa,", at every width', async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const link = box(page).getByRole('link', { name: 'Lafarge Africa, now HBM Nigeria', exact: true });
    for (const size of SIZES) {
      await page.setViewportSize(size);
      const lines = await link.evaluate((a) => {
        // group the words by the line they're drawn on
        const text = a.firstChild as Text;
        const rows = new Map<number, string[]>();
        for (const m of text.data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(text, m.index);
          range.setEnd(text, m.index + m[0].length);
          const top = Math.round(range.getBoundingClientRect().top);
          rows.set(top, [...(rows.get(top) ?? []), m[0]]);
        }
        return [...rows].sort(([a], [b]) => a - b).map(([, words]) => words.join(' '));
      });
      expect(lines, `at ${size.width}x${size.height}`).toEqual(['Lafarge Africa,', 'now HBM Nigeria']);
    }
  });

  test('keyboard: the strip is a named stop, arrows scroll it, and every link comes clear of the fades', async ({ page, browserName }) => {
    await page.goto('/');
    // the first screen can still change height while the scene settles
    await settleStory(page);
    await toStrip(page);
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await expect(box(page)).toHaveAttribute('role', 'region');
    await expect(box(page)).toHaveAttribute('aria-label', 'Clients, scrolls sideways');

    await box(page).focus();
    await expect(box(page)).toBeFocused();
    // at a person's pace: WebKit drops arrow presses that land a few ms apart
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
    }
    await expect.poll(() => left(page), { message: 'arrow keys move the strip' }).toBeGreaterThan(40);
    await box(page).evaluate((b) => b.scrollTo({ left: 0, behavior: 'instant' }));
    await atRest(page);

    for (const { name } of CLIENTS) {
      await page.keyboard.press(tab);
      const link = box(page).getByRole('link', { name, exact: true });
      await expect(link, `Tab reaches ${name}`).toBeFocused();
      await atRest(page);
      const clear = await link.evaluate((a) => {
        const r = a.getBoundingClientRect();
        const strip = document.getElementById('work-strip') as HTMLElement;
        const s = strip.getBoundingClientRect();
        // the fades only exist on a side with more to come
        const lfade = strip.classList.contains('more-l') ? Math.max(0, parseFloat(getComputedStyle(a.closest('.work-scroll') as Element).scrollPaddingLeft) - 8) : 0;
        const rfade = strip.classList.contains('more-r') ? 56 : 0;
        return { l: Math.round(r.left - s.left - lfade), r: Math.round(s.right - rfade - r.right), ring: getComputedStyle(a).outlineStyle };
      });
      expect(clear.l, `${name} clear on the left`).toBeGreaterThanOrEqual(0);
      expect(clear.r, `${name} clear on the right`).toBeGreaterThanOrEqual(0);
      expect(clear.ring, `${name} focus ring`).not.toBe('none');
      expect(await page.evaluate(() => scrollX), 'page stays put sideways').toBe(0);
    }
  });

  test('the buttons move the strip to both ends and keep focus there', async ({ page }) => {
    await page.goto('/');
    await settleStory(page);
    await toStrip(page);
    await expect(buttons(page)).toHaveCount(2);
    await expect(buttons(page).first()).toBeVisible();
    const back = page.getByRole('button', { name: 'Scroll back' });
    const on = page.getByRole('button', { name: 'Scroll on' });
    for (const b of [back, on]) {
      const r = await b.boundingBox();
      expect(Math.min(r?.width ?? 0, r?.height ?? 0)).toBeGreaterThanOrEqual(44);
    }
    const max = await room(page);

    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await expect(on).toHaveAttribute('aria-disabled', 'false');
    await on.focus();
    await page.keyboard.press('Enter');
    expect(await atRest(page), 'first press').toBeGreaterThan(20);
    await expect(back).toHaveAttribute('aria-disabled', 'false');

    // enough presses for the narrowest strip
    for (let i = 0; i < 14 && (await on.getAttribute('aria-disabled')) === 'false'; i++) {
      await page.keyboard.press('Enter');
      await atRest(page);
    }
    expect(Math.abs((await left(page)) - max), 'reaches the end').toBeLessThanOrEqual(2);
    await expect(on).toHaveAttribute('aria-disabled', 'true');
    await expect(on, 'focus stays on a dimmed button').toBeFocused();
    await expect(box(page).getByRole('link', { name: 'Algorithm Media', exact: true })).toBeInViewport({ ratio: 1 });

    await back.focus();
    for (let i = 0; i < 14 && (await back.getAttribute('aria-disabled')) === 'false'; i++) {
      await page.keyboard.press('Enter');
      await atRest(page);
    }
    expect(await left(page), 'back at the start').toBeLessThanOrEqual(1);
    await expect(back).toBeFocused();
  });

  test('with reduced motion the buttons jump instead of gliding', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await toStrip(page);
    await expect(buttons(page)).toHaveCount(2);
    await expect(buttons(page).first()).toBeVisible();
    const [now, later] = await box(page).evaluate(async (b) => {
      (document.querySelector('#work-move button[aria-label="Scroll on"]') as HTMLButtonElement).click();
      const now = b.scrollLeft;
      await new Promise((r) => setTimeout(r, 600));
      return [now, b.scrollLeft];
    });
    expect(now, 'moved at once').toBeGreaterThan(20);
    // snapping may still nudge it to the nearest entry, but nothing glides
    expect(Math.abs(later - now)).toBeLessThan(await box(page).evaluate((b) => b.clientWidth * 0.4));
  });

  test('a list that fits has no buttons, no region and no empty Tab stop', async ({ page }) => {
    await page.goto('/');
    await expect(box(page)).toHaveAttribute('tabindex', '0');
    // one name fits at any size
    await page.locator('.work-list li').evaluateAll((els) => els.slice(1).forEach((e) => e.remove()));
    expect(await room(page)).toBeLessThanOrEqual(1);
    await expect(page.locator('#work-move')).toBeHidden();
    for (const a of ['tabindex', 'role', 'aria-label']) await expect(box(page)).not.toHaveAttribute(a, /.*/);
    await expect(page.locator('#work-strip')).not.toHaveClass(/more-/);
  });

  test('a swipe down the strip scrolls the page, and a swipe along it scrolls the strip', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'real touch gestures need CDP, which only Chromium has');
    test.skip(projectSize(info) === 'desktop', 'touch sizes only');
    test.skip(!(await touchScrollWorks(page)), 'synthetic touch scrolling does nothing in this browser build, even on a blank page');
    await page.goto('/');
    await settleStory(page);
    await toStrip(page);
    const r = await box(page).boundingBox();
    if (!r) throw new Error('no strip');
    const cdp = await page.context().newCDPSession(page);
    const swipe = (d: { xDistance?: number; yDistance?: number }) =>
      cdp.send('Input.synthesizeScrollGesture', {
        x: Math.round(r.x + r.width / 2),
        y: Math.round(r.y + r.height / 2),
        gestureSourceType: 'touch',
        speed: 800,
        ...d,
      });

    const y0 = await page.evaluate(() => scrollY);
    await swipe({ xDistance: -200 });
    expect(await atRest(page), 'strip moved').toBeGreaterThan(50);
    expect(Math.abs((await page.evaluate(() => scrollY)) - y0), 'page did not').toBeLessThan(5);

    const x0 = await left(page);
    await swipe({ yDistance: -300 });
    await expect.poll(() => page.evaluate(() => scrollY), { message: 'page moved' }).toBeGreaterThan(y0 + 150);
    expect(Math.abs((await left(page)) - x0), 'strip did not').toBeLessThan(5);
  });

  test('a mouse wheel over the strip scrolls the page', async ({ page, mouseInputWorks }, info) => {
    test.skip(projectSize(info) !== 'desktop', 'mouse sizes only');
    test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
    await page.goto('/');
    await settleStory(page);
    await toStrip(page);
    const r = await box(page).boundingBox();
    if (!r) throw new Error('no strip');
    const y0 = await page.evaluate(() => scrollY);
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0 + 100);
    expect(await left(page)).toBe(0);
  });
});

test.describe('Links to #products', () => {
  // how far the top of the band sits from the bottom of the header
  const offset = (page: Page) =>
    page.evaluate(() => {
      const band = (document.getElementById('products') as HTMLElement).getBoundingClientRect().top;
      return Math.round(band - (document.getElementById('top') as HTMLElement).getBoundingClientRect().bottom);
    });

  for (const motion of ['no-preference', 'reduce'] as const) {
    test.describe(motion === 'reduce' ? 'reduced motion' : 'normal motion', () => {
      test.beforeEach(async ({ page }) => {
        await presetConsent(page, 'rejected');
        await page.emulateMedia({ reducedMotion: motion });
      });

      test('the nav link lands with the band just under the header', async ({ page }) => {
        await page.goto('/');
        await settleStory(page);
        await page.locator('#nav a[href="#products"]').evaluate((a) => (a as HTMLAnchorElement).click());
        await expect(page).toHaveURL(/#products$/);
        await expect.poll(async () => Math.abs(await offset(page)), { timeout: 10_000 }).toBeLessThanOrEqual(2);
        await expect(page.locator('#products h2')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('#top'), 'header is solid over the band').not.toHaveClass(/\bclear\b/);
      });

      test('arriving from another page lands in the same place', async ({ page }) => {
        await page.goto('/privacy-policy.html');
        await page.locator('#nav a[href="/#products"]').evaluate((a) => (a as HTMLAnchorElement).click());
        await page.waitForURL(/\/#products$/);
        await page.waitForLoadState('load');
        await settleStory(page);
        await expect.poll(async () => Math.abs(await offset(page)), { timeout: 10_000 }).toBeLessThanOrEqual(2);
        await expect(page.locator('#products h2')).toBeInViewport({ ratio: 1 });
      });
    });
  }
});

test.describe('Work and clients without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the strip still scrolls sideways, every link is there, and no dead controls show', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#work-move')).toBeHidden();
    await expect(page.locator('#work-strip')).not.toHaveClass(/more-/);
    await expect(box(page)).not.toHaveAttribute('role', /.*/);
    const links = box(page).locator('a');
    expect(await links.evaluateAll((els) => els.map((a) => a.getAttribute('href')))).toEqual(CLIENTS.map((e) => e.href));
    const own = page.locator('#products .own-list a');
    expect(await own.evaluateAll((els) => els.map((a) => a.getAttribute('href')))).toEqual(PRODUCTS.map((e) => e.href));
    expect(await room(page)).toBeGreaterThan(1);
    expect(await box(page).evaluate((b) => getComputedStyle(b).overflowX)).toBe('auto');
    await links.last().scrollIntoViewIfNeeded();
    await expect(links.last()).toBeInViewport({ ratio: 1 });
    expect(await left(page)).toBeGreaterThan(0);
    expect((await layoutReport(page)).scrolledX).toBe(0);
  });
});
