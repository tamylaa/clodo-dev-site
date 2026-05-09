#!/usr/bin/env node
/**
 * save-storage.mjs
 *
 * Creates a test session via inject-test-user.mjs (writes directly to
 * production KV) and saves a Playwright-compatible storageState.json
 * with the __session cookie.
 *
 * This app uses Google OAuth — there is no email/password login page.
 * So we inject a test session into KV instead of driving a login form.
 *
 * Usage:
 *   $env:EMAIL = "clodoprod@gmail.com"
 *   node scripts/playwright/save-storage.mjs
 *
 * Or pass email as argument:
 *   node scripts/playwright/save-storage.mjs clodoprod@gmail.com
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

function getCliFlagValue(flagName) {
  const args = process.argv.slice(2);
  const exact = `--${flagName}`;
  const withEqualsPrefix = `--${flagName}=`;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === exact) {
      return args[i + 1];
    }
    if (arg.startsWith(withEqualsPrefix)) {
      return arg.slice(withEqualsPrefix.length);
    }
  }
  return undefined;
}

const EMAIL = process.env.EMAIL || getCliFlagValue('email') || process.argv[2];
const STORAGE = process.env.STORAGE || 'tests/e2e/storageState.json';
const BASE_URL = process.env.BASE_URL || 'https://visibility.clodo.dev';
const AUTH_VALIDATE_PATH = process.env.AUTH_VALIDATE_PATH || '/my/settings';
const VALIDATE_AUTH = process.env.VALIDATE_AUTH !== '0';

if (!EMAIL) {
  console.error('Usage: EMAIL=you@example.com node scripts/playwright/save-storage.mjs');
  console.error('  or:  node scripts/playwright/save-storage.mjs you@example.com');
  console.error('  or:  node scripts/playwright/save-storage.mjs --email you@example.com');
  process.exit(2);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(EMAIL)) {
  console.error(`Invalid email: "${EMAIL}"`);
  process.exit(2);
}

async function validateAuthenticatedSession(baseUrl, sessionId) {
  const url = `${baseUrl.replace(/\/$/, '')}${AUTH_VALIDATE_PATH}?auth_check=${Date.now()}`;
  const response = await fetch(url, {
    headers: { Cookie: `__session=${sessionId}` },
  });
  const html = await response.text();

  const hasSettingsTitle = /<title>\s*Settings\b/i.test(html);
  const hasSettingsSurface =
    html.includes('id="outbound-card"') ||
    html.includes('/my/outbound/summary') ||
    html.includes('tenantSiteId');

  if (!response.ok) {
    throw new Error(`Auth validation failed: GET ${AUTH_VALIDATE_PATH} returned ${response.status}`);
  }
  if (!hasSettingsTitle && !hasSettingsSurface) {
    throw new Error(
      `Auth validation failed: authenticated settings markers missing ` +
      `(title=${hasSettingsTitle}, surface=${hasSettingsSurface}, path=${AUTH_VALIDATE_PATH})`
    );
  }
}

try {
  // Run inject-test-user.mjs to create session in KV
  console.log(`Creating test session for ${EMAIL}...`);
  const output = execSync(
    `node scripts/inject-test-user.mjs "${EMAIL}"`,
    { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] }
  );
  console.log(output);

  // Extract __session=<uuid> from output
  const match = output.match(/__session=([0-9a-f-]{36})/);
  if (!match) {
    console.error('Could not extract session ID from inject-test-user output');
    process.exit(1);
  }
  const sessionId = match[1];
  console.log('Session ID:', sessionId);

  // Build Playwright-compatible storageState.json
  const domain = new URL(BASE_URL).hostname;
  const storageState = {
    cookies: [
      {
        name: '__session',
        value: sessionId,
        domain: domain,
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        expires: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
      },
    ],
    origins: [],
  };

  const outDir = path.dirname(STORAGE);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(STORAGE, JSON.stringify(storageState, null, 2));
  console.log('Wrote storage state to', STORAGE);

  if (VALIDATE_AUTH) {
    console.log(`Validating authenticated ${AUTH_VALIDATE_PATH} rendering...`);
    await validateAuthenticatedSession(BASE_URL, sessionId);
    console.log(`✓ Auth validation passed (${AUTH_VALIDATE_PATH} rendered authenticated settings)`);
  }
} catch (err) {
  console.error('Failed to create test session:', err.message);
  process.exit(1);
}
