#!/usr/bin/env node
/**
 * Admin Browser Proxy — View production admin pages in your browser
 *
 * Problem: Browsers can't send Authorization: Bearer headers on URL navigation.
 * Solution: This script runs a local proxy (http://localhost:9090) that forwards
 * every request to the production worker with the ADMIN_TOKEN injected.
 *
 * Dual-target: proxies to both analytics and marketing workers.
 *   - Default paths   → visibility-analytics worker
 *   - /marketing/*    → visibility-marketing worker (prefix stripped)
 *
 * Usage:
 *   $env:ADMIN_TOKEN = "your-token"
 *   node scripts/admin-browser-proxy.mjs                     # opens browser automatically
 *   node scripts/admin-browser-proxy.mjs --no-open           # don't auto-open browser
 *   node scripts/admin-browser-proxy.mjs --port 3333         # custom local port
 *   node scripts/admin-browser-proxy.mjs --target https://x  # custom analytics target
 *   node scripts/admin-browser-proxy.mjs --marketing-target https://y  # custom marketing target
 *
 * Then browse:
 *   http://localhost:9090/                                → analytics / (admin cockpit)
 *   http://localhost:9090/cockpit                         → analytics /cockpit
 *   http://localhost:9090/dashboard                       → analytics /dashboard
 *   http://localhost:9090/admin                           → analytics /admin
 *   http://localhost:9090/admin/shares                    → analytics /admin/shares (all shares)
 *   http://localhost:9090/marketing/api/admin/dashboard   → marketing /api/admin/dashboard
 *   http://localhost:9090/marketing/api/admin/shares      → marketing /api/admin/shares
 *   http://localhost:9090/marketing/api/admin/pql-leads   → marketing /api/admin/pql-leads
 *   ...any path works — it's a full transparent proxy
 *
 * Environment:
 *   ADMIN_TOKEN              — Required. Bearer token for the analytics worker.
 *   ADMIN_TOKEN_ROLLOVER     — Optional. Comma-separated rotation tokens for analytics.
 *   MARKETING_ADMIN_TOKEN    — Optional. Distinct bearer for the marketing worker.
 *                              Falls back to ADMIN_TOKEN (which may 401 if marketing
 *                              uses its own secret).
 *   MARKETING_ADMIN_TOKEN_ROLLOVER — Optional rotation for marketing.
 *   SHOPIFY_ADMIN_TOKEN      — Optional. Distinct bearer for the shopify worker.
 *                              Falls back to ADMIN_TOKEN.
 *   SHOPIFY_ADMIN_TOKEN_ROLLOVER   — Optional rotation for shopify.
 *   MARKETING_URL            — Optional. Override marketing worker URL.
 *   SHOPIFY_URL              — Optional. Override shopify worker URL.
 *
 * CLI flags (equivalents):
 *   --token, --marketing-token, --shopify-token,
 *   --target, --marketing-target, --shopify-target, --port, --no-open
 */

import http from 'node:http';
import { exec } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── CLI ──────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const param = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };

function loadDevVar(key) {
  try {
    const devVarsPath = resolve(__dirname, '..', 'config', '.dev.vars');
    const lines = readFileSync(devVarsPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) { continue; }
      const idx = line.indexOf('=');
      if (idx < 1) { continue; }
      const k = line.slice(0, idx).trim();
      if (k !== key) { continue; }
      return line.slice(idx + 1);
    }
  } catch {
    // Optional fallback file; ignore when unavailable.
  }
  return null;
}

function parseTokenCandidates(...rawValues) {
  const seen = new Set();
  const tokens = [];
  for (const rawValue of rawValues) {
    if (!rawValue) {
      continue;
    }
    for (const part of String(rawValue).split(',')) {
      const token = part.trim();
      if (!token || seen.has(token)) {
        continue;
      }
      seen.add(token);
      tokens.push(token);
    }
  }
  return tokens;
}

const PROD_URL = 'https://visibility-analytics.wetechfounders.workers.dev';
const MARKETING_URL = 'https://visibility-marketing.wetechfounders.workers.dev';
const SHOPIFY_URL = 'https://shopify-seo.clodo.dev';
const TARGET = param('target') || process.env.BASE_URL || PROD_URL;
const MARKETING_TARGET = param('marketing-target') || process.env.MARKETING_URL || MARKETING_URL;
const SHOPIFY_TARGET = param('shopify-target') || process.env.SHOPIFY_URL || SHOPIFY_URL;
const PORT = parseInt(param('port') || '9090', 10);
const TOKEN_CANDIDATES = parseTokenCandidates(
  process.env.ADMIN_TOKEN,
  param('token'),
  loadDevVar('ADMIN_TOKEN'),
  process.env.ADMIN_TOKEN_ROLLOVER,
  loadDevVar('ADMIN_TOKEN_ROLLOVER')
);
const MARKETING_DEDICATED_TOKENS = parseTokenCandidates(
  process.env.MARKETING_ADMIN_TOKEN,
  param('marketing-token'),
  loadDevVar('MARKETING_ADMIN_TOKEN'),
  process.env.MARKETING_ADMIN_TOKEN_ROLLOVER,
  loadDevVar('MARKETING_ADMIN_TOKEN_ROLLOVER')
);
const MARKETING_TOKEN_CANDIDATES = parseTokenCandidates(
  ...MARKETING_DEDICATED_TOKENS,
  ...TOKEN_CANDIDATES
);
const SHOPIFY_DEDICATED_TOKENS = parseTokenCandidates(
  process.env.SHOPIFY_ADMIN_TOKEN,
  param('shopify-token'),
  loadDevVar('SHOPIFY_ADMIN_TOKEN'),
  process.env.SHOPIFY_ADMIN_TOKEN_ROLLOVER,
  loadDevVar('SHOPIFY_ADMIN_TOKEN_ROLLOVER')
);
const SHOPIFY_TOKEN_CANDIDATES = parseTokenCandidates(
  ...SHOPIFY_DEDICATED_TOKENS,
  ...TOKEN_CANDIDATES
);
const TOKEN = TOKEN_CANDIDATES[0] || null;
const NO_OPEN = flag('no-open');

// Track which targets have dedicated (non-fallback) tokens so we can emit
// a clear one-time hint on first 401 instead of silently returning the
// exhausted-candidate response.
const DEDICATED_TOKENS_BY_ORIGIN = new Map();
const UNAUTH_HINTED_ORIGINS = new Set();

// ── Colors ───────────────────────────────────────────────────────────────
const c = {
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
};

if (!TOKEN) {
  console.error(c.red('\n  ✗ ADMIN_TOKEN is required.\n'));
  console.error(c.dim('    Set it via:  $env:ADMIN_TOKEN = "your-token"'));
  console.error(c.dim('    Or pass:     --token your-token\n'));
  console.error(c.dim('    Or set:      config/.dev.vars (ADMIN_TOKEN=...)\n'));
  process.exit(1);
}

function _resolveTokenSetForOrigin(targetOrigin) {
  const marketingOrigin = new URL(MARKETING_TARGET).origin;
  const shopifyOrigin = new URL(SHOPIFY_TARGET).origin;
  if (targetOrigin === marketingOrigin) {
    return {
      label: 'marketing',
      envVar: 'MARKETING_ADMIN_TOKEN',
      flagName: '--marketing-token',
      candidates: MARKETING_TOKEN_CANDIDATES,
      hasDedicated: MARKETING_DEDICATED_TOKENS.length > 0,
    };
  }
  if (targetOrigin === shopifyOrigin) {
    return {
      label: 'shopify',
      envVar: 'SHOPIFY_ADMIN_TOKEN',
      flagName: '--shopify-token',
      candidates: SHOPIFY_TOKEN_CANDIDATES,
      hasDedicated: SHOPIFY_DEDICATED_TOKENS.length > 0,
    };
  }
  return {
    label: 'analytics',
    envVar: 'ADMIN_TOKEN',
    flagName: '--token',
    candidates: TOKEN_CANDIDATES,
    hasDedicated: true,
  };
}

async function fetchWithAdminToken(targetUrl, options) {
  const parsed = new URL(targetUrl);
  const targetOrigin = parsed.origin;
  const tokenSet = _resolveTokenSetForOrigin(targetOrigin);
  const tokenCandidates = tokenSet.candidates;
  let lastResponse = null;

  for (let i = 0; i < tokenCandidates.length; i++) {
    const token = tokenCandidates[i];
    const response = await fetch(targetUrl, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

    if (response.status !== 401 && response.status !== 403) {
      if (i > 0) {
        const note = (tokenSet.label !== 'analytics' && !tokenSet.hasDedicated)
          ? ` (using analytics fallback token — set ${tokenSet.envVar} for clarity)`
          : ' (primary token stale — rollover accepted)';
        console.log(c.yellow(`  ↺ Auth fallback succeeded for ${tokenSet.label}${parsed.pathname}${note}`));
      }
      return response;
    }

    lastResponse = response;
  }

  // All candidates exhausted — emit one-time hint per target so operators
  // can see exactly which env var/flag they need to set.
  if (lastResponse && (lastResponse.status === 401 || lastResponse.status === 403)
    && !UNAUTH_HINTED_ORIGINS.has(targetOrigin)) {
    UNAUTH_HINTED_ORIGINS.add(targetOrigin);
    const hint = tokenSet.hasDedicated
      ? `token in ${tokenSet.envVar} (and rollover if rotating) does not match live ${tokenSet.label} worker`
      : `no dedicated token for ${tokenSet.label} worker — set ${tokenSet.envVar} in config/.dev.vars or pass ${tokenSet.flagName} <value>`;
    console.log(c.red(`  ⚠ ${tokenSet.label} auth exhausted — ${hint}`));
  }

  return lastResponse;
}

// ── Admin page index served at /__proxy ──────────────────────────────────
function buildIndexPage() {
  const local = `http://localhost:${PORT}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Admin Proxy — ${TARGET}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0f0f23; color: #ccc; padding: 2rem; }
    h1 { color: #00cc66; margin-bottom: 0.5rem; font-size: 1.5rem; }
    .subtitle { color: #666; margin-bottom: 2rem; font-size: 0.9rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1rem; }
    .card { background: #1a1a2e; border: 1px solid #333; border-radius: 8px; padding: 1.2rem; transition: all 0.2s; }
    .card:hover { border-color: #00cc66; transform: translateY(-2px); }
    .card a { color: #4fc3f7; text-decoration: none; font-weight: 600; font-size: 1.05rem; }
    .card a:hover { text-decoration: underline; }
    .card .desc { color: #888; font-size: 0.85rem; margin-top: 0.4rem; }
    .card .method { display: inline-block; background: #2a2a4a; color: #aaa; border-radius: 4px; padding: 0.15rem 0.5rem; font-size: 0.75rem; font-family: monospace; margin-top: 0.5rem; }
    .section { margin-bottom: 2rem; }
    .section h2 { color: #888; font-size: 1rem; margin-bottom: 1rem; border-bottom: 1px solid #333; padding-bottom: 0.5rem; }
    .badge { display: inline-block; padding: 0.15rem 0.5rem; border-radius: 4px; font-size: 0.7rem; font-weight: 600; margin-left: 0.5rem; }
    .badge-admin { background: #ff444433; color: #ff6666; }
    .badge-public { background: #00cc6633; color: #00cc66; }
    .badge-session { background: #4fc3f733; color: #4fc3f7; }
    .badge-api { background: #ffa72633; color: #ffb74d; }
    .footer { margin-top: 2rem; color: #444; font-size: 0.8rem; }
  </style>
</head>
<body>
  <h1>⚡ Admin Browser Proxy</h1>
  <p class="subtitle">Proxying to <strong>${TARGET}</strong> + <strong>${MARKETING_TARGET}</strong> + <strong>${SHOPIFY_TARGET}</strong> with Bearer token auth injected</p>

  <div class="section">
    <h2>Dashboards <span class="badge badge-session">Visual UI</span></h2>
    <div class="grid">
      <div class="card" style="border-color:#00cc66;">
        <a href="${local}/marketing-dashboard" style="color:#00cc66;font-size:1.15rem;">📈 Marketing Command Center</a>
        <div class="desc">Full visual dashboard — KPIs, MRR chart, PLG funnel, contacts, campaigns, affiliates, emails</div>
        <span class="method">GET → HTML</span>
      </div>
      <div class="card">
        <a href="${local}/dashboard">/dashboard</a>
        <div class="desc">Analytics dashboard with charts &amp; data</div>
        <span class="method">GET → HTML</span>
      </div>
      <div class="card">
        <a href="${local}/affiliate">🎁 Affiliate Program</a>
        <div class="desc">Public landing page — apply to become an affiliate, commission tiers, benefits</div>
        <span class="method">GET → HTML (public)</span>
      </div>
      <div class="card">
        <a href="${local}/affiliate/portal">🔐 Affiliate Portal</a>
        <div class="desc">Self-service affiliate dashboard — stats, earnings, referral links, payouts</div>
        <span class="method">GET → HTML (code+email auth)</span>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Admin Pages <span class="badge badge-admin">Bearer Token</span></h2>
    <div class="grid">
      <div class="card">
        <a href="${local}/">/ (Root Cockpit)</a>
        <div class="desc">Platform analytics cockpit — admin overview</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/cockpit">/cockpit</a>
        <div class="desc">Admin cockpit alias — same as root</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/dashboard">/dashboard</a>
        <div class="desc">Full visualization dashboard with charts</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/admin">/admin</a>
        <div class="desc">Legacy admin dashboard with recommendations</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/admin/errors">/admin/errors</a>
        <div class="desc">Error dashboard — recent captured errors</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/admin/users">/admin/users</a>
        <div class="desc">User journey dashboard — session tracking</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/admin/cron-status">/admin/cron-status</a>
        <div class="desc">Cron job status — last run timestamps (html or ?format=json)</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/admin/shares">/admin/shares</a>
        <div class="desc">All share links across users — admin overview</div>
        <span class="method">GET → JSON</span>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Admin APIs <span class="badge badge-api">JSON</span></h2>
    <div class="grid">
      <div class="card">
        <a href="${local}/api/tenants">/api/tenants</a>
        <div class="desc">Tenant management — list all tenants</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/api/diagnostics/slo">/api/diagnostics/slo</a>
        <div class="desc">SLI/SLO diagnostic data</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/api/analytics/overview">/api/analytics/overview</a>
        <div class="desc">Full analytics overview (chart-ready)</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/api/analytics-consolidated">/api/analytics-consolidated</a>
        <div class="desc">Consolidated dashboard data</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/api/billing/tiers">/api/billing/tiers</a>
        <div class="desc">Pricing tiers &amp; plans (public)</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/health">/health</a>
        <div class="desc">Worker health check</div>
        <span class="method">GET → JSON</span>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>User Pages <span class="badge badge-session">Session Auth</span></h2>
    <div class="grid">
      <div class="card">
        <a href="${local}/my">/my</a>
        <div class="desc">User cockpit — shows auth gate if no session</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/my/settings">/my/settings</a>
        <div class="desc">User settings page</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/my/billing">/my/billing</a>
        <div class="desc">User billing &amp; subscription</div>
        <span class="method">GET</span>
      </div>
      <div class="card">
        <a href="${local}/api/openapi.json">/api/openapi.json</a>
        <div class="desc">OpenAPI specification</div>
        <span class="method">GET → JSON</span>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Marketing Worker <span class="badge badge-api">JSON — /marketing/*</span></h2>
    <p style="color:#666;font-size:0.85rem;margin-bottom:1rem;">
      Requests under <code>/marketing/</code> are proxied to <strong>${MARKETING_TARGET}</strong> with the prefix stripped.
    </p>
    <div class="grid">
      <div class="card">
        <a href="${local}/marketing/health">/marketing/health</a>
        <div class="desc">Marketing worker health check</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/dashboard">/marketing/api/admin/dashboard</a>
        <div class="desc">Marketing dashboard — PLG metrics, MRR, affiliates</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/mrr">/marketing/api/admin/mrr</a>
        <div class="desc">MRR/ARR history over time</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/shares">/marketing/api/admin/shares</a>
        <div class="desc">Share leads — PLG funnel tracking</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/share-owners">/marketing/api/admin/share-owners</a>
        <div class="desc">Share owner stats — top sharers by conversions</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/pql-leads">/marketing/api/admin/pql-leads</a>
        <div class="desc">PQL-qualified leads — high-intent share viewers</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/contacts">/marketing/api/admin/contacts</a>
        <div class="desc">CRM contacts — all tracked contacts</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/emails/sequences">/marketing/api/admin/emails/sequences</a>
        <div class="desc">Email sequences — drip campaigns</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/emails/sends">/marketing/api/admin/emails/sends</a>
        <div class="desc">Email send history</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/admin/notifications">/marketing/api/admin/notifications</a>
        <div class="desc">Notification log — Slack/Discord delivery</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/affiliate/applications">/marketing/api/affiliate/applications</a>
        <div class="desc">Pending affiliate applications</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/campaigns">/marketing/api/campaigns</a>
        <div class="desc">Campaigns — referral links &amp; tracking</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/marketing/api/payouts">/marketing/api/payouts</a>
        <div class="desc">Payout batches — affiliate payouts</div>
        <span class="method">GET → JSON</span>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Platform Event Bus <span class="badge badge-api">JSON</span></h2>
    <div class="grid">
      <div class="card">
        <a href="${local}/platform/health">/platform/health</a>
        <div class="desc">Event bus health — forwarding success rates, persistence stats, identity links</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/platform/events/journal">/platform/events/journal</a>
        <div class="desc">Event journal — recent platform events (filterable by source, PLG stage)</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/platform/dlq">/platform/dlq</a>
        <div class="desc">Dead-letter queue — failed marketing event forwards awaiting replay</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/platform/identity/resolve?shop=example.myshopify.com">/platform/identity/resolve</a>
        <div class="desc">Resolve shop↔email identity links</div>
        <span class="method">GET → JSON</span>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Shopify Worker <span class="badge badge-api">JSON — /shopify/*</span></h2>
    <p style="color:#666;font-size:0.85rem;margin-bottom:1rem;">
      Requests under <code>/shopify/</code> are proxied to <strong>${SHOPIFY_TARGET}</strong> with the prefix stripped.
    </p>
    <div class="grid">
      <div class="card">
        <a href="${local}/shopify/health">/shopify/health</a>
        <div class="desc">Shopify worker health check</div>
        <span class="method">GET → JSON</span>
      </div>
      <div class="card">
        <a href="${local}/shopify/admin/status">/shopify/admin/status</a>
        <div class="desc">Shopify worker ops — active shops, extraction status, session health</div>
        <span class="method">GET → JSON</span>
      </div>
    </div>
  </div>

  <div class="footer">
    Proxy PID: ${process.pid} · Press Ctrl+C to stop · Token: ***${TOKEN.slice(-4)}
  </div>

</body>
</html>`;
}

// ── JSON Viewer ──────────────────────────────────────────────────────────
function buildJsonViewer(path, status, jsonStr) {
  // Syntax-highlight JSON: strings, numbers, booleans, null, keys
  const highlighted = jsonStr
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"([^"]+)"(?=\s*:)/g, '<span class="key">"$1"</span>')
    .replace(/:\s*"([^"]*?)"/g, ': <span class="str">"$1"</span>')
    .replace(/:\s*(\d+\.?\d*)/g, ': <span class="num">$1</span>')
    .replace(/:\s*(true|false)/g, ': <span class="bool">$1</span>')
    .replace(/:\s*(null)/g, ': <span class="null">$1</span>');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${path} — JSON</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Cascadia Code', 'Fira Code', 'Consolas', monospace; background: #0f0f23; color: #ccc; }
    .toolbar { background: #1a1a2e; border-bottom: 1px solid #333; padding: 0.7rem 1.2rem; display: flex; align-items: center; gap: 1rem; position: sticky; top: 0; z-index: 10; }
    .toolbar .path { color: #4fc3f7; font-weight: 600; }
    .toolbar .status { padding: 0.2rem 0.6rem; border-radius: 4px; font-size: 0.85rem; font-weight: 600; }
    .toolbar .status.ok { background: #00cc6633; color: #00cc66; }
    .toolbar .status.err { background: #ff444433; color: #ff6666; }
    .toolbar a { color: #888; text-decoration: none; font-size: 0.85rem; }
    .toolbar a:hover { color: #4fc3f7; }
    .toolbar .actions { margin-left: auto; display: flex; gap: 0.8rem; }
    .toolbar button { background: #2a2a4a; color: #ccc; border: 1px solid #444; border-radius: 4px; padding: 0.3rem 0.7rem; cursor: pointer; font-size: 0.8rem; font-family: inherit; }
    .toolbar button:hover { border-color: #4fc3f7; color: #4fc3f7; }
    pre { padding: 1rem 1.2rem; font-size: 0.85rem; line-height: 1.6; overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
    .key { color: #82aaff; }
    .str { color: #c3e88d; }
    .num { color: #f78c6c; }
    .bool { color: #c792ea; }
    .null { color: #ff5370; }
    .collapsed { display: none; }
    .stats { color: #555; font-size: 0.8rem; padding: 0.5rem 1.2rem; border-top: 1px solid #222; }
  </style>
</head>
<body>
  <div class="toolbar">
    <a href="/__proxy">&larr; Index</a>
    <span class="path">${path}</span>
    <span class="status ${status < 400 ? 'ok' : 'err'}">${status}</span>
    <div class="actions">
      <button onclick="copyJson()">Copy JSON</button>
      <button onclick="toggleWrap()">Toggle Wrap</button>
      <button onclick="downloadJson()">Download</button>
    </div>
  </div>
  <pre id="json">${highlighted}</pre>
  <div class="stats" id="stats"></div>
  <script>
    const rawJson = ${JSON.stringify(jsonStr)};
    // Stats
    try {
      const obj = JSON.parse(rawJson);
      const keys = JSON.stringify(obj).match(/"[^"]+?"\\s*:/g);
      document.getElementById('stats').textContent =
        'Size: ' + new Blob([rawJson]).size.toLocaleString() + ' bytes · ' +
        (keys ? keys.length : 0) + ' keys · ' +
        rawJson.split('\\n').length + ' lines';
    } catch {}
    function copyJson() {
      navigator.clipboard.writeText(rawJson);
    }
    function downloadJson() {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([rawJson], {type:'application/json'}));
      a.download = location.pathname.replace(/\\//g,'_').replace(/^_/,'') + '.json';
      a.click();
    }
    let wrapped = true;
    function toggleWrap() {
      wrapped = !wrapped;
      document.getElementById('json').style.whiteSpace = wrapped ? 'pre-wrap' : 'pre';
    }
  </script>
</body>
</html>`;
}

// ── Proxy Server ─────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const startMs = Date.now();

  // Serve the index page at /__proxy
  if (req.url === '/__proxy' || req.url === '/__proxy/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(buildIndexPage());
    return;
  }

  // Serve marketing dashboard at /marketing-dashboard
  if (req.url === '/marketing-dashboard' || req.url === '/marketing-dashboard/') {
    try {
      const html = readFileSync(resolve(__dirname, '..', 'public', 'marketing-dashboard.html'), 'utf-8');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Dashboard file not found: ' + e.message);
    }
    return;
  }

  // Determine target: /marketing/* → marketing, /shopify/* → shopify, else → analytics
  const isMarketing = req.url.startsWith('/marketing/') || req.url === '/marketing';
  const isShopify = req.url.startsWith('/shopify/') || req.url === '/shopify';
  const effectiveTarget = isMarketing ? MARKETING_TARGET : isShopify ? SHOPIFY_TARGET : TARGET;
  const effectivePath = isMarketing ? req.url.replace(/^\/marketing/, '') || '/'
    : isShopify ? req.url.replace(/^\/shopify/, '') || '/'
      : req.url;

  // Build target URL
  const targetUrl = `${effectiveTarget}${effectivePath}`;

  // Forward headers, inject Bearer token
  const forwardHeaders = {};
  for (const [key, val] of Object.entries(req.headers)) {
    // Skip hop-by-hop headers, host, and accept-encoding
    // (removing accept-encoding forces Cloudflare to send uncompressed)
    if (['host', 'connection', 'keep-alive', 'transfer-encoding', 'accept-encoding'].includes(key)) continue;
    forwardHeaders[key] = val;
  }
  forwardHeaders['Accept-Encoding'] = 'identity';  // no compression

  // Also set Origin/Referer to match target so isAuthorizedAPIRequest passes
  forwardHeaders['Origin'] = effectiveTarget;
  forwardHeaders['Referer'] = `${effectiveTarget}/dashboard`;

  try {
    // Collect request body if present
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = Buffer.concat(chunks);
    }

    const response = await fetchWithAdminToken(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body,
      redirect: 'manual',  // Don't follow redirects — let browser handle them
    });

    const ms = Date.now() - startMs;
    const status = response.status;
    const icon = status < 400 ? '→' : '✗';
    const color = status < 400 ? c.green : status < 500 ? c.yellow : c.red;
    const dest = isMarketing ? c.dim('[mkt] ') : isShopify ? c.dim('[shp] ') : '';
    console.log(`  ${icon} ${dest}${req.method} ${req.url}  ${color(status)}  ${c.dim(`${ms}ms`)}`);

    // Rewrite Location headers to point back to proxy
    const responseHeaders = {};
    for (const [key, val] of response.headers.entries()) {
      if (key === 'location') {
        // Rewrite absolute redirects to go through the proxy
        let rewritten = val;
        if (val.startsWith(MARKETING_TARGET)) {
          rewritten = val.replace(MARKETING_TARGET, `http://localhost:${PORT}/marketing`);
        } else if (val.startsWith(SHOPIFY_TARGET)) {
          rewritten = val.replace(SHOPIFY_TARGET, `http://localhost:${PORT}/shopify`);
        } else if (val.startsWith(TARGET)) {
          rewritten = val.replace(TARGET, `http://localhost:${PORT}`);
        }
        responseHeaders[key] = rewritten;
      } else if (key === 'set-cookie') {
        // Rewrite Secure flag for localhost and strip Domain
        responseHeaders[key] = val
          .replace(/;\s*Secure/gi, '')
          .replace(/;\s*Domain=[^;]*/gi, '');
      } else {
        responseHeaders[key] = val;
      }
    }

    // Remove content-encoding since we request identity encoding
    delete responseHeaders['content-encoding'];
    delete responseHeaders['content-length']; // we may modify the body

    const responseBody = Buffer.from(await response.arrayBuffer());

    const ct = responseHeaders['content-type'] || '';
    if (ct.includes('text/html')) {
      // HTML — rewrite absolute URLs to go through the proxy
      let html = responseBody.toString('utf-8');
      html = html.replaceAll(MARKETING_TARGET, `http://localhost:${PORT}/marketing`);
      html = html.replaceAll(SHOPIFY_TARGET, `http://localhost:${PORT}/shopify`);
      html = html.replaceAll(TARGET, `http://localhost:${PORT}`);
      res.writeHead(status, responseHeaders);
      res.end(html);
    } else if (ct.includes('application/json') || ct.includes('+json')) {
      // Detect: is this a browser navigation or a JS fetch()?
      // Browser navigation sends Accept: text/html; fetch() sends */* or application/json
      const accept = req.headers['accept'] || '';
      const isBrowserNav = accept.includes('text/html') && !accept.startsWith('*/*');

      if (isBrowserNav) {
        // Direct URL visit — render pretty JSON viewer
        let raw = responseBody.toString('utf-8');
        let pretty;
        try { pretty = JSON.stringify(JSON.parse(raw), null, 2); } catch { pretty = raw; }
        const htmlPage = buildJsonViewer(req.url, status, pretty);
        responseHeaders['content-type'] = 'text/html; charset=utf-8';
        res.writeHead(status, responseHeaders);
        res.end(htmlPage);
      } else {
        // fetch() from page JS — pass through raw JSON so .json() works
        res.writeHead(status, responseHeaders);
        res.end(responseBody);
      }
    } else {
      res.writeHead(status, responseHeaders);
      res.end(responseBody);
    }
  } catch (err) {
    const ms = Date.now() - startMs;
    console.error(`  ${c.red('✗')} ${req.method} ${req.url}  ${c.red('ERR')}  ${c.dim(`${ms}ms`)}  ${err.message}`);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Proxy error', detail: err.message }));
  }
});

server.listen(PORT, () => {
  console.log(c.bold(`\n  ⚡ Admin Browser Proxy`));
  console.log(c.dim(`  Analytics: ${TARGET}`));
  console.log(c.dim(`  Marketing: ${MARKETING_TARGET}`));
  console.log(c.dim(`  Shopify:   ${SHOPIFY_TARGET}`));
  console.log(c.dim(`  Token:     ***${TOKEN.slice(-4)} (${TOKEN_CANDIDATES.length} candidate${TOKEN_CANDIDATES.length === 1 ? '' : 's'})`));
  if (MARKETING_DEDICATED_TOKENS.length > 0) {
    console.log(c.dim(`  Mkt Token: ***${MARKETING_DEDICATED_TOKENS[0].slice(-4)} (${MARKETING_DEDICATED_TOKENS.length} candidate${MARKETING_DEDICATED_TOKENS.length === 1 ? '' : 's'})`));
  } else {
    console.log(c.yellow(`  Mkt Token: (none) — will fall back to ADMIN_TOKEN; set MARKETING_ADMIN_TOKEN if the marketing worker uses a distinct secret`));
  }
  if (SHOPIFY_DEDICATED_TOKENS.length > 0) {
    console.log(c.dim(`  Shp Token: ***${SHOPIFY_DEDICATED_TOKENS[0].slice(-4)} (${SHOPIFY_DEDICATED_TOKENS.length} candidate${SHOPIFY_DEDICATED_TOKENS.length === 1 ? '' : 's'})`));
  } else {
    console.log(c.yellow(`  Shp Token: (none) — will fall back to ADMIN_TOKEN; set SHOPIFY_ADMIN_TOKEN if the shopify worker uses a distinct secret`));
  }
  console.log(c.dim(`  Proxy:     http://localhost:${PORT}`));
  console.log();
  console.log(`  ${c.green('Open in browser:')}  ${c.cyan(`http://localhost:${PORT}/__proxy`)}`);
  console.log(c.dim(`  Analytics:  http://localhost:${PORT}/cockpit`));
  console.log(c.dim(`              http://localhost:${PORT}/dashboard`));
  console.log(c.dim(`              http://localhost:${PORT}/admin`));
  console.log(c.dim(`  Marketing:  http://localhost:${PORT}/marketing/api/admin/dashboard`));
  console.log(c.dim(`              http://localhost:${PORT}/marketing/api/admin/shares`));
  console.log();
  console.log(c.dim('  Press Ctrl+C to stop\n'));

  // Auto-open browser
  if (!NO_OPEN) {
    const indexUrl = `http://localhost:${PORT}/__proxy`;
    const openCmd = process.platform === 'win32' ? `start "${indexUrl}"` :
      process.platform === 'darwin' ? `open "${indexUrl}"` :
        `xdg-open "${indexUrl}"`;
    exec(openCmd, (err) => {
      if (err) console.log(c.dim(`  (couldn't auto-open browser: ${err.message})`));
    });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(c.red(`\n  ✗ Port ${PORT} is already in use. Try: --port ${PORT + 1}\n`));
  } else {
    console.error(c.red(`\n  ✗ Server error: ${err.message}\n`));
  }
  process.exit(1);
});
