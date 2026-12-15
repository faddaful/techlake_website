import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect, presetConsent, projectSize, TECHLAKE_PAGES } from './fixtures';
import { KNOWN_A11Y_ISSUES, type KnownIssue, type ScanState } from './known-a11y-issues';

// The gate is WCAG 2.0, 2.1 and 2.2 at A and AA, which is the quality bar.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

// axe's best-practice rules run too. Today they only record (no <main>, so
// "region" flags almost every node, plus heading-order). Phase 5 sets this to
// true; Lighthouse's 100 needs most of them anyway.
const GATE_BEST_PRACTICE = false;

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
      await page.locator('.mobile-menu-btn').tap();
      await expect(page.locator('.nav-links')).toBeVisible();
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
