#!/usr/bin/env node
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

// ── Auto-load .dev.vars so ADMIN_TOKEN etc. are always available ──
function loadDevVars() {
  const devVarsPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..', '.dev.vars');
  try {
    if (!fs.existsSync(devVarsPath)) return;
    const lines = fs.readFileSync(devVarsPath, 'utf8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx < 1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1);
      if (!process.env[key]) process.env[key] = val;  // env vars take precedence
    }
  } catch { /* ignore */ }
}
loadDevVars();

const EMAIL = process.env.EMAIL || process.argv[2] || 'clodoprod@gmail.com';
const ADD_PLATFORM = process.env.ADD_PLATFORM_COSTS === '1' || process.env.ADD_PLATFORM_COSTS === 'true';
const STORAGE = process.env.TEST_GOOGLE_STORAGE || process.env.STORAGE || null;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';

function run(cmd, env = {}) {
  console.log(`$ ${cmd}`);
  return execSync(cmd, { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ...env } });
}

function extractSession(output) {
  const m = output.match(/__session=([0-9a-fA-F-]+-[0-9a-fA-F-]+-[0-9a-fA-F-]+-[0-9a-fA-F-]+-[0-9a-fA-F-]+)/);
  if (m) return m[1];
  const m2 = output.match(/__session=([0-9a-fA-F-]+)/);
  return m2 ? m2[1] : null;
}

async function main(){
  const summary = { ts: new Date().toISOString(), email: EMAIL, steps: [] };

  try {
    // 1) Inject test user
    console.log('==> Injecting test user into KV (non-destructive)');
    const injectorEnv = { ...(ADD_PLATFORM ? { ADD_PLATFORM_COSTS: '1' } : {}) };
    const out = run(`node scripts/inject-test-user.mjs ${EMAIL}`, injectorEnv).toString();
    const sessionId = extractSession(out);
    summary.steps.push({ name: 'inject', ok: !!sessionId, sessionId, raw: out.slice(-800) });
    if (!sessionId) {
      console.error('Failed to extract session id from injector output');
      console.error(out);
    }

    // 2) Run the auto-live-check (non-destructive)
    console.log('==> Running auto-live-check');
    const env2 = { ...(ADMIN_TOKEN ? { ADMIN_TOKEN } : {}) };
    const checkOut = run('node scripts/auto-live-check.mjs', env2).toString();
    // find results file name
    const fileMatch = checkOut.match(/Results written to (live-check-results\.[0-9]+\.json)/);
    let checkFile = fileMatch ? fileMatch[1] : null;
    if (checkFile && fs.existsSync(checkFile)) {
      const json = JSON.parse(fs.readFileSync(checkFile, 'utf8'));
      summary.steps.push({ name: 'auto-check', ok: true, file: checkFile, results: json });
    } else {
      summary.steps.push({ name: 'auto-check', ok: false, raw: checkOut });
    }

    // 3) Run Playwright E2E using injected session
    console.log('==> Running Playwright E2E with injected session');
    const env3 = { COOKIE_SESSION: sessionId };
    let playwrightOk = false;
    try {
      const pwOut = run('npm run test:e2e', env3).toString();
      summary.steps.push({ name: 'playwright-injected', ok: true, raw: pwOut.slice(-4000) });
      playwrightOk = true;
    } catch (err) {
      summary.steps.push({ name: 'playwright-injected', ok: false, error: err.message });
    }

    // 4) Optionally run Playwright OAuth flow using storageState (if provided)
    if (STORAGE) {
      console.log('==> Running Playwright OAuth flow using storageState:', STORAGE);
      try {
        const env4 = { TEST_GOOGLE_STORAGE: STORAGE };
        const pw2 = run('npx playwright test tests/e2e/oauth.spec.mjs --config tests/e2e/playwright.config.mjs', env4).toString();
        summary.steps.push({ name: 'playwright-oauth-storage', ok: true, raw: pw2.slice(-4000) });
      } catch (err) {
        summary.steps.push({ name: 'playwright-oauth-storage', ok: false, error: err.message });
      }
    } else {
      summary.steps.push({ name: 'playwright-oauth-storage', ok: null, reason: 'no-storage-provided' });
    }

    // 5) Write summary
    const outFile = `e2e-orchestrator-summary-${Date.now()}.json`;
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2));
    console.log('Orchestrator finished. Summary:', outFile);
    console.log(JSON.stringify(summary.steps.map(s=>({ name: s.name, ok: s.ok })), null, 2));
    process.exit(playwrightOk ? 0 : 2);
  } catch (err) {
    console.error('Orchestrator error:', err);
    process.exit(1);
  }
}

main();
