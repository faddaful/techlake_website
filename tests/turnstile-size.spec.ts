import { test, expect, layoutReport, mockTurnstile, presetConsent, projectSize } from './fixtures';

// Cloudflare's normal widget is a fixed 300px wide and never shrinks, so narrow
// forms have to ask for the compact one. The stub draws both at their real size.

const FORMS = [
  { path: '/', mount: '#ts', card: '#form' },
  { path: '/cribfin/', mount: '.cf-turnstile', card: '.cf-form-card' },
];
const SIZES = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 667, height: 375 },
];

for (const { path, mount, card } of FORMS) {
  test.describe(`Turnstile on ${path}`, () => {
    for (const size of SIZES) {
      test(`fits the form at ${size.width}x${size.height}`, async ({ page }, info) => {
        test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await presetConsent(page, 'rejected');
        await mockTurnstile(page);
        await page.setViewportSize(size);
        await page.goto(path);
        const box = page.locator(`${mount} .ts-stub`);
        await expect(box).toHaveCount(1, { timeout: 10_000 });

        const room = await page.locator(mount).evaluate((el) => el.clientWidth);
        const sizes = await page.evaluate(() => (window as unknown as { __turnstile: { sizes: string[] } }).__turnstile.sizes);
        expect(sizes, `${room}px of room`).toEqual([room < 300 ? 'compact' : 'normal']);

        const fit = await box.evaluate((el, card) => {
          el.scrollIntoView({ block: 'center', behavior: 'instant' });
          const c = document.querySelector(card) as HTMLElement;
          const s = getComputedStyle(c);
          const outer = c.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          // both corners on screen, on top and not clipped by anything above them
          const seen = [[r.left + 2, r.top + 2], [r.right - 2, r.bottom - 2]].every(([x, y]) => document.elementFromPoint(x, y) === el);
          return {
            left: r.left - outer.left - parseFloat(s.paddingLeft),
            right: outer.right - parseFloat(s.paddingRight) - r.right,
            seen,
          };
        }, card);
        expect(fit.left, 'inside the form on the left').toBeGreaterThanOrEqual(-0.5);
        expect(fit.right, 'inside the form on the right').toBeGreaterThanOrEqual(-0.5);
        expect(fit.seen, 'whole box visible').toBe(true);

        const report = await layoutReport(page);
        expect(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
        expect(report.scrolledX, 'page scrolls sideways').toBe(0);
        expect(errors).toEqual([]);
      });
    }
  });
}
