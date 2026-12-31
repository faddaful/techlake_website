// @ts-check
import { defineConfig } from 'astro/config';
import browserslist from 'browserslist';

// esbuild wants targets like "safari27.1"; take the oldest supported version of each
// browser from the browserslist query in package.json
const esbuildNames = /** @type {Record<string, string>} */ ({
  chrome: 'chrome',
  firefox: 'firefox',
  safari: 'safari',
  ios_saf: 'ios',
});
/** @type {Record<string, number>} */
const oldest = {};
for (const entry of browserslist()) {
  const [name, version] = entry.split(' ');
  const target = esbuildNames[name];
  const num = parseFloat(version.split('-')[0]);
  if (target && !(oldest[target] <= num)) oldest[target] = num;
}
const cssTarget = Object.entries(oldest).map(([name, v]) => `${name}${v}`);

export default defineConfig({
  site: 'https://techlake.co',
  output: 'static',
  // keeps /privacy-policy.html etc. as real .html files so existing links and ads don't 404
  build: {
    format: 'preserve',
  },
  vite: {
    build: {
      // Lightning CSS (Vite's default minifier) folds `backdrop-filter` followed by
      // `-webkit-backdrop-filter` into the prefixed one only, whatever the targets,
      // which kills the blur in Chromium and Firefox. esbuild keeps both.
      cssMinify: 'esbuild',
      // Astro sets build.target to esnext, which tells the CSS minifier nothing
      cssTarget,
    },
  },
});
