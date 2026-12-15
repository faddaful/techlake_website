import { test as base, expect, type Page, type Request } from '@playwright/test';

// Anything matching these hosts is aborted unless a test mocks it. Keeps real
// form posts, ads and chat out of every run.
const BLOCKED_HOSTS: { label: string; match: (host: string) => boolean }[] = [
  { label: 'web3forms', match: (h) => h === 'api.web3forms.com' },
  { label: 'turnstile', match: (h) => h === 'challenges.cloudflare.com' },
  { label: 'google', match: (h) => h === 'googletagmanager.com' || h.endsWith('.googletagmanager.com') },
  { label: 'google', match: (h) => h === 'google.com' || h.endsWith('.google.com') },
  { label: 'google', match: (h) => h === 'doubleclick.net' || h.endsWith('.doubleclick.net') },
  { label: 'google', match: (h) => h === 'googleadservices.com' || h.endsWith('.googleadservices.com') },
  { label: 'tawk', match: (h) => h === 'tawk.to' || h.endsWith('.tawk.to') },
  // the pre-redesign pages still pull Inter from Google; the redesign self-hosts
  { label: 'google-fonts', match: (h) => h === 'fonts.googleapis.com' || h === 'fonts.gstatic.com' },
];

export interface BlockedRequest {
  label: string;
  url: string;
}

export interface FormPost {
  fields: string[];
  contentType: string;
}

// multipart bodies from FormData; only the field names matter, never the values
function multipartFieldNames(req: Request): string[] {
  const body = req.postDataBuffer()?.toString('utf8') ?? '';
  return [...body.matchAll(/Content-Disposition: form-data; name="([^"]+)"/gi)].map((m) => m[1]);
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
};

export async function mockWeb3Forms(page: Page, body: Record<string, unknown>): Promise<FormPost[]> {
  const posts: FormPost[] = [];
  await page.route('https://api.web3forms.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    posts.push({ fields: multipartFieldNames(req), contentType: req.headers()['content-type'] ?? '' });
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  });
  return posts;
}

// Stand-in for Cloudflare's widget: drops a hidden token field into every
// .cf-turnstile box, which is all the page's own code looks for.
const TURNSTILE_STUB = `
(function () {
  function inject() {
    document.querySelectorAll('.cf-turnstile').forEach(function (box) {
      if (box.querySelector('input[name="cf-turnstile-response"]')) return;
      var input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'cf-turnstile-response';
      input.value = 'test-token';
      box.appendChild(input);
    });
  }
  window.turnstile = { render: function () { inject(); return 'stub'; }, reset: function () {}, remove: function () {}, getResponse: function () { return 'test-token'; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject); else inject();
})();
`;

export async function mockTurnstile(page: Page): Promise<void> {
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: TURNSTILE_STUB }),
  );
}

// skips the banner for tests that aren't about consent
export async function presetConsent(page: Page, value: 'accepted' | 'rejected'): Promise<void> {
  await page.addInitScript((v) => {
    try {
      window.localStorage.setItem('cookie_consent', v);
    } catch {
      // storage can throw on about:blank
    }
  }, value);
}

export const BROKEN_MOUSE_REASON =
  'This browser build delivers mouse events at the wrong coordinates on this host ' +
  '(headless WebKit on macOS 26). Run these in the Linux Playwright image, as CI does.';

export const test = base.extend<{ blocked: BlockedRequest[] }, { mouseInputWorks: boolean }>({
  // clicks a plain button on a blank page. Says nothing about the site; it only
  // tells a broken browser build apart from a real failure.
  mouseInputWorks: [
    async ({ browser }, use) => {
      const page = await browser.newPage();
      await page.setContent(
        '<button style="position:absolute;left:40px;top:40px;width:200px;height:60px">probe</button>' +
          '<script>window.__hit="";document.addEventListener("mousedown",function(e){window.__hit=e.target.tagName})</script>',
      );
      await page.mouse.click(140, 70);
      const hit = await page.evaluate(() => (window as unknown as { __hit: string }).__hit);
      await page.close();
      await use(hit === 'BUTTON');
    },
    { scope: 'worker' },
  ],

  blocked: [
    async ({ context }, use) => {
      const blocked: BlockedRequest[] = [];
      await context.route(
        (url) => BLOCKED_HOSTS.some((b) => b.match(url.hostname)),
        async (route) => {
          const url = route.request().url();
          const host = new URL(url).hostname;
          const label = BLOCKED_HOSTS.find((b) => b.match(host))?.label ?? 'other';
          blocked.push({ label, url });
          await route.abort('blockedbyclient');
        },
      );
      await use(blocked);
    },
    { auto: true },
  ],
});

export { expect };

export const TECHLAKE_PAGES = [
  '/',
  '/privacy-policy.html',
  '/terms-and-conditions.html',
  '/thank-you.html',
] as const;

export const ALL_URLS = [...TECHLAKE_PAGES, '/cribfin/', '/js/config.php'] as const;

export function projectSize(info: { project: { metadata?: Record<string, unknown> } }): string {
  return String(info.project.metadata?.size ?? '');
}
