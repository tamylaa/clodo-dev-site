#!/usr/bin/env node
/*
 Interactive helper to open a visible Playwright browser so you can sign in
 to Google and save `tests/e2e/storageState.json` for CI use.

 Usage:
   node scripts/capture-storage-state.mjs

 It will launch a non-headless Chromium, navigate to /my, and wait for you to
 complete login & consent. Press ENTER in this terminal when done and it will
 save the storage state to `tests/e2e/storageState.json`.
*/

import { spawnSync } from 'child_process';

(async function main(){
  try {
    // Try to require playwright programmatically
    let playwright;
    try {
      playwright = await import('playwright');
    } catch (e) {
      console.error('`playwright` package not found. Run: npm install --no-save @playwright/test');
      process.exit(1);
    }

    const { chromium } = playwright;
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();

    const base = process.env.BASE_URL || 'https://visibility.clodo.dev';
    console.log('Opening browser to', base + '/my');
    await page.goto(base + '/my');

    console.log('Please sign in and complete the OAuth consent in the browser window.');
    console.log('When finished, press ENTER in this terminal to save storage state.');

    process.stdin.setRawMode(false);
    process.stdin.resume();
    process.stdin.once('data', async () => {
      const outPath = 'tests/e2e/storageState.json';
      await context.storageState({ path: outPath });
      console.log('Saved storageState.json to', outPath);
      await browser.close();
      process.exit(0);
    });
  } catch (err) {
    console.error('Error capturing storage state:', err);
    process.exit(1);
  }
})();
