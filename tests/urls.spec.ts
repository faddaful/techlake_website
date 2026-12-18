import { test, expect, presetConsent, projectSize, ALL_URLS, TECHLAKE_PAGES } from './fixtures';

test.describe('URLs and server rules', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  for (const path of ALL_URLS) {
    test(`${path} returns 200`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res, `no response for ${path}`).not.toBeNull();
      expect(res?.status()).toBe(200);
    });
  }

  test('/js/config.php is served as JavaScript and defines TECHLAKE_FORM_KEY', async ({ request, page }) => {
    const res = await request.get('/js/config.php');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type'] ?? '').toMatch(/javascript/i);

    // booleans only, so the key never ends up in a report or log
    const body = await res.text();
    const declared = /^const TECHLAKE_FORM_KEY = "[^"]+";$/m.test(body);
    expect(declared, 'config.php should print TECHLAKE_FORM_KEY as a non-empty string').toBe(true);

    await page.goto('/');
    const usable = await page.evaluate(
      "typeof TECHLAKE_FORM_KEY === 'string' && TECHLAKE_FORM_KEY.length > 0",
    );
    expect(usable, 'TECHLAKE_FORM_KEY should be a non-empty string on the home page').toBe(true);
  });

  test('home page loads /js/config.php and not config.js', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (r) => requested.push(new URL(r.url()).pathname));

    const configResponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/js/config.php');
    await page.goto('/');
    expect((await configResponse).status()).toBe(200);

    await expect(page.locator('script[src="/js/config.php"]')).toHaveCount(1);
    await expect(page.locator('script[src*="config.js"]')).toHaveCount(0);
    expect(requested.filter((p) => /config\.js$/.test(p))).toEqual([]);
  });

  for (const path of TECHLAKE_PAGES) {
    test(`${path} uses the self-hosted font and asks Google for none`, async ({ page, blocked }) => {
      const font = page.waitForResponse((r) => new URL(r.url()).pathname === '/fonts/archivo-latin-var.woff2');
      await page.goto(path);
      expect((await font).status()).toBe(200);
      await page.waitForLoadState('load');
      expect(blocked.filter((b) => b.label === 'google-fonts')).toEqual([]);
      expect(await page.evaluate(() => document.fonts.check('16px Archivo'))).toBe(true);
    });
  }

  test.describe('server-only checks', () => {
    // plain HTTP, so once per browser is enough
    // eslint-disable-next-line no-empty-pattern
    test.beforeEach(({}, info) => {
      test.skip(projectSize(info) !== 'desktop', 'size-independent server check');
    });

    for (const path of ['/ibraheem/', '/ibraheem/index.php']) {
      test(`${path} returns 404`, async ({ request }) => {
        const res = await request.get(path, { maxRedirects: 0 });
        expect(res.status()).toBe(404);
      });
    }

    test('/form-handler.php is gone (404) and accepts no posts', async ({ request }) => {
      expect((await request.get('/form-handler.php', { maxRedirects: 0 })).status()).toBe(404);
      // a field name only; nothing is sent anywhere real
      expect((await request.post('/form-handler.php', { form: { name: 'test' }, maxRedirects: 0 })).status()).toBe(404);
    });

    test('/env-loader.php is refused (403) and prints nothing', async ({ request }) => {
      const res = await request.get('/env-loader.php', { maxRedirects: 0 });
      expect(res.status()).toBe(403);
      expect(await res.text()).not.toMatch(/FORM_KEY|getenv|<\?php/);
    });

    test('/js/config.php prints TURNSTILE_VIA_WEB3FORMS as a boolean, off by default', async ({ request }) => {
      const body = await (await request.get('/js/config.php')).text();
      const m = body.match(/^const TURNSTILE_VIA_WEB3FORMS = (true|false);$/m);
      expect(m, 'TURNSTILE_VIA_WEB3FORMS should be printed as true or false').not.toBeNull();
      // the preview's stand-in .env doesn't switch it on
      expect(m?.[1]).toBe('false');
    });

    for (const path of ['/.env', '/.env.example', '/.htaccess']) {
      test(`${path} is not readable`, async ({ request }) => {
        const res = await request.get(path, { maxRedirects: 0 });
        expect([403, 404]).toContain(res.status());
        const body = await res.text();
        expect(body).not.toMatch(/FORM_KEY\s*=|RewriteEngine|Content-Security-Policy/);
      });
    }

    for (const path of [...TECHLAKE_PAGES, '/cribfin/']) {
      test(`CSP header is set on ${path}`, async ({ request }) => {
        const res = await request.get(path);
        expect(res.status()).toBe(200);
        expect(res.headers()['content-type'] ?? '').toMatch(/text\/html/);
        const csp = res.headers()['content-security-policy'] ?? '';
        expect(csp).toContain("default-src 'self'");
      });
    }
  });
});
