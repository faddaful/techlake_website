import type { Page, TestInfo } from '@playwright/test';
import {
  test,
  expect,
  presetConsent,
  projectSize,
  projectBrowser,
  settleStory,
  settleStoryAt,
  installFrameClock,
  holdFrames,
  stepFrame,
  storyMode,
  storyProgress,
  scrollStoryTo,
  webglAvailable,
  touchScrollWorks,
  NO_WEBGL_REASON,
  STAGES,
} from './fixtures';

// The lake scene and the scroll story on the home page. The story ships "still",
// a head check adds html.gl when WebGL is there and motion is allowed, the story
// is "wait" while the scene loads, and "live" once both programs link. Anything
// that goes wrong drops back to still.

const LAKE_IMAGE = /\/images\/lake-(800|1200-tall|1600)\.(avif|webp)$/;
const SCENE_CHUNK = /\/_astro\/scene\.[\w-]+\.js$/;

// gets the story to live, or skips when this browser build can't do WebGL
async function requireLive(page: Page): Promise<void> {
  const mode = await settleStory(page);
  if (mode === 'live') return;
  test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
  const flag = await page.evaluate(() => sessionStorage.getItem('tl-still'));
  throw new Error(`WebGL is available but the story is "${mode}" (tl-still=${flag})`);
}

// opacity of the nth .step (0 is the hero)
function stepOpacity(page: Page, i: number): Promise<number> {
  return page.evaluate((i) => Number(getComputedStyle(document.querySelectorAll('#story .step')[i]).opacity), i);
}

const mockInert = (page: Page) => page.locator('#mock').evaluate((el) => (el as HTMLElement).inert);

async function countFrames(page: Page, ms: number): Promise<number> {
  const start = await page.evaluate(() => (window as unknown as { __raf: number }).__raf);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => (window as unknown as { __raf: number }).__raf)) - start;
}

async function countRaf(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __raf: number };
    w.__raf = 0;
    const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      w.__raf += 1;
      return orig(cb);
    };
  });
}

function trackRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => seen.push(new URL(r.url()).pathname));
  return seen;
}

test.describe('Lake scene, every pixel drawn', () => {
  // the one check here that the real, full-size scene starts on this renderer
  test.use({ lakeRender: 'full' });
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('html.gl is set before first paint and the story goes live', async ({ page }) => {
    test.slow();
    const seen = trackRequests(page);
    await page.goto('/');
    // the head check runs before the body is parsed, so this holds at DOMContentLoaded
    const early = await page.evaluate(() => ({
      gl: document.documentElement.classList.contains('gl'),
      story: document.getElementById('story')?.className,
    }));
    if (!early.gl) test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
    expect(early.gl, 'html.gl').toBe(true);
    expect(['story wait', 'story live']).toContain(early.story);

    await expect(page.locator('#story')).toHaveClass(/\blive\b/, { timeout: 12_000 });
    await expect(page.locator('canvas#gl')).toHaveAttribute('aria-hidden', 'true');
    await expect.poll(() => page.locator('#gl').evaluate((c) => Number(getComputedStyle(c).opacity))).toBe(1);
    const size = await page.locator('#gl').evaluate((c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
    expect(size[0]).toBeGreaterThan(1);
    expect(size[1]).toBeGreaterThan(1);
    expect(seen.filter((p) => SCENE_CHUNK.test(p))).toHaveLength(1);
  });
});

test.describe('Lake scene', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('the scene chunk is loaded after load, not with the page', async ({ page }) => {
    await page.goto('/');
    test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
    // no static reference: not in the HTML, not preloaded
    const html = await (await page.request.get('/')).text();
    expect(html).not.toMatch(/scene\.[\w-]+\.js/);
    await requireLive(page);
    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const scene = performance.getEntriesByType('resource').find((r) => /\/_astro\/scene\./.test(r.name));
      return { load: nav.loadEventEnd, scene: scene?.startTime ?? -1 };
    });
    expect(timing.scene).toBeGreaterThanOrEqual(timing.load);
  });

  test('the live path never requests the still lake image', async ({ page }) => {
    const seen = trackRequests(page);
    await page.goto('/');
    await requireLive(page);
    for (const v of [...Object.values(STAGES), 1]) {
      await scrollStoryTo(page, v);
      await page.waitForTimeout(300);
    }
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    expect(seen.filter((p) => LAKE_IMAGE.test(p))).toEqual([]);
  });

  test('without WebGL the story stays still, shows the lake image and skips the scene', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      // only WebGL goes; 2D canvas keeps working
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl/i.test(type)) return null;
        return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof orig;
    });
    const seen = trackRequests(page);
    const image = page.waitForResponse((r) => LAKE_IMAGE.test(new URL(r.url()).pathname));
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.classList.contains('gl'))).toBe(false);
    await expect(page.locator('#story')).toHaveClass('story still');
    expect((await image).status()).toBe(200);
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    await expect(page.locator('#story')).toHaveClass('story still');
    expect(seen.filter((p) => SCENE_CHUNK.test(p))).toEqual([]);
    await expect(page.locator('#gl')).toBeHidden();
    await expect(page.locator('#mock')).toBeVisible();
    expect(await mockInert(page)).toBe(false);
  });

  test('reduced motion: still, no html.gl, no scene, no frame loop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await countRaf(page);
    const seen = trackRequests(page);
    await page.goto('/');
    await page.waitForLoadState('load');
    expect(await page.evaluate(() => document.documentElement.classList.contains('gl'))).toBe(false);
    await expect(page.locator('#story')).toHaveClass('story still');
    await page.waitForTimeout(1500);
    expect(await countFrames(page, 1000)).toBeLessThan(5);
    await expect(page.locator('#story')).toHaveClass('story still');
    expect(seen.filter((p) => SCENE_CHUNK.test(p))).toEqual([]);
    await expect(page.locator('#top')).not.toHaveClass(/\bclear\b/);
  });

  test('losing the WebGL context drops back to still, with the page usable', async ({ page }) => {
    await page.goto('/');
    await requireLive(page);
    await scrollStoryTo(page, STAGES.research);
    await page.waitForTimeout(600);
    const lost = await page.evaluate(() => {
      const gl = (document.getElementById('gl') as HTMLCanvasElement).getContext('webgl');
      const ext = gl?.getExtension('WEBGL_lose_context');
      ext?.loseContext();
      return !!ext;
    });
    test.skip(!lost, 'this browser has no WEBGL_lose_context extension to force a loss');
    await expect(page.locator('#story')).toHaveClass('story still', { timeout: 5000 });
    expect(await mockInert(page)).toBe(false);
    await expect(page.locator('#gl')).toBeHidden();
    await expect(page.locator('#top')).not.toHaveClass(/\bclear\b/);
    // every step is laid out as normal copy again
    for (let i = 0; i < 5; i++) expect(await stepOpacity(page, i), `step ${i}`).toBe(1);
    // the visitor is left near what they were reading, not thrown to the top
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  });

  test('a scene chunk that fails to load drops back to still', async ({ page }) => {
    await page.route(SCENE_CHUNK, (r) => r.abort('failed'));
    await page.goto('/');
    test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
    await expect(page.locator('#story')).toHaveClass('story still', { timeout: 12_000 });
    expect(await mockInert(page)).toBe(false);
    expect(await page.evaluate(() => sessionStorage.getItem('tl-still'))).toBe('1');
  });

  test('if motion.ts never runs, the 6s safety net restores still', async ({ page }) => {
    await page.route(/\/_astro\/Story\.astro[^/]*\.js$/, (r) => r.abort('failed'));
    await page.goto('/');
    test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
    await expect(page.locator('#story')).toHaveClass('story wait');
    await expect(page.locator('#story')).toHaveClass('story still', { timeout: 9000 });
  });

  test('a device that stays slow at the lowest scale goes still and stays still for the session', async ({ page }) => {
    // every frame reports ~50ms more than it took, so the scene sees a slow device
    await page.addInitScript(() => {
      const orig = window.requestAnimationFrame.bind(window);
      let extra = 0;
      window.requestAnimationFrame = (cb) =>
        orig((t) => {
          extra += 50;
          cb(t + extra);
        });
    });
    await page.goto('/');
    await requireLive(page);
    await expect(page.locator('#story')).toHaveClass('story still', { timeout: 30_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('tl-still'))).toBe('1');

    const seen = trackRequests(page);
    await page.reload();
    await page.waitForLoadState('load');
    expect(await page.evaluate(() => document.documentElement.classList.contains('gl'))).toBe(false);
    await page.waitForTimeout(1500);
    await expect(page.locator('#story')).toHaveClass('story still');
    expect(seen.filter((p) => SCENE_CHUNK.test(p))).toEqual([]);
  });

  // Both of these really hold the main thread: the scene times long gaps with
  // performance.now(), so a made-up frame timestamp proves nothing.
  async function blockFrames(page: Page, ms: number, frames: number): Promise<void> {
    await page.evaluate(
      ({ ms, frames }) => {
        const w = window as unknown as { __held: number };
        w.__held = 0;
        const hold = () => {
          const until = performance.now() + ms;
          while (performance.now() < until);
          if (++w.__held < frames) requestAnimationFrame(hold);
        };
        requestAnimationFrame(hold);
      },
      { ms, frames },
    );
  }

  test('a device that takes 450ms a frame goes still and stays still for the session', async ({ page }) => {
    test.slow();
    await page.goto('/');
    await requireLive(page);
    await scrollStoryTo(page, STAGES.research);
    // two sets of six long frames, one to drop the scale and one to give up, plus the 2.5s warm-up
    await blockFrames(page, 450, 40);
    await expect(page.locator('#story')).toHaveClass('story still', { timeout: 40_000 });
    const held = await page.evaluate(() => (window as unknown as { __held: number }).__held);
    expect(held, 'gave up before the frames ran out').toBeLessThan(40);
    expect(await page.evaluate(() => sessionStorage.getItem('tl-still'))).toBe('1');
    expect(await mockInert(page)).toBe(false);
    await expect(page.locator('#top')).not.toHaveClass(/\bclear\b/);
    await page.reload();
    await page.waitForLoadState('load');
    await expect(page.locator('#story')).toHaveClass('story still');
  });

  test('a steady 30fps, as battery savers cap it, keeps the lake at full resolution', async ({ page }) => {
    await installFrameClock(page);
    await page.goto('/');
    await requireLive(page);
    await holdFrames(page);
    const width = () => page.locator('#gl').evaluate((c) => (c as HTMLCanvasElement).width);
    const before = await width();
    // jump the frame clock well ahead first: past the warm-up, and far enough that
    // a busy machine can't catch it up and stretch the gaps
    await stepFrame(page, 60_000);
    const drawn = await page.evaluate(() => {
      const { step } = (window as unknown as { __clock: { step: (ms: number) => number } }).__clock;
      let n = 0;
      for (let i = 0; i < 400; i++) n += step(1000 / 30);
      return n;
    });
    expect(drawn, 'frames drawn').toBeGreaterThanOrEqual(400);
    expect(await storyMode(page)).toBe('live');
    expect(await width(), 'canvas width').toBe(before);
    expect(await page.evaluate(() => sessionStorage.getItem('tl-still'))).toBeNull();
  });

  test('one long gap, like a laptop waking, does not end the scene', async ({ page }) => {
    await page.goto('/');
    await requireLive(page);
    // past the warm-up, when gaps start to count
    await page.waitForTimeout(3000);
    await blockFrames(page, 2000, 1);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __held: number }).__held)).toBe(1);
    await page.waitForTimeout(1000);
    expect(await storyMode(page)).toBe('live');
    expect(await page.evaluate(() => sessionStorage.getItem('tl-still'))).toBeNull();
  });

  test('rendering stops once the story is scrolled off screen', async ({ page }) => {
    await countRaf(page);
    await page.goto('/');
    await requireLive(page);
    // frame rate depends on the machine, so wait for the frames and time them
    const frames = () => page.evaluate(() => (window as unknown as { __raf: number }).__raf);
    const from = await frames();
    const began = Date.now();
    await expect.poll(frames, { message: 'running on the first screen', timeout: 15_000 }).toBeGreaterThan(from + 10);
    // off screen, watch for at least as long as those frames took to draw
    const watch = Math.max(1000, Date.now() - began);
    await page.evaluate(() => document.getElementById('contact')?.scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(500);
    expect(await countFrames(page, watch), 'still drawing off screen').toBeLessThan(5);
  });

  test('a late first frame does not break the story', async ({ page }) => {
    // on a busy device the first frame's timestamp can be older than the moment
    // the scene asked for it, so the first step in time is negative
    await page.addInitScript(() => {
      let late = false;
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        if (this.id === 'gl') late = true;
        return (getContext as (...a: unknown[]) => unknown).apply(this, args);
      } as typeof getContext;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        const back = late ? 200 : 0;
        late = false;
        return raf((t) => cb(t - back));
      };
    });
    await page.goto('/');
    await requireLive(page);
    await scrollStoryTo(page, STAGES.personal);
    await expect.poll(() => stepOpacity(page, 3), { message: 'Personal step shows' }).toBeGreaterThan(0.9);
    expect(await stepOpacity(page, 0), 'hero has gone').toBeLessThan(0.1);
  });

  test('the story eases towards the scroll position', async ({ page }) => {
    await installFrameClock(page);
    await page.goto('/');
    await requireLive(page);
    await holdFrames(page);
    // run the frame clock well ahead, or a stall on a busy machine lets the real
    // clock catch up and the 16ms frame below turns into a long one
    await stepFrame(page, 60_000);
    await scrollStoryTo(page, STAGES.systems);
    // one frame in, a story with weight has barely started to move
    await stepFrame(page, 16);
    expect(await stepOpacity(page, 1), 'Systems one frame after the jump').toBeLessThan(0.1);
    await settleStoryAt(page, STAGES.systems);
    expect(await stepOpacity(page, 1), 'Systems once settled').toBeGreaterThan(0.9);
  });

  test('device pixel ratio is capped at 2', async ({ browser, browserName }, info) => {
    test.skip(browserName === 'firefox', 'Firefox in Playwright does not emulate deviceScaleFactor');
    test.skip(projectSize(info) !== 'desktop', 'once per browser');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 3 });
    await ctx.route((u) => u.hostname !== 'localhost' && u.hostname !== 'host.docker.internal', (r) => r.abort());
    await ctx.addInitScript(() => localStorage.setItem('cookie_consent', 'rejected'));
    const page = await ctx.newPage();
    await page.goto(new URL('/', info.project.use.baseURL).href);
    await requireLive(page);
    const ratio = await page.locator('#gl').evaluate((c) => (c as HTMLCanvasElement).width / c.clientWidth);
    await ctx.close();
    expect(ratio).toBeGreaterThan(0);
    expect(ratio).toBeLessThanOrEqual(2);
  });

  test('phones get the shorter story', async ({ page }, info) => {
    await page.goto('/');
    await requireLive(page);
    const vh = await page.evaluate(() => (document.getElementById('story') as HTMLElement).offsetHeight / innerHeight);
    const expected = projectSize(info) === 'phone' ? 4.8 : 6.8;
    expect(vh).toBeCloseTo(expected, 1);
    if (projectSize(info) === 'phone') {
      // phone landscape counts as a phone too
      await page.setViewportSize({ width: 844, height: 390 });
      await expect.poll(() => page.evaluate(() => (document.getElementById('story') as HTMLElement).offsetHeight / innerHeight)).toBeCloseTo(4.8, 1);
    }
  });
});

test.describe('Scroll story', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
    await page.goto('/');
    await requireLive(page);
  });

  test('the app stays inert until the Personal stage, and swatches show at Industrial', async ({ page }) => {
    expect(await mockInert(page), 'at the hero').toBe(true);
    for (const [name, v] of [['systems', STAGES.systems], ['research', STAGES.research]] as const) {
      await scrollStoryTo(page, v);
      await page.waitForTimeout(800);
      expect(await mockInert(page), `at ${name}`).toBe(true);
    }
    await scrollStoryTo(page, STAGES.personal);
    await expect.poll(() => mockInert(page), { message: 'at personal' }).toBe(false);
    await expect.poll(() => stepOpacity(page, 3)).toBeGreaterThan(0.9);
    expect(await stepOpacity(page, 4), 'Industrial step not shown yet').toBeLessThan(0.1);

    await scrollStoryTo(page, STAGES.industrial);
    await expect.poll(() => stepOpacity(page, 4)).toBeGreaterThan(0.9);
    await expect(page.locator('#sw')).toBeVisible();
    await expect(page.locator('#sw button').first()).toBeInViewport();
    expect(await mockInert(page), 'at industrial').toBe(false);

    // and back again
    await scrollStoryTo(page, STAGES.systems);
    await expect.poll(() => mockInert(page), { message: 'back at systems' }).toBe(true);
  });

  test('the header is clear while the stage is pinned and solid as soon as it leaves', async ({ page }) => {
    const top = page.locator('#top');
    // px past the point where the stage stops being pinned
    const pastEnd = (px: number) =>
      page.evaluate((px) => {
        const story = document.getElementById('story') as HTMLElement;
        const stage = document.getElementById('stage') as HTMLElement;
        scrollTo({ top: story.offsetTop + story.offsetHeight - stage.offsetHeight + px, behavior: 'instant' });
      }, px);
    const stageTop = () => page.evaluate(() => Math.round((document.getElementById('stage') as HTMLElement).getBoundingClientRect().top));

    await expect(top).toHaveClass(/\bclear\b/);
    await scrollStoryTo(page, 0.5);
    await expect(top).toHaveClass(/\bclear\b/);
    await pastEnd(-4);
    await expect(top, 'last moment pinned').toHaveClass(/\bclear\b/);
    expect(await stageTop()).toBe(0);
    await pastEnd(8);
    await expect(top, 'stage has moved 8px').not.toHaveClass(/\bclear\b/);
    expect(await stageTop()).toBeLessThan(0);
    // the bar fades in over the UI transition
    const alpha = () =>
      top.evaluate((el) => {
        const s = getComputedStyle(el);
        // a colour with no alpha part is opaque
        const parts = s.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
        return (s.backgroundColor === 'transparent' ? 0 : (parts[3] ?? 1)) * Number(s.opacity);
      });
    await expect.poll(alpha, { message: 'solid bar is fully opaque' }).toBe(1);
    // still solid as the app and the last step pass under it, and beyond
    for (const px of [200, 500, 1500]) {
      await pastEnd(px);
      await expect(top, `${px}px on`).not.toHaveClass(/\bclear\b/);
    }
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expect(top).toHaveClass(/\bclear\b/);
  });

  test('the jump bar sits right after the hero, shows on focus, and each button lands on its stage', async ({ page }) => {
    const jump = page.locator('#jump');
    expect(
      await jump.evaluate((el) => el.previousElementSibling === document.querySelector('#story .step')),
      'jump bar follows the hero in the DOM',
    ).toBe(true);
    expect(await jump.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(0);

    const buttons = jump.locator('button[data-go]');
    await expect(buttons).toHaveText(['Systems', 'R&D', 'Personal', 'Industrial']);
    const stops = [STAGES.systems, STAGES.research, STAGES.personal, STAGES.industrial];
    for (let i = 0; i < 4; i++) {
      const b = buttons.nth(i);
      await b.focus();
      expect(await jump.evaluate((el) => getComputedStyle(el).opacity), 'visible while focused').toBe('1');
      await page.keyboard.press('Enter');
      await expect.poll(() => storyProgress(page), { timeout: 8000, message: `${await b.textContent()} lands at ${stops[i]}` }).toBeCloseTo(stops[i], 1);
      await expect.poll(async () => Math.abs((await storyProgress(page)) - stops[i]), { timeout: 8000 }).toBeLessThan(0.02);
      await expect.poll(() => stepOpacity(page, i + 1), { timeout: 5000 }).toBeGreaterThan(0.9);
      await expect(b).toHaveAttribute('aria-current', 'step');
    }
  });

  test('Tab from the hero reaches the jump bar first', async ({ page, browserName }) => {
    const last = page.locator('#story .step').first().locator('a:visible').last();
    await last.focus();
    // WebKit tabs past links and buttons unless Option is held, like Safari's default
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.locator('#jump button').first()).toBeFocused();
    expect(await page.locator('#jump').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });

  test('after a jump to Services, Tab carries on from the Systems copy and Shift+Tab goes to the jump bar', async ({ page, browserName }) => {
    const alt = browserName === 'webkit' ? 'Alt+' : '';
    const jumpToServices = async () => {
      await page.locator('#nav a[href="#services"]').evaluate((a) => (a as HTMLAnchorElement).click());
      await expect(page.locator('#story .step').nth(1)).toBeFocused();
      // all the way there: cutting a smooth scroll short here upsets the next one in Chromium
      await expect.poll(async () => Math.abs((await storyProgress(page)) - STAGES.systems), { timeout: 8000 }).toBeLessThan(0.001);
    };
    await jumpToServices();
    await page.keyboard.press(`${alt}Shift+Tab`);
    // on small landscape phones there's no jump bar, but none of these projects are that size
    await expect(page.locator('#jump button').last()).toBeFocused();

    await scrollStoryTo(page, 0);
    await jumpToServices();
    await page.keyboard.press(`${alt}Tab`);
    const where = await page.evaluate(() => {
      const copy = document.querySelectorAll('#story .step')[1];
      const el = document.activeElement as HTMLElement;
      return { tag: el.tagName, forward: !!(copy.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    expect(where, 'next stop is a control further down, not back at the hero').toEqual({ tag: 'BUTTON', forward: true });
  });

  test('"See our services" and nav Services go to the Systems stage', async ({ page }, info) => {
    if (projectSize(info) !== 'phone') {
      // hidden in the phone story layout
      await page.getByRole('link', { name: 'See our services' }).focus();
      await page.keyboard.press('Enter');
      await expect.poll(async () => Math.abs((await storyProgress(page)) - STAGES.systems), { timeout: 8000 }).toBeLessThan(0.02);
      // the scroll position comes from a mark at the top of the story, but focus belongs on the copy
      await expect(page.locator('#story .step').nth(1)).toBeFocused();
      await scrollStoryTo(page, 0);
      await page.waitForTimeout(300);
    }
    await page.locator('#nav a[href="#services"]').evaluate((a) => (a as HTMLAnchorElement).click());
    await expect.poll(async () => Math.abs((await storyProgress(page)) - STAGES.systems), { timeout: 8000 }).toBeLessThan(0.02);
    await expect.poll(() => stepOpacity(page, 1)).toBeGreaterThan(0.9);
    await expect(page).toHaveURL(/#services$/);
  });

});

test('the four services, in order, each with its own jump button', async ({ page }) => {
  await presetConsent(page, 'rejected');
  await page.goto('/');
  // the first step is the hero
  const steps = page.locator('#story .step');
  await expect(steps).toHaveCount(5);
  await expect(steps.locator('h2')).toHaveText([
    'SaaS and systems engineering',
    'Robotics consulting for R&D',
    'Personal and educational robots',
    'Robotics for industrial use',
  ]);
  await expect(page.locator('#jump button')).toHaveText(['Systems', 'R&D', 'Personal', 'Industrial']);
  await expect(steps.nth(3).locator('.note')).toHaveText('Sample app, made up for this page.');
  await expect(steps.nth(4).locator('#sw')).toHaveCount(1);
});

// everything in the stage that copy must not run into
const BESIDE = '#mock, #mock .part, #mock .tag, #jump, #jump button, #top, .cl';

// ids, classes or text of the ones showing right now
function shownBeside(page: Page): Promise<string[]> {
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((e) => e.getBoundingClientRect().width > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        .map((e) => e.id || e.className || (e.textContent ?? '')),
    BESIDE,
  );
}

// copy in step i (0 is the hero) that's hidden, off the screen or over something else
function copyProblems(page: Page, i: number): Promise<string[]> {
  return page.evaluate(
    ({ i, sel }) => {
      const out: string[] = [];
      const shown = (e: Element) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      };
      const others = [...document.querySelectorAll(sel)].filter(shown);
      const step = document.querySelectorAll('#story .step')[i];
      for (const el of step.querySelectorAll('h1, h2, p, #sw, .btn:not(.alt)')) {
        const r = el.getBoundingClientRect();
        const name = el.id || el.textContent?.trim().slice(0, 30);
        if (!shown(el)) out.push(`${name} is hidden`);
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${name} runs off the screen`);
        for (const o of others) {
          const b = o.getBoundingClientRect();
          if (r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1) {
            out.push(`${name} (${Math.round(r.top)}..${Math.round(r.bottom)}) overlaps ${o.id || o.className} "${o.textContent?.trim().slice(0, 20)}" (${Math.round(b.top)}..${Math.round(b.bottom)})`);
          }
        }
      }
      return out;
    },
    { i, sel: BESIDE },
  );
}

test.describe('Hero and first service in the scroll story', () => {
  const sizes = [[320, 568], [375, 667], [390, 844], [480, 320], [568, 320], [599, 400], [640, 400], [667, 375], [720, 450], [844, 390], [768, 1024], [1440, 900]];
  for (const [width, height] of sizes) {
    test(`at ${width}x${height} the copy is in sight and clear of the labels and the jump bar`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.setViewportSize({ width, height });
      await presetConsent(page, 'rejected');
      await installFrameClock(page);
      await page.goto('/');
      await requireLive(page);
      await page.evaluate(() => document.fonts.ready);
      await holdFrames(page);

      await settleStoryAt(page, STAGES.hero);
      expect(await copyProblems(page, 0), 'hero').toEqual([]);

      await settleStoryAt(page, STAGES.systems);
      expect(await stepOpacity(page, 1), 'first service shows').toBeGreaterThan(0.9);
      expect((await shownBeside(page)).filter((n) => n === 'cl'), 'the three labels show').toHaveLength(3);
      expect(await copyProblems(page, 1), 'first service').toEqual([]);
    });
  }
});

test.describe('Copy beside the sample app', () => {
  // short and wide, then a small phone and a laptop
  const sizes = [[568, 320], [640, 400], [667, 375], [720, 450], [844, 390], [320, 568], [1440, 900]];
  for (const [width, height] of sizes) {
    test(`at ${width}x${height} the sample label and the last two steps are in sight and clear of the app`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.setViewportSize({ width, height });
      await presetConsent(page, 'rejected');
      await installFrameClock(page);
      await page.goto('/');
      await requireLive(page);
      await page.evaluate(() => document.fonts.ready);
      await holdFrames(page);

      for (const [i, v] of [[3, STAGES.personal], [4, STAGES.industrial]]) {
        await settleStoryAt(page, v);
        expect(await stepOpacity(page, i), `step ${i} shows`).toBeGreaterThan(0.9);
        const step = page.locator('#story .step').nth(i);
        if (i === 3) {
          const note = step.getByText('Sample app, made up for this page.', { exact: true });
          await expect(note).toBeVisible();
          await expect(note).toBeInViewport({ ratio: 1 });
        }
        expect(await shownBeside(page), 'the app shows').toContain('mock');
        const problems = await copyProblems(page, i);
        expect(problems, `step ${i}`).toEqual([]);
      }
    });
  }
});

test('the jump bar steps aside while the cookie banner is open', async ({ page }) => {
  // no stored choice, so the banner shows
  await page.goto('/');
  await requireLive(page);
  await expect(page.locator('#cookieOverlay')).toBeVisible();
  await scrollStoryTo(page, STAGES.research);
  await page.waitForTimeout(800);
  expect(await page.locator('#jump').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
  await page.locator('#cookieReject').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cookieOverlay')).toBeHidden();
  await expect.poll(() => page.locator('#jump').evaluate((el) => getComputedStyle(el).visibility)).toBe('visible');
});

test.describe('Arriving at /#services from another page', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  // the visitor ends up on Systems and stays there. Looking once isn't enough:
  // WebKit can redo its own jump to #services a few hundred ms after load
  async function expectStaysOnSystems(page: Page): Promise<void> {
    const mode = await settleStory(page);
    if (mode === 'still') test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
    expect(mode).toBe('live');
    const off = async () => Math.abs((await storyProgress(page)) - STAGES.systems);
    await expect.poll(off, { timeout: 5000 }).toBeLessThan(0.03);
    await page.waitForTimeout(1200);
    expect(await off(), 'still there 1.2s later').toBeLessThan(0.03);
    await expect.poll(() => stepOpacity(page, 1)).toBeGreaterThan(0.9);
    await expect(page.locator('#story .step').nth(1).locator('h2')).toBeInViewport();
  }

  test('lands on the Systems stage', async ({ page }) => {
    await page.goto('/privacy-policy.html');
    const link = page.locator('#nav a[href="/#services"]');
    await expect(link).toHaveCount(1);
    await link.evaluate((a) => (a as HTMLAnchorElement).click());
    await page.waitForURL(/\/#services$/);
    await page.waitForLoadState('load');
    await expectStaysOnSystems(page);
  });

  test('a late jump by the browser itself still ends on the Systems stage', async ({ page }) => {
    // going to the same #link again makes every engine redo its own jump, which is
    // what WebKit does unprompted on a busy machine
    await page.addInitScript(() => {
      addEventListener('load', () => setTimeout(() => location.replace('#services'), 300));
    });
    await page.goto('/#services');
    await page.waitForLoadState('load');
    await page.waitForTimeout(400);
    await expectStaysOnSystems(page);
  });

  test('with reduced motion, lands on the services copy', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/privacy-policy.html');
    await page.locator('#nav a[href="/#services"]').evaluate((a) => (a as HTMLAnchorElement).click());
    await page.waitForURL(/\/#services$/);
    await page.waitForLoadState('load');
    expect(await storyMode(page)).toBe('still');
    await expect(page.locator('#story .step').nth(1).locator('h2')).toBeInViewport();
  });
});

test.describe('Touch over the stage', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('pointer and touch listeners never block scrolling', async ({ page }) => {
    await page.goto('/');
    await requireLive(page);
    const r = await page.evaluate(() => {
      const stage = (document.getElementById('stage') as HTMLElement);
      const out: Record<string, string | boolean> = {};
      for (const el of [stage, (document.getElementById('gl') as HTMLElement), (document.getElementById('story') as HTMLElement), document.body, document.documentElement]) {
        out[`touch-action ${el.id || el.tagName.toLowerCase()}`] = getComputedStyle(el).touchAction;
      }
      for (const type of ['pointerdown', 'pointermove']) {
        const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', clientX: 100, clientY: 300 });
        stage.dispatchEvent(e);
        out[`${type} prevented`] = e.defaultPrevented;
      }
      if (typeof TouchEvent === 'function') {
        for (const type of ['touchstart', 'touchmove']) {
          const e = new TouchEvent(type, { bubbles: true, cancelable: true });
          stage.dispatchEvent(e);
          out[`${type} prevented`] = e.defaultPrevented;
        }
      }
      return out;
    });
    for (const [k, v] of Object.entries(r)) {
      if (k.startsWith('touch-action')) expect(v, k).not.toMatch(/none|pinch-zoom$/);
      else expect(v, k).toBe(false);
    }
  });

  test('a swipe over the stage scrolls the page', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'real touch gestures need CDP, which only Chromium has');
    test.skip(projectSize(info) === 'desktop', 'touch sizes only');
    test.skip(!(await touchScrollWorks(page)), 'synthetic touch scrolling does nothing in this browser build, even on a blank page');
    await page.goto('/');
    await requireLive(page);
    const cdp = await page.context().newCDPSession(page);
    const vp = (page.viewportSize() ?? { width: 390, height: 844 });
    const before = await page.evaluate(() => scrollY);
    await cdp.send('Input.synthesizeScrollGesture', {
      x: Math.round(vp.width / 2),
      y: Math.round(vp.height * 0.6),
      yDistance: -400,
      gestureSourceType: 'touch',
      speed: 800,
    });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 200);
  });
});

// mark-only: the browser and size it ran in, for the report
test.afterEach(async ({ page }, info: TestInfo) => {
  if (info.status !== 'passed' && info.status !== 'skipped') {
    info.annotations.push({ type: 'story mode at failure', description: `${projectBrowser(info)}: ${await storyMode(page).catch(() => 'n/a')}` });
  }
});

// the still hero picks one frame per screen shape; only that one may download
test.describe('Still hero frame', () => {
  const FRAMES = [
    { width: 390, height: 844, frame: 'lake-800' },
    { width: 1024, height: 1366, frame: 'lake-1200-tall' },
    { width: 1440, height: 900, frame: 'lake-1600' },
  ];

  for (const { width, height, frame } of FRAMES) {
    test(`${width}x${height} downloads only ${frame}`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'desktop', 'sets its own sizes; once per browser');
      await presetConsent(page, 'rejected');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height });
      const seen = trackRequests(page);
      await page.goto('/');
      await page.waitForLoadState('load');
      await expect(page.locator('#story')).toHaveClass('story still');
      await expect.poll(() => seen.filter((p) => LAKE_IMAGE.test(p)).length).toBeGreaterThan(0);
      // scroll the whole page so any lazily painted background gets its chance
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(800);
      const lake = seen.filter((p) => LAKE_IMAGE.test(p));
      expect(lake, 'one lake frame').toHaveLength(1);
      expect(lake[0]).toMatch(new RegExp(`/images/${frame}\\.(avif|webp)$`));
    });
  }
});
