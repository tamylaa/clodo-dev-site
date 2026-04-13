#!/usr/bin/env node
/**
 * Runs `playwright test` with TEST_BRAND_HEADER pre-populated from the
 * test-tenant-brand fixture.
 *
 * Cross-platform: works on Windows (where $() syntax in npm scripts fails),
 * macOS, and Linux.
 *
 * Usage (via package.json):
 *   node scripts/run-visual-tests.mjs
 *   node scripts/run-visual-tests.mjs --update-snapshots
 *
 * Equivalent shell command (POSIX/CI):
 *   TEST_BRAND_HEADER=$(node -e "import('./tests/visual/fixtures/test-tenant-brand.mjs').then(m=>process.stdout.write(m.TEST_BRAND_HEADER))") npx playwright test --config playwright.config.mjs
 */

import { spawn } from 'child_process';
import { TEST_BRAND_HEADER } from '../tests/visual/fixtures/test-tenant-brand.mjs';

const extraArgs = process.argv.slice(2);

const child = spawn(
  'npx',
  ['playwright', 'test', '--config', 'playwright.config.mjs', ...extraArgs],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      TEST_BRAND_HEADER,
    },
    shell: process.platform === 'win32',
  }
);

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
