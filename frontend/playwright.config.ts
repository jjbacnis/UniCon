/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs real Chromium coordination against a loopback synthetic server without backend access.
 */
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './test/browser',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 20000,
  expect: { timeout: 5000 },
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4176',
    browserName: 'chromium',
    channel: 'chromium',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    serviceWorkers: 'block',
    launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
  },
  webServer: {
    command: 'node test/browser/server.js',
    url: 'http://localhost:4176/test/browser/harness.html',
    reuseExistingServer: false,
    timeout: 15000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 },
  },
});
