import type { Page } from '@playwright/test';
import { test, expect, presetConsent, TECHLAKE_PAGES } from './fixtures';

// What holds today and has to keep holding through the redesign: with reduced
// motion on, every page renders its content, and nothing animates forever or
// moves with the scroll position. Finite hover/focus transitions are fine.

test.use({ reducedMotion: 'reduce' });

interface AnimInfo {
  kind: string;
  name: string;
  target: string;
  infinite: boolean;
  scrollLinked: boolean;
}

// running or paused-but-pending animations that break the reduced-motion promise
async function offendingAnimations(page: Page): Promise<AnimInfo[]> {
  return page.evaluate(() => {
    const describe = (el: Element | null | undefined): string => {
      if (!el) return '(none)';
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
      return `${el.tagName.toLowerCase()}${id}${cls}`;
    };
    return document
      .getAnimations()
      .filter((a) => a.playState === 'running' || a.playState === 'paused')
      .map((a) => {
        const effect = a.effect as KeyframeEffect | null;
        const timing = effect?.getComputedTiming();
        // anything not on the document timeline is a ScrollTimeline or ViewTimeline
        const scrollLinked = !!a.timeline && a.timeline !== document.timeline;
        const named = a as Animation & { animationName?: string; transitionProperty?: string };
        return {
          kind: a.constructor.name,
          name: named.animationName ?? named.transitionProperty ?? a.id ?? '',
          target: describe(effect?.target as Element | null),
          infinite: timing?.iterations === Infinity || timing?.endTime === Infinity,
          scrollLinked,
        };
      })
      .filter((a) => a.infinite || a.scrollLinked);
  });
}

// the top block of each page; update these when the redesign renames them
const HERO: Record<string, string> = {
  '/': 'header.hero',
  '/privacy-policy.html': 'section.legal-page',
  '/terms-and-conditions.html': 'section.legal-page',
  '/thank-you.html': 'section.thankyou-section',
};

function heroFor(path: string): string {
  return HERO[path] ?? 'body';
}

for (const path of TECHLAKE_PAGES) {
  test.describe(`Reduced motion on ${path}`, () => {
    test.beforeEach(async ({ page }) => {
      await presetConsent(page, 'rejected');
    });

    test('content and hero are visible', async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await page.waitForLoadState('load');

      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);

      const hero = page.locator(heroFor(path)).first();
      await expect(hero).toBeVisible();
      await expect(page.locator('h1').first()).toBeVisible();
      await expect(page.locator('h1').first()).not.toHaveText('');
      if (path === '/') {
        await expect(page.locator('h1')).toHaveText('From SaaS idea to designed, buildable product.');
        await expect(page.getByRole('link', { name: 'Book a discovery call' }).first()).toBeVisible();
      }

      // nothing parked invisible waiting for a reveal animation that never runs
      const hidden = await page.evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root) return ['(hero missing)'];
        return [...root.querySelectorAll('h1, h2, p, a')]
          .filter((el) => {
            const s = getComputedStyle(el);
            return s.visibility === 'hidden' || Number(s.opacity) < 0.5;
          })
          .map((el) => el.tagName.toLowerCase() + ': ' + (el.textContent ?? '').trim().slice(0, 40));
      }, heroFor(path));
      expect(hidden).toEqual([]);
    });

    test('no infinite or scroll-linked animations after load or after scrolling', async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('load');
      await page.waitForTimeout(500);
      expect(await offendingAnimations(page)).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
      await page.waitForTimeout(300);
      expect(await offendingAnimations(page)).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(300);
      expect(await offendingAnimations(page)).toEqual([]);
    });
  });
}

// Phase 4 checks. They need the lake hero and GSAP choreography to exist, so
// they're fixme until then. Turn them on when the scene lands.
test.describe('Reduced motion, phase 4', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  test('hero is a still image: two captures a second apart match', async ({ page }) => {
    test.fixme(true, 'Phase 4: the lake scene must render a still frame (or the static hero) under reduced motion.');
    await page.goto('/');
    await page.waitForLoadState('load');
    const hero = page.locator('header.hero, .hero').first();
    const a = await hero.screenshot({ animations: 'allow' });
    await page.waitForTimeout(1000);
    const b = await hero.screenshot({ animations: 'allow' });
    expect(a.equals(b)).toBe(true);
  });

  test('no scroll-driven movement: transforms and opacity stay put while scrolling', async ({ page }) => {
    test.fixme(true, 'Phase 4: GSAP ScrollTrigger must not move, scale or fade anything under reduced motion.');
    await page.goto('/');
    await page.waitForLoadState('load');

    const snapshot = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('body *')].map((el) => {
          const s = getComputedStyle(el);
          return `${s.transform}|${s.opacity}|${s.clipPath}`;
        }),
      );

    const before = await snapshot();
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      await page.evaluate((f) => window.scrollTo(0, document.documentElement.scrollHeight * f), frac);
      await page.waitForTimeout(250);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    expect(await snapshot()).toEqual(before);
  });

  test('scene canvas is not rendering frames', async ({ page }) => {
    test.fixme(true, 'Phase 4: no requestAnimationFrame loop for the scene under reduced motion.');
    await page.addInitScript(() => {
      const w = window as unknown as { __raf: number };
      w.__raf = 0;
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        w.__raf += 1;
        return orig(cb);
      };
    });
    await page.goto('/');
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);
    const start = await page.evaluate(() => (window as unknown as { __raf: number }).__raf);
    await page.waitForTimeout(1000);
    const end = await page.evaluate(() => (window as unknown as { __raf: number }).__raf);
    // a 60fps loop would add ~60 here
    expect(end - start).toBeLessThan(5);
  });
});
