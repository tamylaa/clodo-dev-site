#!/usr/bin/env node
/**
 * run-e2e.mjs
 *
 * Runs Playwright chart structure tests. No credentials needed — uses public /cockpit.
 */

import { spawnSync } from 'child_process';
import fs from 'fs';

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: true, ...opts });
  return r.status;
}

// Ensure playwright is installed
if (!fs.existsSync('node_modules/@playwright/test')) {
  console.error('Playwright not installed. Run `npm ci` or `npm install`');
  process.exit(2);
}

console.log('Running chart structure E2E tests (no auth needed)...');
process.exit(run('npx', ['playwright', 'test', '--config', 'tests/e2e/playwright.config.mjs', 'tests/e2e/chart-structure.spec.mjs']));

