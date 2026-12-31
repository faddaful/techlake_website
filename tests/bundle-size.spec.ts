import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { test, expect, projectBrowser, projectSize } from './fixtures';

// Budgets from the quality bar, read from the built files in dist/, gzipped the
// way Apache serves them:
//   first-load JS on the home page under 100KB, not counting the scene
//   the scene, loaded with import() after first paint, 200KB at most

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const KB = 1024;

const gz = (s: string | Buffer): number => gzipSync(s, { level: 6 }).length;

function read(rel: string): string {
  const path = DIST + rel.replace(/^\//, '');
  try {
    return readFileSync(path, 'utf8');
  } catch {
    // Docker Desktop's file share can hold a stale entry after a rebuild on the
    // host; listing the folders refreshes it
    for (let d = path.slice(0, path.lastIndexOf('/') + 1); d.startsWith(DIST); d = d.slice(0, d.slice(0, -1).lastIndexOf('/') + 1)) {
      try {
        readdirSync(d);
      } catch {
        // keep going up
      }
    }
    readdirSync(DIST);
    return readFileSync(path, 'utf8');
  }
}

// static imports only; import('...') is what keeps the scene out of first load
function staticImports(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(?:^|[;\s}])import\s*(?:[\w*{}\s,$]+from\s*)?["']([^"']+)["']/g)) out.add(m[1]);
  for (const m of code.matchAll(/export\s*(?:\*|\{[^}]*\})\s*from\s*["']([^"']+)["']/g)) out.add(m[1]);
  return [...out];
}

function dynamicImports(code: string): string[] {
  // the minifier can emit import(`./x.js`) with backticks
  return [...code.matchAll(/import\(\s*["'`]([^"'`$]+)["'`]\s*\)/g)].map((m) => m[1]);
}

function resolve(from: string, spec: string): string {
  return new URL(spec, 'http://x' + from).pathname;
}

interface Graph {
  files: Map<string, string>;
  dynamic: Set<string>;
}

function walk(entries: string[]): Graph {
  const files = new Map<string, string>();
  const dynamic = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const path = queue.shift() as string;
    if (files.has(path)) continue;
    const code = read(path);
    files.set(path, code);
    for (const s of staticImports(code)) queue.push(resolve(path, s));
    for (const s of dynamicImports(code)) dynamic.add(resolve(path, s));
  }
  return { files, dynamic };
}

test.describe('JavaScript budgets', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => {
    test.skip(projectBrowser(info) !== 'chromium' || projectSize(info) !== 'desktop', 'reads dist/, so once is enough');
    test.skip(!existsSync(DIST + 'index.html'), 'dist/ is not built');
  });

  // eslint-disable-next-line no-empty-pattern
  test('home page first-load JS is under 100KB gzipped, scene excluded', async ({}, info) => {
    const html = read('index.html');
    const external = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"[^>]*>/g)]
      .map((m) => m[1])
      // config.php is generated per request on the server and is a few hundred bytes
      .filter((src) => src.startsWith('/') && !src.endsWith('.php'));
    const preloads = [...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    const { files, dynamic } = walk([...external, ...preloads]);

    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/(?:ld\+)?json")[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1])
      .filter((s) => s.trim());

    const ext = [...files].map(([path, code]) => ({ path, gz: gz(code) }));
    const extTotal = ext.reduce((n, f) => n + f.gz, 0);
    const inlineTotal = inline.reduce((n, s) => n + gz(s), 0);
    const total = extTotal + inlineTotal;

    // the scene must not be reachable through static imports
    for (const path of files.keys()) expect(path, 'scene is in the first-load graph').not.toMatch(/\/scene\./);

    info.annotations.push({
      type: 'first-load JS (gzip)',
      description: `${(total / KB).toFixed(1)}KB: ${ext.map((f) => `${f.path} ${(f.gz / KB).toFixed(1)}KB`).join(', ')}; ${inline.length} inline scripts ${(inlineTotal / KB).toFixed(1)}KB; dynamic: ${[...dynamic].join(', ') || 'none'}`,
    });
    console.log(`first-load JS on / : ${(total / KB).toFixed(1)}KB gzipped (${(extTotal / KB).toFixed(1)}KB files, ${(inlineTotal / KB).toFixed(1)}KB inline)`);
    expect(total).toBeLessThan(100 * KB);
  });

  // eslint-disable-next-line no-empty-pattern
  test('the scene chunk is loaded dynamically and is 200KB gzipped at most', async ({}, info) => {
    const html = read('index.html');
    const external = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"[^>]*>/g)]
      .map((m) => m[1])
      .filter((src) => src.startsWith('/') && !src.endsWith('.php'));
    const { dynamic } = walk(external);
    const scenes = [...dynamic].filter((p) => /\/scene\./.test(p));
    expect(scenes, 'one dynamic import of the scene').toHaveLength(1);

    // the scene plus anything it pulls in that first load didn't already have
    const first = walk(external).files;
    const scene = walk(scenes);
    let total = 0;
    const parts: string[] = [];
    for (const [path, code] of scene.files) {
      if (first.has(path)) continue;
      const size = gz(code);
      total += size;
      parts.push(`${path} ${(size / KB).toFixed(1)}KB`);
    }
    info.annotations.push({ type: 'scene JS (gzip)', description: `${(total / KB).toFixed(1)}KB: ${parts.join(', ')}` });
    console.log(`scene JS: ${(total / KB).toFixed(1)}KB gzipped`);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(200 * KB);
  });
});
