import { defineConfig } from '@playwright/test';

// Not the dev server's 4173, so a running `npm run dev` is never mistaken for
// the build under test.
const PORT = Number(process.env.PLAYWRIGHT_PORT || 4174);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.test.ts',
  testIgnore: '**/unit/**',
  timeout: 30_000,
  // One retry in CI, so `trace: 'on-first-retry'` records a trace for a
  // failing test; locally a failure stays a failure.
  retries: process.env.CI ? 1 : 0,
  // In CI: inline annotations on the PR, plus an HTML report for the
  // workflow's failure artifact.
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  expect: {
    timeout: 5_000,
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.001
    }
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    headless: true,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },
  webServer: {
    // Build first and never reuse a server, so the suite always runs against a
    // fresh build/dist/ and build/dist-standalone/ at the repository root.
    command: `npm run build && npm run build:standalone && npm run preview -- --port ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 60_000
  }
});
