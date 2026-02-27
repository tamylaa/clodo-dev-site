#!/usr/bin/env node
/**
 * run-e2e.mjs
 *
 * Ensures a Playwright storage state file exists (captures it using
 * `save-storage.mjs` when credentials are provided via env vars), then runs
 * the Playwright tests targeting chart-structure. This is intended for CI:
 * - Provide TEST_USER and TEST_PASSWORD as secrets
 * - The script will run headless and exit with the Playwright exit code
 */

import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const STORAGE = process.env.STORAGE || 'tests/e2e/storageState.json';
const TEST_USER = process.env.TEST_USER;
const TEST_PASSWORD = process.env.TEST_PASSWORD;

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: true, ...opts });
  return r.status;
}

// Ensure playwright is installed
if (!fs.existsSync('node_modules/@playwright/test')) {
  console.error('Playwright not installed. Run `npm ci` or `npm install`');
  process.exit(2);
}

// If storage exists, run tests
if (fs.existsSync(STORAGE)) {
  console.log('Using existing storage state:', STORAGE);
  process.exit(run('npx', ['playwright', 'test', '--config', 'tests/e2e/playwright.config.mjs', 'tests/e2e/chart-structure.spec.mjs']));
}

// Otherwise, try to create it from provided credentials
if (!TEST_USER || !TEST_PASSWORD) {
  console.error('No storage state and no credentials found. Set TEST_USER and TEST_PASSWORD.');
  process.exit(2);
}

console.log('Storage state not found — creating via save-storage.mjs');
const saveStatus = run('node', ['scripts/playwright/save-storage.mjs'], { env: { ...process.env, TEST_USER, TEST_PASSWORD } });
if (saveStatus !== 0) {
  console.error('Failed to create storage state');
  process.exit(saveStatus || 1);
}

if (!fs.existsSync(STORAGE)) {
  console.error('Storage file still missing after save-storage');
  process.exit(3);
}

console.log('Running Playwright tests with generated storage state');
process.exit(run('npx', ['playwright', 'test', '--config', 'tests/e2e/playwright.config.mjs', 'tests/e2e/chart-structure.spec.mjs', '--storage-state=' + STORAGE]));
