/* global module, process */
// Lighthouse CI against a PHP preview that's already running on :8080.
// There's no startServerCommand on purpose. In CI, Playwright's webServer starts
// and stops its own preview; after that the job builds, starts `npm run preview`
// in the background, waits for :8080, runs this, then `npm run preview:stop`.
// Locally, start the preview yourself first.
//
// Budgets come from the quality bar. Every assertion is 'warn' for now because the
// pre-redesign site misses some of them. Phase 5 switches them all to 'error'.
// Never lower a threshold to make a run pass.

const BASE = process.env.LHCI_BASE_URL || 'http://localhost:8080';

const PAGES = ['/', '/privacy-policy.html', '/terms-and-conditions.html', '/thank-you.html'];

// stops real hits on Google (ads and fonts), Tawk, Web3Forms and Turnstile, and
// keeps their weight out of the scores. Lighthouse matches these as wildcards.
// Blocking Google Fonts flatters today's numbers a little; the redesign
// self-hosts fonts, so that gap closes in phase 3.
const BLOCKED = [
  '*googletagmanager.com*',
  '*google-analytics.com*',
  '*googleadservices.com*',
  '*doubleclick.net*',
  '*.google.com*',
  '*fonts.googleapis.com*',
  '*fonts.gstatic.com*',
  '*tawk.to*',
  '*api.web3forms.com*',
  '*challenges.cloudflare.com*',
];

const LEVEL = 'warn'; // phase 5: 'error'

const median = { aggregationMethod: 'median-run' };

const BUDGETS = {
  'categories:performance': [LEVEL, { minScore: 0.9, ...median }],
  'categories:accessibility': [LEVEL, { minScore: 1, ...median }],
  'largest-contentful-paint': [LEVEL, { maxNumericValue: 2500, ...median }],
  'cumulative-layout-shift': [LEVEL, { maxNumericValue: 0.1, ...median }],
  // transfer size, so gzipped as served. Counts external first-party script
  // only: third parties are blocked above and inline scripts aren't counted.
  // Once the lake scene lands it must load after first paint or it'll be counted
  // here too; if it can't be kept out of the trace, budget its chunk separately.
  'resource-summary:script:size': [LEVEL, { maxNumericValue: 100 * 1024, ...median }],
};

const SEO_EXCEPT_CRAWLABLE = Object.fromEntries(
  ['document-title', 'meta-description', 'http-status-code', 'link-text', 'crawlable-anchors', 'hreflang', 'canonical'].map(
    (id) => [id, [LEVEL, { minScore: 1, ...median }]],
  ),
);

module.exports = {
  ci: {
    collect: {
      url: PAGES.map((p) => BASE + p),
      numberOfRuns: 3,
      settings: {
        // default Lighthouse form factor is mobile (Moto G Power, slow 4G, 4x CPU)
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
        throttlingMethod: 'simulate',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        blockedUrlPatterns: BLOCKED,
        // --no-sandbox is needed as root inside CI containers
        chromeFlags: '--headless=new --no-sandbox --disable-dev-shm-usage',
      },
    },
    assert: {
      assertMatrix: [
        {
          matchingUrlPattern: '^(?!.*/thank-you\\.html$).*$',
          assertions: { ...BUDGETS, 'categories:seo': [LEVEL, { minScore: 0.95, aggregationMethod: 'median-run' }] },
        },
        {
          // thank-you is noindex on purpose, which costs it the is-crawlable
          // audit and caps the SEO category around 0.6. Every other SEO audit
          // still has to pass.
          matchingUrlPattern: '/thank-you\\.html$',
          assertions: { ...BUDGETS, ...SEO_EXCEPT_CRAWLABLE },
        },
      ],
    },
    upload: {
      // local files only, nothing goes to a public LHCI server
      target: 'filesystem',
      outputDir: '.lighthouseci',
      reportFilenamePattern: '%%HOSTNAME%%_%%PATHNAME%%-%%DATETIME%%-report.%%EXTENSION%%',
    },
  },
};
