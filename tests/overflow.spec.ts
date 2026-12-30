import type { Page } from '@playwright/test';
import { test, expect, presetConsent, projectSize, layoutReport, useWideFont, TECHLAKE_PAGES } from './fixtures';

// Every page at every supported width, plus phone landscape and 200% zoom
// stand-ins, in every browser. Runs once per browser, from the phone project.

interface Size {
  label: string;
  width: number;
  height: number;
}

const SIZES: Size[] = [
  { label: '320', width: 320, height: 640 },
  { label: '375', width: 375, height: 667 },
  { label: '390', width: 390, height: 844 },
  { label: '430', width: 430, height: 932 },
  { label: '768', width: 768, height: 1024 },
  { label: '1024', width: 1024, height: 768 },
  { label: '1280', width: 1280, height: 800 },
  { label: '1440', width: 1440, height: 900 },
  { label: '1920', width: 1920, height: 1080 },
  { label: 'landscape 844x390', width: 844, height: 390 },
  { label: 'landscape 667x375', width: 667, height: 375 },
  // 200% browser zoom halves the CSS viewport
  { label: 'zoom 200% of 1280x800', width: 640, height: 400 },
  { label: 'zoom 200% of 1440x900', width: 720, height: 450 },
  { label: 'zoom 200% of 1920x1080', width: 960, height: 540 },
];

const PAGES = [...TECHLAKE_PAGES];

async function expectCribfinFits(page: Page): Promise<void> {
  const report = await layoutReport(page);
  expect.soft(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
  expect.soft(report.scrolledX, 'page scrolls sideways').toBe(0);
  expect.soft(report.cutOff, 'text crossing the viewport edge').toEqual([]);
  // the hero clips its overflow, so check its boxes and not just its text
  const off = await page.locator('.cf-hero-content, .cf-hero-content *').evaluateAll((els) =>
    els
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.left < -0.5 || r.right > document.documentElement.clientWidth + 0.5);
      })
      .map((e) => `${e.tagName.toLowerCase()}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`),
  );
  expect(off, 'hero content off screen').toEqual([]);
  expect(await page.locator('.cf-hero-content').count(), 'hero found').toBeGreaterThan(0);
}

test.describe('No sideways overflow or cut-off text', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(projectSize(info) !== 'phone', 'the sweep sets its own sizes; once per browser');
    await presetConsent(page, 'rejected');
  });

  for (const size of SIZES) {
    for (const path of PAGES) {
      test(`${path} at ${size.label}`, async ({ page }, info) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto(path);
        await page.waitForLoadState('load');
        await page.evaluate(() => document.fonts.ready);

        const report = await layoutReport(page);
        if (report.scrollWidthOver > 0 || report.scrolledX > 0 || report.cutOff.length) {
          await page.screenshot({ path: info.outputPath('overflow.png'), fullPage: true });
        }
        expect.soft(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
        expect.soft(report.scrolledX, 'page scrolls sideways').toBe(0);
        expect(report.cutOff, 'text crossing the viewport edge').toEqual([]);
      });
    }
  }

  for (const size of SIZES) {
    test(`/cribfin/ at ${size.label}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/cribfin/');
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);
      await expectCribfinFits(page);
    });
  }
});

// visitors see the fallback until the web font loads, and /cribfin/ gets its font
// from Google, so a slow or blocked connection leaves it on the fallback for good
test.describe('No sideways overflow with a wide fallback font', () => {
  for (const width of [320, 340, 360, 375, 390, 414, 430]) {
    for (const path of [...PAGES, '/cribfin/']) {
      test(`${path} at ${width}`, async ({ page }, info) => {
        test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
        await presetConsent(page, 'rejected');
        await page.setViewportSize({ width, height: 740 });
        await page.goto(path);
        await page.waitForLoadState('load');
        await useWideFont(page);
        if (path === '/cribfin/') {
          await expectCribfinFits(page);
          return;
        }
        const report = await layoutReport(page);
        expect.soft(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
        expect.soft(report.scrolledX, 'page scrolls sideways').toBe(0);
        expect(report.cutOff, 'text crossing the viewport edge').toEqual([]);
      });
    }
  }
});

test.describe('Form inputs and targets', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('form inputs are at least 16px so iOS does not zoom', async ({ page }) => {
    await page.goto('/#contact');
    for (const id of ['#nm', '#em', '#co', '#ms']) {
      const px = await page.locator(id).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(px, id).toBeGreaterThanOrEqual(16);
      expect((await page.locator(id).boundingBox())?.height ?? 0, `${id} height`).toBeGreaterThanOrEqual(44);
    }
  });

  for (const path of PAGES) {
    test(`targets on ${path}: buttons and nav links 44px tall, small controls 24px`, async ({ page }, info) => {
      await page.goto(path);
      await page.waitForLoadState('load');
      if (projectSize(info) === 'phone') {
        // keyboard, so the check doesn't depend on mouse input
        await page.locator('#menu').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#nav')).toBeVisible();
      }

      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const name = (el: Element) =>
          `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`;
        const visible = (el: Element) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[inert], .hp');
        };
        const main = [...document.querySelectorAll('.btn, #menu, #nav a, #cookieAccept, #cookieReject')];
        for (const el of main) {
          if (!visible(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.height < 44 - 0.5) out.push(`${name(el)} is ${Math.round(r.height)}px tall, needs 44`);
        }
        // everything else you can press that isn't a link inside running text
        const small = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), textarea, select')].filter(
          (el) => !main.includes(el) && !el.closest('p, li, td, dd'),
        );
        for (const el of small) {
          if (!visible(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.height < 24 - 0.5 || r.width < 24 - 0.5) out.push(`${name(el)} is ${Math.round(r.width)}x${Math.round(r.height)}, needs 24x24`);
        }
        return out;
      });
      expect(problems).toEqual([]);
    });
  }
});
