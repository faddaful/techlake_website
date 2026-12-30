import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import {
  test,
  expect,
  presetConsent,
  projectSize,
  settleStory,
  settleStoryAt,
  storyMode,
  installFrameClock,
  holdFrames,
  stepAfterPause,
  painted,
  STAGES,
  FULL_CHROMIUM,
  NO_WEBGL_REASON,
  webglAvailable,
  TECHLAKE_PAGES,
} from './fixtures';
import { KNOWN_A11Y_ISSUES, type KnownIssue, type ScanState } from './known-a11y-issues';

// the contrast tests below read pixels
test.use(FULL_CHROMIUM);

// The gate is WCAG 2.0, 2.1 and 2.2 at A and AA, which is the quality bar.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

// axe's best-practice rules (landmarks, heading order and so on) gate too, now
// that the pages have main and proper landmarks. Lighthouse's 100 needs them.
const GATE_BEST_PRACTICE = true;

interface Found {
  rule: string;
  target: string;
  impact: string;
  summary: string;
  bestPractice: boolean;
}

interface Scan {
  found: Found[];
  // contrast axe couldn't decide (gradients, overlays); worth a manual look
  contrastToReview: number;
}

async function scan(page: Page, info: TestInfo, label: string): Promise<Scan> {
  const results = await new AxeBuilder({ page }).withTags([...WCAG_TAGS, 'best-practice']).analyze();
  await info.attach(`axe-${label}.json`, {
    body: JSON.stringify({ violations: results.violations, incomplete: results.incomplete }, null, 2),
    contentType: 'application/json',
  });
  const found = results.violations.flatMap((v) => {
    const bestPractice = !v.tags.some((t) => WCAG_TAGS.includes(t));
    return v.nodes.map((n) => ({
      rule: v.id,
      target: n.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' > '),
      impact: v.impact ?? '',
      summary: (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 220),
      bestPractice,
    }));
  });
  const contrastToReview = results.incomplete.find((r) => r.id === 'color-contrast')?.nodes.length ?? 0;
  return { found, contrastToReview };
}

function applies(issue: KnownIssue, path: string, state: ScanState, size: string): boolean {
  return (
    issue.pages.includes(path) &&
    (!issue.states || issue.states.includes(state)) &&
    (!issue.sizes || issue.sizes.includes(size))
  );
}

const same = (a: { rule: string; target: string }, b: { rule: string; target: string }) =>
  a.rule === b.rule && a.target === b.target;

function check({ found, contrastToReview }: Scan, info: TestInfo, path: string, state: ScanState): void {
  const size = projectSize(info);
  const recordedOnly = GATE_BEST_PRACTICE ? [] : found.filter((f) => f.bestPractice);
  const gated = GATE_BEST_PRACTICE ? found : found.filter((f) => !f.bestPractice);

  if (recordedOnly.length) {
    const byRule = new Map<string, number>();
    for (const f of recordedOnly) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
    info.annotations.push({
      type: 'axe best-practice (not gated yet)',
      description: [...byRule].map(([r, n]) => `${r} x${n}`).join(', '),
    });
  }
  if (contrastToReview) {
    info.annotations.push({ type: 'axe contrast needs review', description: `${contrastToReview} nodes` });
  }

  const expected = KNOWN_A11Y_ISSUES.filter((k) => applies(k, path, state, size));
  const unexpected = gated.filter((f) => !expected.some((k) => same(k, f)));
  const gone = expected.filter((k) => !gated.some((f) => same(k, f)));

  // soft, so one run reports both lists
  expect.soft(
    unexpected.map((f) => `${f.rule} | ${f.target} | ${f.impact} | ${f.summary}`),
    `new axe violations on ${path} (${state}, ${size}). Fix them, don't add them to the known list`,
  ).toEqual([]);
  expect(
    gone.map((k) => `${k.rule} | ${k.target} | ${k.note}`),
    `listed issues no longer found on ${path} (${state}, ${size}). Remove them from tests/known-a11y-issues.ts`,
  ).toEqual([]);
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  await page.evaluate(() => document.fonts.ready);
  // the UI transitions are 0.3s; measure contrast on the final colours
  await page.waitForTimeout(400);
}

for (const path of TECHLAKE_PAGES) {
  test.describe(`axe on ${path}`, () => {
    test('cookie banner open', async ({ page }, info) => {
      await page.goto(path);
      await expect(page.locator('#cookieOverlay')).toHaveClass(/\bactive\b/);
      await expect(page.locator('#cookieOverlay')).toBeVisible();
      await settle(page);
      check(await scan(page, info, 'banner-open'), info, path, 'banner-open');
    });

    test('cookie banner dismissed', async ({ page }, info) => {
      await presetConsent(page, 'rejected');
      await page.goto(path);
      await expect(page.locator('#cookieOverlay')).toBeHidden();
      await settle(page);
      check(await scan(page, info, 'banner-dismissed'), info, path, 'banner-dismissed');
    });

    test('mobile menu open', async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'the menu button only shows at phone size');
      await presetConsent(page, 'rejected');
      await page.goto(path);
      await settle(page);
      await page.locator('#menu').tap();
      await expect(page.locator('#nav')).toBeVisible();
      await page.waitForTimeout(400);
      check(await scan(page, info, 'menu-open'), info, path, 'menu-open');
    });
  });
}

// out of scope for the redesign: record what axe finds, never fail
test('axe on /cribfin/ is recorded', async ({ page }, info) => {
  await presetConsent(page, 'rejected');
  await page.goto('/cribfin/');
  await settle(page);
  const { found } = await scan(page, info, 'cribfin');
  const byRule = new Map<string, number>();
  for (const f of found) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  const line = [...byRule].map(([r, n]) => `${r} x${n}`).join(', ') || 'none';
  info.annotations.push({ type: 'cribfin-axe', description: line });
  console.log(`[${info.project.name}] /cribfin/ axe: ${line}`);
});

// axe gives up on text over gradients and marks it "incomplete", which on the
// home page is most of the story, about and contact copy. This measures those
// nodes itself: hide every glyph, screenshot what's left, and take the worst
// contrast between the text colour and any background pixel behind it.
interface Sampled {
  target: string;
  ratio: number;
  needs: number;
}

interface TextBox {
  target: string;
  rgb: number[];
  needs: number;
  // one per line of text, so the empty space after a short line isn't measured
  lines: { x: number; y: number; right: number; bottom: number }[];
}

const HIDE_TEXT =
  '*{transition:none!important;color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;outline:none!important;text-decoration-color:transparent!important;box-shadow:none!important;border-color:transparent!important}';

// the stars over the lake twinkle on a 6.3s cycle. Six looks across it see
// every star at 94% of its brightest or more, on any machine.
const TWINKLE_LOOKS = 6;
const TWINKLE_STEP = 1050;

function readTextBox(page: Page, target: string): Promise<TextBox> {
  return page.locator(target).first().evaluate((e, target) => {
    const s = getComputedStyle(e);
    const size = parseFloat(s.fontSize);
    const bold = parseInt(s.fontWeight, 10) >= 700;
    const rgb = (s.color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0]).slice(0, 3);
    // the box of the element's own text, so a child like a chart bar isn't taken
    // for the background behind the glyphs
    const rects: DOMRect[] = [];
    for (const n of e.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE || !(n.textContent ?? '').trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      rects.push(...[...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0));
    }
    const all = rects.length ? rects : [e.getBoundingClientRect()];
    const x = Math.min(...all.map((r) => r.left));
    const y = Math.min(...all.map((r) => r.top));
    const width = Math.max(...all.map((r) => r.right)) - x;
    const height = Math.max(...all.map((r) => r.bottom)) - y;
    // stay clear of rounded corners, where the parent's background shows through
    const inset = width > 16 && height > 16 ? 4 : 0;
    // Firefox paints up to 1px off the layout position when the scroll offset isn't
    // a whole pixel, so the element above can cover the top row of a small text box.
    // The line box starts 3px or more above the ink, so this row never holds glyphs.
    const snap = inset ? 0 : 1;
    return {
      target,
      rgb,
      needs: size >= 24 || (bold && size >= 18.66) ? 3 : 4.5,
lines: all.map((r) => ({
        x: Math.max(r.left, x + inset),
        y: Math.max(r.top, y + inset + snap),
        right: Math.min(r.right, x + width - inset),
        bottom: Math.min(r.bottom, y + height - inset - snap),
      })),
    };
  }, target);
}

// worst contrast for each box in one screenshot of the viewport with the text hidden
async function measure(page: Page, boxes: TextBox[]): Promise<number[]> {
  const style = await page.addStyleTag({ content: HIDE_TEXT });
  // on a slow machine a screenshot can still catch the old frame, glyphs and all
  await painted(page);
  const png = await page.screenshot({ animations: 'disabled' });
  await style.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ b64, boxes }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = c.getContext('2d');
      if (!ctx) return boxes.map(() => 0);
      ctx.drawImage(bmp, 0, 0);
      const lin = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const cr = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return boxes.map(({ lines, rgb }) => {
        let min = 1, max = 0;
        for (const line of lines) {
          const x = Math.max(0, Math.floor(line.x));
          const y = Math.max(0, Math.floor(line.y));
          const w = Math.min(bmp.width, Math.ceil(line.right)) - x;
          const h = Math.min(bmp.height, Math.ceil(line.bottom)) - y;
          // nothing on screen to measure is a failure, not a pass
          if (w < 1 || h < 1) return 0;
          const px = ctx.getImageData(x, y, w, h).data;
          for (let i = 0; i < px.length; i += 4) {
            const l = lum(px[i], px[i + 1], px[i + 2]);
            if (l < min) min = l;
            if (l > max) max = l;
          }
        }
        const t = lum(rgb[0], rgb[1], rgb[2]);
        return lines.length ? Math.min(cr(t, min), cr(t, max)) : 0;
      });
    },
    { b64: png.toString('base64'), boxes },
  );
}

// the worst contrast behind each element at one point in the live story
async function sampleStage(page: Page, at: number, names: string[]): Promise<Sampled[]> {
  await settleStoryAt(page, at);
  const boxes = await Promise.all(names.map((t) => readTextBox(page, t)));
  const worst = boxes.map(() => Infinity);
  for (let i = 0; i < TWINKLE_LOOKS; i++) {
    await stepAfterPause(page, TWINKLE_STEP);
    (await measure(page, boxes)).forEach((r, j) => (worst[j] = Math.min(worst[j], r)));
  }
  return boxes.map((b, i) => ({ target: b.target, ratio: Math.round(worst[i] * 100) / 100, needs: b.needs }));
}

async function sampleIncompleteContrast(page: Page, live: boolean): Promise<Sampled[]> {
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  const targets = (results.incomplete.find((r) => r.id === 'color-contrast')?.nodes ?? []).map((n) =>
    n.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' '),
  );

  const byStage = new Map<number, string[]>();
  const elsewhere: string[] = [];
  for (const target of targets) {
    const el = page.locator(target).first();
    if (!(await el.isVisible())) continue;
    // SVG text is painted with fill, not color; axe can't place it and neither can this
    if (await el.evaluate((e) => e instanceof SVGElement)) continue;
    // in the scroll story, an element only has its final look at its own stage
    const step = await el.evaluate((e) => {
      const story = document.getElementById('story');
      if (!story || story.classList.contains('still')) return -1;
      if (e.closest('#mock')) return 3;
      const s = e.closest('#story .step');
      return s ? [...story.querySelectorAll('.step')].indexOf(s) : -1;
    });
    if (step < 0) elsewhere.push(target);
    else {
      const at = Object.values(STAGES)[step];
      byStage.set(at, [...(byStage.get(at) ?? []), target]);
    }
  }

  // axe runs at the hero, where the later steps are still faded out, so it never
  // lists their copy. It sits over the lake too, so add it here.
  if (live) {
    for (const [i, at] of Object.values(STAGES).entries()) {
      if (i === 0) continue;
      const copy = page.locator('#story .step').nth(i).locator('h2, p');
      const names: string[] = [];
      for (let j = 0; j < (await copy.count()); j++) {
        if (await copy.nth(j).isVisible()) names.push(`#story .step >> nth=${i} >> h2, p >> nth=${j}`);
      }
      expect(names.length, `copy found in step ${i}`).toBeGreaterThan(1);
      byStage.set(at, [...(byStage.get(at) ?? []), ...names]);
    }
  }

  const out: Sampled[] = [];
  const record = (boxes: TextBox[], ratios: number[]) =>
    boxes.forEach((b, i) => out.push({ target: b.target, ratio: Math.round(ratios[i] * 100) / 100, needs: b.needs }));

  for (const [at, names] of byStage) out.push(...(await sampleStage(page, at, names)));
  for (const target of elsewhere) {
    await page.locator(target).first().evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = await readTextBox(page, target);
    if (!box.lines.some((l) => l.right - l.x >= 2 && l.bottom - l.y >= 2)) continue;
    record([box], await measure(page, [box]));
  }
  // a drop to still halfway would mean the story was never really measured
  if (live) expect(await storyMode(page), 'story mode after sampling').toBe('live');
  return out;
}

for (const variant of ['story', 'still'] as const) {
  test.describe(`contrast over the lake (${variant})`, () => {
    // reads the canvas, so it has to be drawn in full
    test.use({ lakeRender: 'full' });

    test(`text axe cannot check (over gradients) still meets AA contrast (${variant})`, async ({ page }, info) => {
      // full-size software rendering and dozens of screenshots; about 20s with a free core
      test.setTimeout(180_000);
      if (variant === 'still') await page.emulateMedia({ reducedMotion: 'reduce' });
      await presetConsent(page, 'rejected');
      await installFrameClock(page);
      await page.goto('/');
      await settle(page);
      const mode = await settleStory(page);
      info.annotations.push({ type: 'story mode', description: mode });
      if (mode === 'live') await holdFrames(page);
      const sampled = await sampleIncompleteContrast(page, mode === 'live');
      info.annotations.push({
        type: 'sampled contrast',
        description: sampled.map((s) => `${s.target} ${s.ratio}`).join('; ') || 'nothing to sample',
      });
      expect(sampled.filter((s) => s.ratio < s.needs).map((s) => `${s.target}: ${s.ratio}:1, needs ${s.needs}:1`)).toEqual([]);
    });
  });
}

// On short screens the hero copy hangs low enough to cross the waterline, where
// the lit water and the points of light are.
test.describe('hero contrast over the lake on small phones', () => {
  test.use({ lakeRender: 'full' });

  for (const [width, height] of [[320, 568], [375, 667], [568, 320], [667, 375], [844, 390]]) {
    test(`the hero heading and paragraph meet AA at ${width}x${height}`, async ({ page }, info) => {
      test.skip(projectSize(info) !== 'phone', 'sets its own sizes; once per browser');
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      await presetConsent(page, 'rejected');
      await installFrameClock(page);
      await page.goto('/');
      await settle(page);
      if ((await settleStory(page)) === 'still') {
        test.skip(!(await webglAvailable(page)), NO_WEBGL_REASON);
        throw new Error('WebGL is available but the story is still');
      }
      await holdFrames(page);
      const sampled = await sampleStage(page, STAGES.hero, ['#story h1', '#story .step >> nth=0 >> p']);
      expect(await storyMode(page), 'story mode after sampling').toBe('live');
      info.annotations.push({ type: 'sampled contrast', description: sampled.map((s) => `${s.target} ${s.ratio}`).join('; ') });
      expect(sampled.filter((s) => s.ratio < s.needs).map((s) => `${s.target}: ${s.ratio}:1, needs ${s.needs}:1`)).toEqual([]);
    });
  }
});
