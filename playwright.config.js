// Playwright config (spec §2.2, §7.2). Uses the installed Chrome (channel 'chrome' →
// /opt/google/chrome/chrome → /usr/bin/google-chrome); no browser download is needed.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0,
  reporter: [['list']],
  webServer: {
    command: 'node scripts/serve.mjs',
    port: 5173,
    reuseExistingServer: true,
    timeout: 20_000,
  },
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    timezoneId: 'Asia/Singapore',
    locale: 'en-SG',
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
    },
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 800 } },
    },
  ],
});
