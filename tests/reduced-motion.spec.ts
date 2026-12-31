import type { Page } from '@playwright/test';
import { test, expect, layoutReport, presetConsent, projectSize, TECHLAKE_PAGES } from './fixtures';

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
  '/': '#story .step',
  '/privacy-policy.html': 'main#main.doc .doc-head',
  '/terms-and-conditions.html': 'main#main.doc .doc-head',
  '/thank-you.html': 'main#main.doc .doc-head',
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
        await expect(page.locator('h1')).toHaveText('The Future of Robotics is Here');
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

// These pass on the still page today and are the guard for phase 4: once the
// lake scene and scroll sequence land, reduced motion must still get all of this.
test.describe('Reduced motion, still hero', () => {
  test.beforeEach(async ({ page }) => {
    await presetConsent(page, 'rejected');
  });

  // the circuit is part of the background image, so its distance from the copy
  // can only be judged from a screenshot
  for (const [width, height] of [[480, 320], [568, 320], [599, 400]]) {
    test(`at ${width}x${height} the whole hero fits on the first screen`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('#story')).toHaveClass(/\bstill\b/);

      const hero = page.locator('#story .step').first();
      const button = hero.locator('.btn:visible');
      await expect(button).toHaveCount(1);
      await expect(button).toHaveText('Book a discovery call');
      expect(await page.evaluate(() => scrollY)).toBe(0);
      const parts = [hero.locator('h1'), hero.locator('p'), button];
      for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 });

      const problems = await hero.evaluate((hero) => {
        const out: string[] = [];
        // each part starts below the one before, and the first below the header
        let above = (document.getElementById('top') as HTMLElement).getBoundingClientRect().bottom;
        for (const el of [hero.querySelector('h1'), hero.querySelector('p'), hero.querySelector('.btn')] as HTMLElement[]) {
          const r = el.getBoundingClientRect();
          const name = el.textContent?.trim().slice(0, 30);
          if (r.top < above - 0.5) out.push(`${name} starts at ${r.top}, under what ends at ${above}`);
          if (el.scrollWidth > el.clientWidth + 1) out.push(`${name} spills by ${el.scrollWidth - el.clientWidth}`);
          above = r.bottom;
        }
        return out;
      });
      expect(problems).toEqual([]);
      const report = await layoutReport(page);
      expect(report.scrollWidthOver, 'document wider than the viewport').toBeLessThanOrEqual(0);
      expect(report.scrolledX, 'page scrolls sideways').toBe(0);
      expect(report.cutOff).toEqual([]);
    });
  }

  test('story stays in its still form and the canvas is hidden from screen readers', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);
    await expect(page.locator('#story')).toHaveClass(/\bstill\b/);
    await expect(page.locator('#story')).not.toHaveClass(/\blive\b/);
    await expect(page.locator('canvas#gl')).toHaveAttribute('aria-hidden', 'true');
  });

  test('first screen is still: two captures a second apart match', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('load');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const a = await page.screenshot({ animations: 'allow' });
    await page.waitForTimeout(1000);
    const b = await page.screenshot({ animations: 'allow' });
    expect(a.equals(b)).toBe(true);
  });

  test('no scroll-driven movement: transforms, opacity and clipping stay put while scrolling', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('load');

    // the header's bar colour may change with scroll position; that isn't movement
    const snapshot = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('main *')].map((el) => {
          const s = getComputedStyle(el);
          return `${s.transform}|${s.opacity}|${s.clipPath}|${s.translate}|${s.scale}|${s.rotate}`;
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

  test('nothing runs a frame loop', async ({ page }) => {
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
