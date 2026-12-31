import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, projectBrowser, projectSize } from './fixtures';

// The site sells systems engineering and robotics now, so the old pitch, headline
// and sample app mustn't linger anywhere, share text included. /cribfin/ has its
// own copy.

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const OLD = ['SaaS', 'product[ -]design', 'Fieldnote', 'From robotics idea'];

test.describe('Copy in the built pages', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => {
    test.skip(projectBrowser(info) !== 'chromium' || projectSize(info) !== 'desktop', 'reads dist/, so once is enough');
  });

  const read = () => {
    const files = readdirSync(DIST, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html') && !f.startsWith('cribfin/'));
    expect(files).toEqual(expect.arrayContaining(['index.html', 'privacy-policy.html', 'terms-and-conditions.html', 'thank-you.html']));
    return files.map((file) => ({ file, html: readFileSync(DIST + file, 'utf8') }));
  };

  test('no page outside /cribfin/ still has the old wording', () => {
    const old = new RegExp(`.{0,40}(?:${OLD.join('|')}).{0,40}`, 'gi');
    // the whole source, so titles, meta tags and alt text count too
    const found = read().flatMap(({ file, html }) => [...html.replace(/&nbsp;|\s+/g, ' ').matchAll(old)].map((m) => `${file}: ${m[0]}`));
    expect(found).toEqual([]);
  });

  test('share titles and descriptions match the page title and description', async ({ page }) => {
    for (const { file, html } of read()) {
      const meta = await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const all = (sel: string) => [...doc.querySelectorAll(sel)].map((m) => m.getAttribute('content'));
        return {
          title: doc.title,
          description: all('meta[name="description"]'),
          titles: [...all('meta[property="og:title"]'), ...all('meta[name="twitter:title"]')],
          descriptions: [...all('meta[property="og:description"]'), ...all('meta[name="twitter:description"]')],
        };
      }, html);
      expect(meta.title, `${file} title`).not.toBe('');
      expect(meta.description, `${file} has one description`).toHaveLength(1);
      // only the home page has to have share tags for now
      if (file === 'index.html') {
        expect(meta.titles, 'og:title and twitter:title').toHaveLength(2);
        expect(meta.descriptions, 'og:description and twitter:description').toHaveLength(2);
      }
      for (const t of meta.titles) expect(t, `${file} share title`).toBe(meta.title);
      for (const d of meta.descriptions) expect(d, `${file} share description`).toBe(meta.description[0]);
    }
  });
});
