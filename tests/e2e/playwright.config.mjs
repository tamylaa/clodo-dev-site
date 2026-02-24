import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './',
  use: {
    baseURL: process.env.BASE_URL || 'https://visibility.clodo.dev',
    headless: true,
    viewport: { width: 1280, height: 800 },
    ignoreHTTPSErrors: true,
    permissions: ['geolocation']
  },
  reporter: [['list'], ['html', { outputFolder: 'tests/e2e/playwright-report' }]]
});
