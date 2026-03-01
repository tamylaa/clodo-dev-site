#!/usr/bin/env node
/**
 * run-e2e.mjs
 *
 * Creates a test session (if needed) and runs Playwright chart structure tests.
 *
 * This app uses Google OAuth — there's no login page to automate.
 * Instead, inject-test-user.mjs writes a session directly to production KV,
 * and we pass the __session cookie to Playwright via storageState.json.
 *
 * Usage:
 *   EMAIL=clodoprod@gmail.com node scripts/playwright/run-e2e.mjs
 *   npm run e2e:chart:ci   (reads EMAIL from env)
 */

import { spawnSync, execSync } from 'child_process';
import fs from 'fs';

const STORAGE = process.env.STORAGE || 'tests/e2e/storageState.json';
const EMAIL = process.env.EMAIL || process.env.TEST_USER;

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: true, ...opts });
  return r.status;
}

// Ensure playwright is installed
if (!fs.existsSync('node_modules/@playwright/test')) {
  console.error('Playwright not installed. Run `npm ci` or `npm install`');
  process.exit(2);
}

// If no storageState exists, create one via inject-test-user
if (!fs.existsSync(STORAGE)) {
  if (!EMAIL) {
    console.error('No storage state and no EMAIL provided.');
    console.error('Usage: EMAIL=you@example.com npm run e2e:chart:ci');
    process.exit(2);
  }
  console.log('Creating test session via save-storage.mjs...');
  const status = run('node', ['scripts/playwright/save-storage.mjs', EMAIL]);
  if (status !== 0) {
    console.error('Failed to create test session');
    process.exit(status || 1);
  }
}

if (!fs.existsSync(STORAGE)) {
  console.error('Storage state file still missing after creation attempt');
  process.exit(3);
}

console.log('Running chart structure E2E tests...');
process.exit(run('npx', ['playwright', 'test', '--config', 'tests/e2e/playwright.config.mjs', 'tests/e2e/chart-structure.spec.mjs']));

