import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect, presetConsent, projectSize, scrollStoryTo, settleStory, TECHLAKE_PAGES } from './fixtures';
import { KNOWN_A11Y_ISSUES, type KnownIssue, type ScanState } from './known-a11y-issues';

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
// nodes itself: hide every glyph, screenshot the element's box, and take the
// worst contrast between the text colour and any background pixel behind it.
interface Sampled {
  target: string;
  ratio: number;
  needs: number;
}

async function sampleIncompleteContrast(page: Page): Promise<Sampled[]> {
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  const targets = (results.incomplete.find((r) => r.id === 'color-contrast')?.nodes ?? []).map((n) =>
    n.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' '),
  );
  const out: Sampled[] = [];
  for (const target of targets) {
    const el = page.locator(target).first();
    if (!(await el.isVisible())) continue;
    // SVG text is painted with fill, not color; axe can't place it and neither can this
    if (await el.evaluate((e) => e instanceof SVGElement)) continue;
    // in the scroll story, an element only has its final look at its own stage
    const at = await el.evaluate((e) => {
      const story = document.getElementById('story');
      if (!story || story.classList.contains('still')) return null;
      if (e.closest('#mock')) return 0.65;
      const step = e.closest('#story .step');
      if (!step) return null;
      return [0, 0.25, 0.46, 0.65, 0.92][[...story.querySelectorAll('.step')].indexOf(step)] ?? null;
    });
    if (at === null) await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    else {
      await scrollStoryTo(page, at);
      // the story eases towards the scroll position
      await page.waitForTimeout(1200);
    }
    const info = await el.evaluate((e) => {
      const s = getComputedStyle(e);
      const size = parseFloat(s.fontSize);
      const bold = parseInt(s.fontWeight, 10) >= 700;
      const m = s.color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
      return { rgb: m.slice(0, 3), large: size >= 24 || (bold && size >= 18.66) };
    });
    await page.addStyleTag({
      content:
        '*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;outline:none!important;text-decoration-color:transparent!important;box-shadow:none!important;border-color:transparent!important}',
    });
    // the box of the element's own text, so a child like a chart bar isn't taken
    // for the background behind the glyphs
    const box = await el.evaluate((e) => {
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
      return { x, y, width: Math.max(...all.map((r) => r.right)) - x, height: Math.max(...all.map((r) => r.bottom)) - y };
    });
    if (!box || box.width < 2 || box.height < 2) continue;
    // stay clear of rounded corners, where the parent's background shows through
    const inset = box.width > 16 && box.height > 16 ? 4 : 0;
    const clip = { x: box.x + inset, y: box.y + inset, width: box.width - 2 * inset, height: box.height - 2 * inset };
    const png = await page.screenshot({ clip, animations: 'disabled' });
    await page.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent?.startsWith('*{color:transparent') && s.remove()));
    const ratio = await page.evaluate(
      async ({ b64, rgb }) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = c.getContext('2d');
        if (!ctx) return 0;
        ctx.drawImage(bmp, 0, 0);
        const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
        const lin = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        let min = 1, max = 0;
        for (let i = 0; i < px.length; i += 4) {
          const l = lum(px[i], px[i + 1], px[i + 2]);
          if (l < min) min = l;
          if (l > max) max = l;
        }
        const t = lum(rgb[0], rgb[1], rgb[2]);
        const cr = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        return Math.min(cr(t, min), cr(t, max));
      },
      { b64: png.toString('base64'), rgb: info.rgb },
    );
    out.push({ target, ratio: Math.round(ratio * 100) / 100, needs: info.large ? 3 : 4.5 });
  }
  return out;
}

for (const variant of ['story', 'still'] as const) {
  test(`text axe cannot check (over gradients) still meets AA contrast (${variant})`, async ({ page }, info) => {
    if (variant === 'still') await page.emulateMedia({ reducedMotion: 'reduce' });
    await presetConsent(page, 'rejected');
    await page.goto('/');
    await settle(page);
    info.annotations.push({ type: 'story mode', description: await settleStory(page) });
    const sampled = await sampleIncompleteContrast(page);
    info.annotations.push({
      type: 'sampled contrast',
      description: sampled.map((s) => `${s.target} ${s.ratio}`).join('; ') || 'nothing to sample',
    });
    expect(sampled.filter((s) => s.ratio < s.needs).map((s) => `${s.target}: ${s.ratio}:1, needs ${s.needs}:1`)).toEqual([]);
  });
}
