import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect, projectBrowser, projectSize } from './fixtures';

// SaaS is one of the services again, but the old pitch, headline, sample app and UK
// legal text mustn't linger anywhere, share text included. /cribfin/ has its own copy.

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const LEGAL = ['privacy-policy.html', 'terms-and-conditions.html'];
const OLD = [
  // covers the old "SaaS product design" too
  /product[ -]design/gi,
  /saas[ -]idea/gi,
  /fieldnote/gi,
  /from robotics idea/gi,
  // the old spelling, so the case matters
  /TechLake/g,
  /UK GDPR/gi,
  /England and Wales/gi,
  /Information Commissioner/gi,
  /(?:hello|support)@techlake\.co/gi,
];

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
    // the whole source, so titles, meta tags and alt text count too
    const found = read().flatMap(({ file, html }) => {
      const text = html.replace(/&nbsp;|\s+/g, ' ');
      return OLD.flatMap((old) => [...text.matchAll(old)].map((m) => `${file}: ${text.slice(Math.max(0, m.index - 40), m.index + 60)}`));
    });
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

  // what a visitor or a search result shows, with entities decoded
  const legalText = (page: Page, file: string) =>
    page.evaluate((html) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
      doc.querySelectorAll('script, style').forEach((e) => e.remove());
      // a space between blocks, or the end of one cell runs into the next
      doc.querySelectorAll('p, li, td, th, h1, h2, h3').forEach((e) => e.append(' '));
      return [doc.title, description, doc.body.textContent ?? ''].join(' ').replace(/\s+/g, ' ');
    }, readFileSync(DIST + file, 'utf8'));

  test('the first service and the terms both offer SaaS products', async ({ page }) => {
    const [step, services] = await page.evaluate(
      ([home, terms]) => {
        const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
        const heading = [...parse(terms).querySelectorAll('.prose h2')].find((h) => h.textContent?.trim() === 'Our services');
        return [parse(home).querySelector('#services')?.textContent ?? '', heading?.nextElementSibling?.textContent ?? ''];
      },
      [readFileSync(DIST + 'index.html', 'utf8'), readFileSync(DIST + 'terms-and-conditions.html', 'utf8')],
    );
    expect(step).toContain('We design and build SaaS products');
    expect(services).toContain('We design and build SaaS products');
  });

  for (const file of LEGAL) {
    test(`${file} names the company, its number and its address, with no em dashes`, async ({ page }) => {
      const text = await legalText(page, file);
      expect(text).toContain('Techlake Ltd');
      expect(text).toContain('a company registered in Nigeria, company number 9661477');
      expect(text).toContain('1683 Empire Place, Sanusi Fafunwa Street, Victoria Island, Lagos, Nigeria');
      expect(text).toMatch(/courts of Nigeria/i);
      // spreadsheet products are sold through Lemon Squeezy, and some products use AI
      expect(text).toContain('Lemon Squeezy');
      expect(text).toContain('AI tools');
      expect(text).not.toMatch(/\u2014/);
    });

    test(`${file}: every link is well formed and internal ones lead somewhere`, async ({ page }) => {
      const parse = (name: string) =>
        page.evaluate(
          (html) => {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            return {
              links: [...doc.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href') ?? '', text: a.textContent?.replace(/\s+/g, ' ').trim() ?? '' })),
              ids: [...doc.querySelectorAll('[id]')].map((e) => e.id),
            };
          },
          readFileSync(DIST + name, 'utf8'),
        );
      const { links } = await parse(file);
      expect(links.length).toBeGreaterThan(5);
      expect(links.filter((l) => l.href.startsWith('mailto:')).length).toBeGreaterThan(0);

      const wrong: string[] = [];
      for (const { href, text } of links) {
        const bad = (why: string) => wrong.push(`"${text}" -> ${href}: ${why}`);
        if (href.startsWith('mailto:')) {
          const to = href.slice(7);
          if (!/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(to)) bad('not a plain address');
          if (text !== to) bad('text and address differ');
        } else if (href.startsWith('tel:')) {
          if (!/^tel:\+\d{8,15}$/.test(href)) bad('not an international number');
          if (text.replace(/[^+\d]/g, '') !== href.slice(4)) bad('text and number differ');
        } else if (/^https?:/.test(href)) {
          // read only, never followed
          if (!URL.canParse(href) || !href.startsWith('https://')) bad('not a valid https address');
        } else {
          const [path, hash] = href.split('#');
          if (path && !path.startsWith('/')) bad('neither absolute nor external');
          else {
            const target = !path ? file : path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1);
            if (!existsSync(DIST + target)) bad(`${target} was not built`);
            // the skip link and section links have to land on something
            else if (hash !== undefined && !(await parse(target)).ids.includes(hash)) bad(`no #${hash} in ${target}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  test('the privacy policy names the Nigerian law, the regulator and both optional services', async ({ page }) => {
    const text = await legalText(page, 'privacy-policy.html');
    for (const name of ['Nigeria Data Protection Act 2023', 'Nigeria Data Protection Commission', 'Google Ads', 'Tawk.to']) {
      expect(text).toContain(name);
    }
  });

  test('the privacy policy lists exactly the storage keys our own code writes', async ({ page }) => {
    const code = [SRC, PUBLIC].flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((f) => /\.(astro|ts|js|html|php)$/.test(f))
        .map((f) => ({ f, text: readFileSync(dir + f, 'utf8') })),
    );
    const written = new Set<string>();
    for (const { f, text } of code) {
      for (const [, arg] of text.matchAll(/(?:local|session)Storage\.setItem\(\s*([^,]+?)\s*,/g)) {
        // a quoted key, or a constant from the same file
        const key = /^['"](.+)['"]$/.exec(arg)?.[1] ?? new RegExp(`const ${arg} = ['"]([^'"]+)['"]`).exec(text)?.[1];
        expect(key, `key for setItem(${arg}) in ${f}`).toBeTruthy();
        written.add(key as string);
      }
    }
    expect([...written].sort()).toEqual(['cookie_consent', 'tl-still']);

    const listed = await page.evaluate((html) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return [...doc.querySelectorAll('td[data-label="Set by"]')]
        .filter((td) => td.textContent?.trim() === 'Techlake')
        .map((td) => td.closest('tr')?.querySelector('td')?.textContent?.trim());
    }, readFileSync(DIST + 'privacy-policy.html', 'utf8'));
    expect(listed.sort()).toEqual([...written].sort());
  });
});
