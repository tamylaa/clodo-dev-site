#!/usr/bin/env node
/**
 * Admin & User Endpoint Test Runner
 *
 * Tests all endpoint tiers (public, admin, session-auth, same-origin)
 * with proper Bearer token auth. Defaults to PRODUCTION.
 *
 * Usage:
 *   node scripts/test-admin-endpoints.mjs                    # production (default)
 *   node scripts/test-admin-endpoints.mjs --local            # local dev server
 *   node scripts/test-admin-endpoints.mjs --base https://x   # custom URL
 *   node scripts/test-admin-endpoints.mjs --group admin      # only admin tests
 *   node scripts/test-admin-endpoints.mjs --group public     # only public tests
 *   node scripts/test-admin-endpoints.mjs --group analytics  # only analytics
 *   node scripts/test-admin-endpoints.mjs --group user       # only user routes
 *   node scripts/test-admin-endpoints.mjs --group all        # everything
 *   node scripts/test-admin-endpoints.mjs --verbose          # show response bodies
 *
 * Environment:
 *   ADMIN_TOKEN  — Required for admin/analytics tests
 *   BASE_URL     — Override base URL (alternative to --base)
 */

// ── CLI Arg Parsing ──────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const param = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };

const PROD_URL = 'https://visibility-analytics.wetechfounders.workers.dev';
const LOCAL_URL = 'http://127.0.0.1:8787';

const BASE = param('base') || process.env.BASE_URL || (flag('local') ? LOCAL_URL : PROD_URL);
const TOKEN = process.env.ADMIN_TOKEN || param('token') || null;
const GROUP = param('group') || 'all';
const VERBOSE = flag('verbose') || flag('v');

// ── Colors ───────────────────────────────────────────────────────────────
const c = {
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
};

// ── HTTP Helper ──────────────────────────────────────────────────────────
async function request(method, path, { headers = {}, body, expectStatus, label } = {}) {
  const url = `${BASE}${path}`;
  const opts = { method, headers: { ...headers } };
  if (body) {
    opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    opts.headers['Content-Type'] = opts.headers['Content-Type'] || 'application/json';
  }

  const start = Date.now();
  try {
    const res = await fetch(url, opts);
    const ms = Date.now() - start;
    const ct = res.headers.get('content-type') || '';
    let data;
    if (ct.includes('json')) {
      data = await res.json();
    } else {
      const text = await res.text();
      data = text.length > 300 ? `${text.slice(0, 300)}...` : text;
    }

    const passed = expectStatus ? res.status === expectStatus : res.ok;
    return { passed, status: res.status, ms, data, label };
  } catch (err) {
    return { passed: false, status: 0, ms: Date.now() - start, data: err.message, label };
  }
}

function adminHeaders() {
  if (!TOKEN) throw new Error('ADMIN_TOKEN not set');
  return { 'Authorization': `Bearer ${TOKEN}` };
}

function sameOriginHeaders() {
  return { 'Origin': BASE, 'Referer': `${BASE}/dashboard` };
}

// ── Test Definitions ─────────────────────────────────────────────────────

/** Public endpoints — should return 200 with NO auth */
const publicTests = [
  () => request('GET', '/health', { label: 'GET /health (may 503 locally if KV unavailable)' }),
  () => request('GET', '/api/billing/tiers', { label: 'GET /api/billing/tiers', expectStatus: 200 }),
  () => request('GET', '/api/openapi.json', { label: 'GET /api/openapi.json', expectStatus: 200 }),
  () => request('GET', '/cockpit.css', { label: 'GET /cockpit.css', expectStatus: 200 }),
  () => request('GET', '/cockpit.js', { label: 'GET /cockpit.js', expectStatus: 200 }),
];

/** Admin endpoints — should return 403 without token, 200 with token */
/** NOTE: On localhost, isServiceBindingOrAdmin() always passes because 127.0.0.1
 *  is not in the public hosts list — it's treated as a service binding.
 *  The "no auth → 403" tests only apply on production URLs.
 */
const isProduction = BASE.includes('workers.dev') || BASE.includes('clodo.dev');

const adminTests = [
  // Without token → 403 on production, 200 on localhost (service binding bypass)
  () => request('GET', '/', { label: 'GET / (no auth)', expectStatus: isProduction ? 403 : 200 }),
  () => request('GET', '/cockpit', { label: 'GET /cockpit (no auth)', expectStatus: isProduction ? 403 : 200 }),
  () => request('GET', '/dashboard', { label: 'GET /dashboard (no auth)', expectStatus: isProduction ? 403 : 200 }),
  () => request('GET', '/admin', { label: 'GET /admin (no auth)', expectStatus: isProduction ? 403 : 200 }),
  // These handlers check admin token *internally* via verifyAdminToken → 401
  // (the middleware isServiceBindingOrAdmin returns 403, but these routes have
  // their own auth that fires first at the handler level)
  () => request('GET', '/admin/errors', { label: 'GET /admin/errors (no auth)', expectStatus: 401 }),
  () => request('GET', '/admin/users', { label: 'GET /admin/users (no auth)', expectStatus: 401 }),
  () => request('GET', '/api/tenants', { label: 'GET /api/tenants (no auth)', expectStatus: isProduction ? 403 : 200 }),
  () => request('GET', '/api/diagnostics/slo', { label: 'GET /api/diagnostics/slo (no auth)', expectStatus: isProduction ? 401 : 200 }),

  // With token → 200
  () => request('GET', '/', { label: 'GET / (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/cockpit', { label: 'GET /cockpit (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/dashboard', { label: 'GET /dashboard (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/admin', { label: 'GET /admin (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/admin/errors', { label: 'GET /admin/errors (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/admin/users', { label: 'GET /admin/users (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/api/tenants', { label: 'GET /api/tenants (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/api/diagnostics/slo', { label: 'GET /api/diagnostics/slo (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('POST', '/trigger', { label: 'POST /trigger (admin)', headers: adminHeaders(), body: { siteUrl: 'https://example.com' } }),
];

/** Analytics endpoints — require admin token or same-origin */
const analyticsTests = [
  // Without auth → always 401 (isAuthorizedAPIRequest checks Origin/Referer, no hostname bypass)
  () => request('GET', '/api/analytics/overview', { label: 'GET /api/analytics/overview (no auth)', expectStatus: 401 }),
  () => request('GET', '/api/analytics-consolidated', { label: 'GET /api/analytics-consolidated (no auth)', expectStatus: 401 }),
  () => request('GET', '/api/recommendations', { label: 'GET /api/recommendations (no auth)', expectStatus: 401 }),
  () => request('GET', '/api/metrics', { label: 'GET /api/metrics (no auth)', expectStatus: 401 }),
  () => request('GET', '/api/insights', { label: 'GET /api/insights (no auth)', expectStatus: 401 }),

  // With admin token → 200
  () => request('GET', '/api/analytics/overview', { label: 'GET /api/analytics/overview (admin)', headers: adminHeaders(), expectStatus: 200 }),
  () => request('GET', '/api/analytics-consolidated', { label: 'GET /api/analytics-consolidated (admin)', headers: adminHeaders(), expectStatus: 200 }),

  // With same-origin headers → 200 (simulates browser dashboard)
  () => request('GET', '/api/analytics/overview', { label: 'GET /api/analytics/overview (same-origin)', headers: sameOriginHeaders(), expectStatus: 200 }),
];

/** User routes — require session cookie (these will 401/redirect without a real session) */
const userTests = [
  () => request('GET', '/my', { label: 'GET /my (no session)', expectStatus: 200 }),  // returns auth gate HTML
  () => request('GET', '/api/my/cockpit-data', { label: 'GET /api/my/cockpit-data (no session)', expectStatus: 401 }),
  () => request('GET', '/my/settings', { label: 'GET /my/settings (no session)', expectStatus: 200 }),  // returns auth gate
  () => request('POST', '/my/enterprise', { label: 'POST /my/enterprise (no session)', expectStatus: 401 }),
  // /my/billing: 302 if no session+no tokens, 200 if OAuth tokens exist in KV
  () => request('GET', '/my/billing', { label: 'GET /my/billing (no session)' }),  // status varies
];

// ── Runner ───────────────────────────────────────────────────────────────

const groups = {
  public: { name: 'Public (no auth)', tests: publicTests },
  admin: { name: 'Admin (Bearer token)', tests: adminTests },
  analytics: { name: 'Analytics (token or same-origin)', tests: analyticsTests },
  user: { name: 'User (session-auth)', tests: userTests },
};

(async function main() {
  console.log(c.bold(`\n  Endpoint Test Runner`));
  console.log(c.dim(`  Base: ${BASE}`));
  console.log(c.dim(`  Token: ${TOKEN ? '***' + TOKEN.slice(-4) : 'NOT SET'}`));
  console.log(c.dim(`  Group: ${GROUP}\n`));

  if (!TOKEN && (GROUP === 'all' || GROUP === 'admin' || GROUP === 'analytics')) {
    console.log(c.yellow('  ⚠  ADMIN_TOKEN not set — admin/analytics "with token" tests will fail'));
    console.log(c.dim('     Set via: $env:ADMIN_TOKEN = "your-token"\n'));
  }

  const selectedGroups = GROUP === 'all' ? Object.keys(groups) : [GROUP];
  let totalPassed = 0, totalFailed = 0, totalSkipped = 0;

  for (const groupKey of selectedGroups) {
    const group = groups[groupKey];
    if (!group) {
      console.log(c.red(`  Unknown group: ${groupKey}`));
      continue;
    }

    console.log(c.bold(`  ── ${group.name} ${'─'.repeat(50 - group.name.length)}`));

    for (const testFn of group.tests) {
      try {
        const result = await testFn();
        const icon = result.passed ? c.green('✓') : c.red('✗');
        const status = result.passed ? c.green(result.status) : c.red(result.status);
        const time = c.dim(`${result.ms}ms`);

        console.log(`    ${icon} ${result.label}  ${status}  ${time}`);

        if (VERBOSE && result.data) {
          const preview = typeof result.data === 'string'
            ? result.data.slice(0, 150)
            : JSON.stringify(result.data).slice(0, 150);
          console.log(c.dim(`      → ${preview}`));
        }

        if (result.passed) totalPassed++;
        else totalFailed++;
      } catch (err) {
        if (err.message.includes('ADMIN_TOKEN not set')) {
          console.log(`    ${c.yellow('○')} ${c.dim('(skipped — no token)')}`);
          totalSkipped++;
        } else {
          console.log(`    ${c.red('✗')} Error: ${err.message}`);
          totalFailed++;
        }
      }
    }
    console.log();
  }

  // ── Summary ──────────────────────────────────────────────────────────
  console.log(c.bold('  ── Summary ──────────────────────────────────────────'));
  console.log(`    ${c.green(`${totalPassed} passed`)}  ${totalFailed ? c.red(`${totalFailed} failed`) : '0 failed'}  ${totalSkipped ? c.yellow(`${totalSkipped} skipped`) : ''}`);
  console.log();

  process.exit(totalFailed > 0 ? 1 : 0);
})();
