import { test, expect, presetConsent } from './fixtures';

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
