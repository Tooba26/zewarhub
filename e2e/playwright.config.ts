import { defineConfig, devices } from '@playwright/test';

/** Runs against the full Compose stack, which must already be up. */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  // Each worker runs a whole browser, and axe is heavy. More than this overloads an 8 GB machine.
  workers: 2,
  timeout: 60_000,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
