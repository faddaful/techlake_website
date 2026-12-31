import { test, expect, layoutReport, presetConsent, projectSize } from './fixtures';

const DOC_PAGES = ['/privacy-policy.html', '/terms-and-conditions.html', '/thank-you.html'];

test.describe('Long-form pages', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  for (const path of DOC_PAGES) {
    test(`${path}: one h1, inside header.doc-head`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('main#main.doc > header.doc-head h1')).toBeVisible();
    });
  }

  for (const path of ['/privacy-policy.html', '/terms-and-conditions.html']) {
    test(`${path}: paragraphs use the full prose column`, async ({ page }) => {
      await page.goto(path);
      const widths = await page.locator('.prose').evaluate((prose) => {
        const col = prose.getBoundingClientRect().width;
        const ps = [...prose.querySelectorAll(':scope > p')].map((p) => p.getBoundingClientRect().width);
        return { col, narrowest: Math.min(...ps), count: ps.length };
      });
      expect(widths.count).toBeGreaterThan(0);
      expect(widths.col - widths.narrowest).toBeLessThanOrEqual(1);
    });
  }

  // either side of the 600px switch from stacked rows to columns too, and the
  // last three are 200% zoom of 1280, 1440 and 1920
  const widths = [[320, 640], [360, 740], [375, 667], [390, 844], [430, 932], [600, 800], [601, 800], [768, 1024], [844, 390], [1024, 768], [1100, 800], [1280, 800], [1440, 900], [1920, 1080], [640, 400], [720, 450], [960, 540]];
  for (const path of ['/privacy-policy.html', '/terms-and-conditions.html']) {
    test(`${path}: no word splits or spills at any width`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      if (path === '/privacy-policy.html') await expect(page.locator('.prose table')).toHaveCount(4);
      for (const [width, height] of widths) {
        await page.setViewportSize({ width, height });
        const problems = await page.locator('.prose').evaluate((prose) => {
          const out: string[] = [];
          const col = prose.getBoundingClientRect();
          for (const t of prose.querySelectorAll('table')) {
            const r = t.getBoundingClientRect();
            if (r.left < col.left - 1 || r.right > col.right + 1) out.push(`table ${r.left}..${r.right} is wider than its column`);
          }
          const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
            const box = (n.parentElement?.closest('td, th, p, li, h2, h3') ?? prose).getBoundingClientRect();
            // a line may end after a hyphen or a slash, or between the brackets of
            // 25(1)(b), so those count as word ends
            for (const m of n.data.matchAll(/(?:[^\s/)-]|\)(?!\())+[)/-]?|[)/-]/g)) {
              const range = document.createRange();
              range.setStart(n, m.index);
              range.setEnd(n, m.index + m[0].length);
              const rects = [...range.getClientRects()].filter((r) => r.width > 0);
              if (new Set(rects.map((r) => Math.round(r.top))).size > 1) out.push(`"${m[0]}" is split over lines`);
              // the header row is clipped to 1px once the table stacks
              if (box.width > 1 && rects.some((r) => r.right > box.right + 1)) out.push(`"${m[0]}" spills out of its box`);
            }
          }
          return out;
        });
        expect.soft(problems, `at ${width}x${height}`).toEqual([]);
        const report = await layoutReport(page);
        expect.soft(report.scrollWidthOver, `document wider than the viewport at ${width}`).toBeLessThanOrEqual(0);
        expect.soft(report.scrolledX, `page scrolls sideways at ${width}`).toBe(0);
        expect.soft(report.cutOff, `cut off at ${width}`).toEqual([]);
      }
    });
  }

  test('/thank-you.html: generic thanks, a way home, the products, and noindex', async ({ page }) => {
    await page.goto('/thank-you.html');
    await expect(page.locator('h1')).toHaveText('Thanks for getting in touch.');
    const home = page.getByRole('link', { name: 'Back to the home page' });
    await expect(home).toHaveAttribute('href', '/');
    await expect(home).toHaveClass(/\bbtn\b/);
    await expect(page.locator('main').getByRole('link', { name: 'Cribfin', exact: true })).toHaveAttribute('href', '/cribfin/');
    await expect(page.locator('main').getByRole('link', { name: 'Mectek', exact: true })).toHaveAttribute('href', 'https://mectek.app');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // no em dashes in copy
    expect(await page.locator('main').innerText()).not.toMatch(/\u2014/);
  });
});
