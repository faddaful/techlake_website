import { test as base, expect, type Page, type Request } from '@playwright/test';

const WORK_HOSTS = ['mectek.app', 'sterling.ng', 'phdmedia.com', 'hbmngplc.com', 'worldremit.com', 'redbull.com', 'algorithmmedia.com'];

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
  // the sites the work list links to
  { label: 'work-link', match: (h) => WORK_HOSTS.some((w) => h === w || h.endsWith('.' + w)) },
];

export interface BlockedRequest {
  label: string;
  url: string;
}

export interface FormPost {
  fields: string[];
  // what went out in the hidden spam box; the only value a test ever reads
  trap: string | undefined;
  contentType: string;
}

// multipart bodies from FormData; names only, because the values include the form key
function multipartFieldNames(req: Request): string[] {
  const body = req.postDataBuffer()?.toString('utf8') ?? '';
  return [...body.matchAll(/Content-Disposition: form-data; name="([^"]+)"/gi)].map((m) => m[1]);
}

function multipartTrap(req: Request): string | undefined {
  const body = req.postDataBuffer()?.toString('utf8') ?? '';
  return /name="website_url"\r\n\r\n([^\r]*)\r\n/i.exec(body)?.[1];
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
    posts.push({ fields: multipartFieldNames(req), trap: multipartTrap(req), contentType: req.headers()['content-type'] ?? '' });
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

// Stand-in for Cloudflare's widget. Draws a box at the widget's real size, puts a
// hidden token input beside it and returns an id; reset(id) swaps in a fresh token.
// With render=explicit the page calls render() itself. Without it, as on /cribfin/,
// every .cf-turnstile renders once parsing ends, sized by its data-size.
// With withToken=false there's no token, like a challenge that hasn't finished.
function turnstileStub(withToken: boolean): string {
  return `
(function () {
  // from Cloudflare's widget configurations page
  var SIZES = {
    normal: 'width:300px;height:65px',
    compact: 'width:150px;height:140px',
    flexible: 'width:100%;min-width:300px;height:65px'
  };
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
  window.__turnstile = { renders: 0, resets: 0, lastOpts: null, sizes: [] };
  window.turnstile = {
    render: function (el, opts) {
      if (typeof el === 'string') el = document.querySelector(el);
      var size = (opts && opts.size) || 'normal';
      if (!Object.prototype.hasOwnProperty.call(SIZES, size)) throw new Error('turnstile: bad size ' + size);
      var box = document.createElement('div');
      box.className = 'ts-stub';
      box.style.cssText = SIZES[size] + ';background:#888';
      el.appendChild(box);
      var id = 'stub-' + Object.keys(widgets).length;
      widgets[id] = el;
      window.__turnstile.renders++;
      window.__turnstile.sizes.push(size);
      window.__turnstile.lastOpts = opts ? { hasSitekey: !!opts.sitekey, size: opts.size } : null;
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
  if (document.currentScript.src.indexOf('render=explicit') < 0) {
    var all = function () {
      document.querySelectorAll('.cf-turnstile').forEach(function (el) {
        window.turnstile.render(el, { sitekey: el.dataset.sitekey, size: el.dataset.size });
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all);
    else all();
  }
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

// CI has no GPU, so Chromium shades every lake pixel on the CPU: about 8fps at
// desktop size, with the page too busy to answer a click for a second or more.
// 'light' clips drawing to a corner of the canvas when the renderer is software.
// The scene still loads, compiles, draws and loops exactly as it does for a
// visitor; only the shaded area shrinks. On a real GPU it changes nothing.
// Use 'full' in any test that looks at the lake's pixels.
export type LakeRender = 'light' | 'full';

function clipSoftwareLake(): void {
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    const ctx = (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
    if (ctx instanceof WebGLRenderingContext) {
      const info = ctx.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
      if (/swiftshader|llvmpipe|softpipe|software/i.test(renderer)) {
        ctx.enable(ctx.SCISSOR_TEST);
        ctx.scissor(0, 0, 64, 64);
      }
    }
    return ctx;
  } as typeof orig;
}

// Playwright's default headless Chromium is a separate "headless shell" build. With
// no GPU it mispaints layers over the lake: grey blocks and a missing scrim. Full
// Chromium paints them right on the same software renderer, so anything that reads
// pixels uses that. Pass to test.use() at the top of a spec file.
type ChannelFixture = [
  (args: { browserName: string }, use: (channel: string | undefined) => Promise<void>) => Promise<void>,
  { scope: 'worker' },
];
export const FULL_CHROMIUM: { channel: ChannelFixture } = {
  channel: [async ({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined), { scope: 'worker' }],
};

export const test = base.extend<
  { blocked: BlockedRequest[]; lakeRender: LakeRender; lakeClip: null },
  { mouseInputWorks: boolean }
>({
  lakeRender: ['light', { option: true }],
  lakeClip: [
    async ({ context, lakeRender }, use) => {
      if (lakeRender === 'light') await context.addInitScript(clipSoftwareLake);
      await use(null);
    },
    { auto: true },
  ],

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
export const STAGES = { hero: 0, systems: 0.25, research: 0.46, personal: 0.65, industrial: 0.92 } as const;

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

// ---------- frame clock ----------
// Lets a test hold the lake's frame loop and step it by hand, so what's on the
// canvas depends on the clock and not on how fast the machine renders.

interface FrameClock {
  hold: () => void;
  // runs the waiting frames and returns how many there were
  step: (ms: number) => number;
  // resolves once the browser has really painted, even while frames are held
  painted: () => Promise<void>;
}
type ClockWindow = Window & { __clock: FrameClock };

// call before page.goto; frames run normally until holdFrames()
export async function installFrameClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    const caf = window.cancelAnimationFrame.bind(window);
    const queue = new Map<number, FrameRequestCallback>();
    let id = 1e9;
    let now = 0;
    let held = false;
    window.requestAnimationFrame = (cb) => {
      if (!held) return raf(cb);
      queue.set(++id, cb);
      return id;
    };
    window.cancelAnimationFrame = (n) => {
      if (!queue.delete(n)) caf(n);
    };
    (window as unknown as ClockWindow).__clock = {
      hold: () => {
        held = true;
      },
      step: (ms) => {
        // never behind the real clock, or the scene would see time run backwards
        now = Math.max(performance.now(), now + ms);
        const due = [...queue.values()];
        queue.clear();
        due.forEach((cb) => cb(now));
        return due.length;
      },
      painted: () => new Promise((resolve) => raf(() => raf(() => resolve()))),
    };
  });
}

export async function holdFrames(page: Page): Promise<void> {
  // a frame already asked for still runs on the real clock; let it land first
  await page.evaluate(() => {
    const { hold, painted } = (window as unknown as ClockWindow).__clock;
    hold();
    return painted();
  });
}

export async function stepFrame(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms) => (window as unknown as ClockWindow).__clock.step(ms), ms);
}

export async function painted(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as ClockWindow).__clock.painted());
}

// For tests that do slow work, like a screenshot, between frames. The scene times
// long gaps on the real clock, and two in a row look like a device that can't keep
// up. A second frame straight after ends the run, as it would on a fast machine.
export async function stepAfterPause(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms) => {
    const { step } = (window as unknown as ClockWindow).__clock;
    step(ms);
    step(1);
  }, ms);
}

// jumps to a point in the story and steps frames until the easing has arrived.
// Steps of 400ms or more on the frame clock never count as slow frames, and the
// loop runs them back to back, so the real clock sees no long gaps either.
export async function settleStoryAt(page: Page, v: number): Promise<void> {
  await scrollStoryTo(page, v);
  const settled = await page.evaluate(() => {
    const { step } = (window as unknown as ClockWindow).__clock;
    const look = () =>
      [...document.querySelectorAll('#story .step, #mock, #jump, #jump button')].map((e) => e.getAttribute('style')).join('|');
    let still = 0;
    for (let i = 0; i < 60 && still < 3; i++) {
      const before = look();
      // nothing drawing means nothing moving, which isn't the same as settled
      if (!step(500)) return false;
      still = look() === before ? still + 1 : 0;
    }
    return still >= 3;
  });
  expect(settled, `story never settled at ${v}`).toBe(true);
}

// some headless builds (Linux CI) don't scroll for synthetic touch at all, so try a blank page first
export async function touchScrollWorks(page: Page): Promise<boolean> {
  const probe = await page.context().newPage();
  await probe.setContent('<div style="height:5000px"></div>');
  const cdp = await page.context().newCDPSession(probe);
  await cdp.send('Input.synthesizeScrollGesture', { x: 100, y: 400, yDistance: -300, gestureSourceType: 'touch', speed: 800 });
  const moved = await probe.evaluate(() => scrollY);
  await probe.close();
  return moved >= 100;
}

// gets the sample app usable in whichever mode the story ended up in: in the
// scroll story it only becomes usable at the Personal stage, when it drops inert
export async function reachSampleApp(page: Page, stage: 'personal' | 'industrial' = 'personal'): Promise<StoryMode> {
  const mode = await settleStory(page);
  const mock = page.locator('#mock');
  if (mode === 'still') {
    await (stage === 'industrial' ? page.locator('#sw') : mock).scrollIntoViewIfNeeded();
  } else {
    await scrollStoryTo(page, STAGES[stage]);
  }
  await expect.poll(() => mock.evaluate((el) => (el as HTMLElement).inert), { message: '#mock still inert' }).toBe(false);
  return mode;
}

// ---------- wide fallback font ----------
// Until a web font arrives, or if it never does, text falls back to whatever the
// machine has. On GitHub's runner WebKit and Firefox fall back to DejaVu Sans, 16%
// wider than Arial (21% in bold). The Playwright image has nothing that wide, so a
// page can overflow on one and pass on the other. This is a font with DejaVu's
// widths that's the same everywhere: our own Archivo file at its widest, scaled down.
const WIDE_FONT = `
@font-face { font-family: "Wide Test"; src: url("/fonts/archivo-latin-var.woff2") format("woff2"); font-weight: 400 599; font-stretch: 125%; size-adjust: 91.4%; }
@font-face { font-family: "Wide Test"; src: url("/fonts/archivo-latin-var.woff2") format("woff2"); font-weight: 600 700; font-stretch: 125%; size-adjust: 96.4%; }
:root { --font: "Wide Test" !important; --font-sans: "Wide Test" !important; --font-display: "Wide Test" !important; }`;

// swaps every font on the page for the wide one, and checks that it took
export async function useWideFont(page: Page): Promise<void> {
  await page.addStyleTag({ content: WIDE_FONT });
  const got = await page.evaluate(async () => {
    const widths: number[] = [];
    for (const weight of [400, 700]) {
      await document.fonts.load(`${weight} 16px "Wide Test"`);
      const el = document.createElement('span');
      el.textContent = 'Inspections, tenant vetting, and rent collection';
      el.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;letter-spacing:0;font:${weight} 100px "Wide Test"`;
      document.body.append(el);
      widths.push(el.getBoundingClientRect().width);
      el.remove();
    }
    await document.fonts.ready;
    // let anything that watches sizes catch up
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { widths, families: [document.body, document.querySelector('h1')].map((e) => e && getComputedStyle(e).fontFamily) };
  });
  // the same line in real DejaVu Sans: 2344px regular, 2669px bold
  expect(Math.abs(got.widths[0] - 2344), 'regular is as wide as DejaVu Sans').toBeLessThan(25);
  expect(Math.abs(got.widths[1] - 2669), 'bold is as wide as DejaVu Sans').toBeLessThan(25);
  for (const f of got.families) expect(f, 'the page uses it').toContain('Wide Test');
}
