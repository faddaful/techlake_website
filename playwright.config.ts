import { defineConfig, devices } from '@playwright/test';

// @types/node isn't a dependency, and this is all the config needs from it
declare const process: { env: Record<string, string | undefined> };

// set BASE_URL to test a preview that's already running somewhere else,
// e.g. from the Linux Playwright container against the host
const EXTERNAL_URL = process.env.BASE_URL;
const BASE_URL = EXTERNAL_URL ?? 'http://localhost:8080';

const sizes = {
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true },
  tablet: { viewport: { width: 768, height: 1024 }, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 800 }, hasTouch: false },
} as const;

const browsers = {
  chromium: devices['Desktop Chrome'],
  webkit: devices['Desktop Safari'],
  firefox: devices['Desktop Firefox'],
} as const;

const projects = Object.entries(browsers).flatMap(([browser, device]) =>
  Object.entries(sizes).map(([size, opts]) => ({
    name: `${browser}-${size}`,
    use: { ...device, ...opts, deviceScaleFactor: 1 },
    metadata: { size },
  })),
);

const previewServer = {
  command: 'npm run build && npm run preview',
  url: BASE_URL,
  reuseExistingServer: !process.env.CI,
  // first run builds the docker image
  timeout: 240_000,
  stdout: 'ignore' as const,
  stderr: 'pipe' as const,
  // TERM lets the preview container stop straight away
  gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
};

export default defineConfig({
  testDir: './tests',
  // both paths are listed in .gitignore
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // the default is half the cores. Most tests barely use the CPU now that the lake
  // is clipped on software renderers (see lakeRender in tests/fixtures.ts)
  workers: process.env.CI ? '75%' : undefined,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
  },
  projects,
  webServer: EXTERNAL_URL ? undefined : previewServer,
});
