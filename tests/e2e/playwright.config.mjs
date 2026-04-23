import { defineConfig, devices } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(configDir, '../..');
const wranglerConfigPath = path.join(repoRoot, 'config', 'wrangler.toml');

// LOCAL_DEV=1 → target wrangler dev (port 8787) instead of production
const isLocal = process.env.LOCAL_DEV === '1';
const BASE_URL = process.env.BASE_URL || (isLocal ? 'http://localhost:8787' : 'https://visibility.clodo.dev');
const STORAGE_STATE = process.env.STORAGE_STATE || path.join(configDir, 'storageState.json');
const hasStorageState = fs.existsSync(STORAGE_STATE);

export default defineConfig({
  testDir: './',
  // Validates / regenerates storageState.json before any spec runs so that
  // stale or purged production sessions do not cause 401/403 regressions.
  // See tests/e2e/global-setup.mjs for env knobs (E2E_TEST_EMAIL,
  // E2E_SKIP_SESSION_REFRESH, E2E_FORCE_SESSION_REFRESH).
  globalSetup: path.join(configDir, 'global-setup.mjs'),
  use: {
    baseURL: BASE_URL,
    headless: !process.env.HEADED,
    viewport: { width: 1280, height: 800 },
    ignoreHTTPSErrors: true,
    permissions: ['geolocation'],
    // Record trace on retry so failures are diagnosable
    trace: 'on-first-retry',
    // Capture screenshot on failure
    screenshot: 'only-on-failure',
    video: 'off',
    // Use saved session state if available
    ...(hasStorageState && { storageState: STORAGE_STATE }),
  },
  // Retry flaky tests once in CI
  retries: process.env.CI ? 1 : 0,
  // Snapshot directory for visual regression baselines
  snapshotDir: './snapshots',
  // Parallel execution
  fullyParallel: false, // cockpit tests share auth state — keep sequential
  reporter: [
    ['list'],
    ['html', { outputFolder: 'tests/e2e/playwright-report', open: 'never' }],
    ...(process.env.CI ? [['github']] : []),
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // When running locally with wrangler dev, start the server automatically
  ...(isLocal ? {
    webServer: {
      command: `npx wrangler dev --config "${wranglerConfigPath}" --port 8787`,
      url: 'http://localhost:8787',
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
  } : {}),
});
