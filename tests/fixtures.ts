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
  // fonts are self-hosted now; anything that still asks Google for them is a bug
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

export type Web3FormsReply =
  | { json: Record<string, unknown>; status?: number }
  | { text: string; status?: number }
  | { abort: true }
  // never answers, so the page's own timeout has to fire
  | { hang: true };

export interface Web3FormsMock {
  posts: FormPost[];
  // resolves the next pending reply when the route was set up with `hold`
  release: () => void;
}

// Records the field names of each post and answers with `reply`. With `hold`,
// the reply waits until release() so a test can look at the in-flight state.
export async function mockWeb3Forms(
  page: Page,
  reply: Web3FormsReply,
  opts: { hold?: boolean } = {},
): Promise<Web3FormsMock> {
  const posts: FormPost[] = [];
  let release = () => {};
  const gate = opts.hold ? new Promise<void>((r) => (release = r)) : Promise.resolve();
  await page.route('https://api.web3forms.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    posts.push({ fields: multipartFieldNames(req), contentType: req.headers()['content-type'] ?? '' });
    await gate;
    if ('hang' in reply) return;
    if ('abort' in reply) {
      await route.abort('failed');
      return;
    }
    const json = 'json' in reply;
    await route.fulfill({
      status: reply.status ?? 200,
      headers: { ...CORS, 'content-type': json ? 'application/json' : 'text/html' },
      body: json ? JSON.stringify(reply.json) : reply.text,
    });
  });
  return { posts, release: () => release() };
}

// Stand-in for Cloudflare's widget in explicit mode. render(el) puts a hidden
// token input inside el and returns an id; reset(id) swaps in a fresh token.
// With withToken=false it renders nothing, like a challenge that hasn't finished.
function turnstileStub(withToken: boolean): string {
  return `
(function () {
  var widgets = {}, n = 0;
  function put(el) {
    if (!${withToken}) return;
    var input = el.querySelector('input[name="cf-turnstile-response"]');
    if (!input) {
      input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'cf-turnstile-response';
      el.appendChild(input);
    }
    input.value = 'test-token-' + (++n);
  }
  window.__turnstile = { renders: 0, resets: 0, lastOpts: null };
  window.turnstile = {
    render: function (el, opts) {
      if (typeof el === 'string') el = document.querySelector(el);
      var id = 'stub-' + Object.keys(widgets).length;
      widgets[id] = el;
      window.__turnstile.renders++;
      window.__turnstile.lastOpts = opts ? { hasSitekey: !!opts.sitekey } : null;
      put(el);
      return id;
    },
    reset: function (id) {
      window.__turnstile.resets++;
      var el = widgets[id];
      if (el) put(el);
    },
    remove: function () {},
    getResponse: function () { return ${withToken} ? 'test-token' : undefined; }
  };
})();
`;
}

export async function mockTurnstile(page: Page, opts: { withToken?: boolean } = {}): Promise<void> {
  const body = turnstileStub(opts.withToken ?? true);
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body }),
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
          '<div style="height:2000px"></div><button id="far" style="width:200px;height:60px">far</button><div style="height:2000px"></div>' +
          '<script>window.__hit="";document.addEventListener("mousedown",function(e){window.__hit=e.target.tagName+(e.target.id||"")})</script>',
      );
      const hit = () => page.evaluate(() => (window as unknown as { __hit: string }).__hit);
      await page.mouse.click(140, 70);
      const near = await hit();
      // the broken build also misses after scrolling, which the first click can't show
      let far: string;
      try {
        await page.locator('#far').click({ timeout: 3000 });
        far = await hit();
      } catch {
        far = 'timeout';
      }
      await page.close();
      await use(near === 'BUTTON' && far === 'BUTTONfar');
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

export function projectBrowser(info: { project: { name: string } }): string {
  return info.project.name.split('-')[0];
}

export interface LayoutReport {
  // px the page can scroll sideways, by scrollWidth and by actually trying
  scrollWidthOver: number;
  scrolledX: number;
  // text that runs past the left or right edge of the viewport
  cutOff: string[];
}

// body has overflow-x: clip, so scrollWidth alone can read 0 while text is
// being cut off at the edge. This also looks for text boxes that cross it.
export async function layoutReport(page: Page): Promise<LayoutReport> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const vw = doc.clientWidth;
    const scrollWidthOver = Math.max(doc.scrollWidth, document.body.scrollWidth) - vw;
    window.scrollTo(10_000, window.scrollY);
    const scrolledX = window.scrollX;
    window.scrollTo(0, window.scrollY);

    const inScroller = (el: Element): boolean => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll') return true;
      }
      return false;
    };

    const clipped = (el: Element): boolean => {
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        const clip = cs.getPropertyValue('clip');
        if ((cs.clipPath && cs.clipPath !== 'none') || (clip && clip !== 'auto')) return true;
      }
      return false;
    };

    const cutOff: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none' || el.closest('[aria-hidden="true"], script, style, noscript')) continue;
      // visually hidden on purpose (skip link until focused, sr-only text)
      if (clipped(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        // fully off screen is a hiding technique (skip link, sr-only), not a cut
        const offscreen = r.right <= 0 || r.left >= vw;
        if (!offscreen && (r.left < -1 || r.right > vw + 1) && !inScroller(el)) {
          const tag = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '');
          cutOff.push(`${tag} "${text.slice(0, 40)}" x ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
          break;
        }
      }
    }
    return { scrollWidthOver, scrolledX, cutOff };
  });
}

// ---------- home page story (the lake scene and its scroll sequence) ----------

export type StoryMode = 'still' | 'wait' | 'live';

// progress at which each services stage is fully in view; matches data-go in Story.astro
export const STAGES = { hero: 0, discovery: 0.25, design: 0.46, prototype: 0.65, system: 0.92 } as const;

export async function storyMode(page: Page): Promise<StoryMode> {
  return page.evaluate(() => {
    const c = document.getElementById('story')?.classList;
    return c?.contains('live') ? 'live' : c?.contains('wait') ? 'wait' : 'still';
  });
}

// waits out "wait": the scene loads after load + idle, and the 6s safety net
// puts still back if it never does
export async function settleStory(page: Page, timeout = 12_000): Promise<StoryMode> {
  await expect.poll(() => storyMode(page), { timeout, message: 'story never left wait' }).not.toBe('wait');
  return storyMode(page);
}

// whether this browser build gives a page a WebGL context at all
export async function webglAvailable(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    try {
      return !!document.createElement('canvas').getContext('webgl');
    } catch {
      return false;
    }
  });
}

export const NO_WEBGL_REASON = 'this headless browser build has no WebGL, so the page correctly stays still; the still path is covered elsewhere';

// story progress the scroll position asks for, worked out the way motion.ts does
export async function storyProgress(page: Page): Promise<number> {
  return page.evaluate(() => {
    const story = document.getElementById('story') as HTMLElement;
    const stage = document.getElementById('stage') as HTMLElement;
    const top0 = story.getBoundingClientRect().top + scrollY;
    const range = Math.max(1, story.offsetHeight - stage.offsetHeight);
    return Math.min(1, Math.max(0, (scrollY - top0) / range));
  });
}

// jumps straight to a point in the story; no smooth scroll
export async function scrollStoryTo(page: Page, v: number): Promise<void> {
  await page.evaluate((v) => {
    const story = document.getElementById('story') as HTMLElement;
    const stage = document.getElementById('stage') as HTMLElement;
    const top0 = story.getBoundingClientRect().top + scrollY;
    const range = Math.max(1, story.offsetHeight - stage.offsetHeight);
    scrollTo({ top: top0 + v * range, behavior: 'instant' });
  }, v);
}

// gets the sample app usable in whichever mode the story ended up in: in the
// scroll story it only becomes usable at the Prototype stage, when it drops inert
export async function reachSampleApp(page: Page, stage: 'prototype' | 'system' = 'prototype'): Promise<StoryMode> {
  const mode = await settleStory(page);
  const mock = page.locator('#mock');
  if (mode === 'still') {
    await (stage === 'system' ? page.locator('#sw') : mock).scrollIntoViewIfNeeded();
  } else {
    await scrollStoryTo(page, STAGES[stage]);
  }
  await expect.poll(() => mock.evaluate((el) => (el as HTMLElement).inert), { message: '#mock still inert' }).toBe(false);
  return mode;
}
