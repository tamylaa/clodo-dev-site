#!/usr/bin/env node
/**
 * Admin Browser Proxy — View production admin pages in your browser
 *
 * Problem: Browsers can't send Authorization: Bearer headers on URL navigation.
 * Solution: This script runs a local proxy (http://localhost:9090) that forwards
 * every request to the production worker with the ADMIN_TOKEN injected.
 *
 * Usage:
 *   $env:ADMIN_TOKEN = "your-token"
 *   node scripts/admin-browser-proxy.mjs                     # opens browser automatically
 *   node scripts/admin-browser-proxy.mjs --no-open           # don't auto-open browser
 *   node scripts/admin-browser-proxy.mjs --port 3333         # custom local port
 *   node scripts/admin-browser-proxy.mjs --target https://x  # custom target
 *
 * Then browse:
 *   http://localhost:9090/            → production / (admin cockpit)
 *   http://localhost:9090/cockpit     → production /cockpit
 *   http://localhost:9090/dashboard   → production /dashboard
 *   http://localhost:9090/admin       → production /admin
 *   http://localhost:9090/my          → production /my (user auth gate)
 *   ...any path works — it's a full transparent proxy
 *
 * Environment:
 *   ADMIN_TOKEN  — Required. The Bearer token for admin access.
 */

import http from 'node:http';
import { exec } from 'node:child_process';

// ── CLI ──────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const param = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };

const PROD_URL = 'https://visibility-analytics.wetechfounders.workers.dev';
const TARGET = param('target') || process.env.BASE_URL || PROD_URL;
const PORT = parseInt(param('port') || '9090', 10);
const TOKEN = process.env.ADMIN_TOKEN || param('token') || null;
const NO_OPEN = flag('no-open');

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
  process.exit(1);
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
  <p class="subtitle">Proxying to <strong>${TARGET}</strong> with Bearer token auth injected</p>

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

  <div class="footer">
    Proxy PID: ${process.pid} · Press Ctrl+C to stop · Token: ***${TOKEN.slice(-4)}
  </div>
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

  // Build target URL
  const targetUrl = `${TARGET}${req.url}`;

  // Forward headers, inject Bearer token
  const forwardHeaders = {};
  for (const [key, val] of Object.entries(req.headers)) {
    // Skip hop-by-hop headers and host (we'll set the target host)
    if (['host', 'connection', 'keep-alive', 'transfer-encoding'].includes(key)) continue;
    forwardHeaders[key] = val;
  }
  forwardHeaders['Authorization'] = `Bearer ${TOKEN}`;

  // Also set Origin/Referer to match target so isAuthorizedAPIRequest passes
  forwardHeaders['Origin'] = TARGET;
  forwardHeaders['Referer'] = `${TARGET}/dashboard`;

  try {
    // Collect request body if present
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = Buffer.concat(chunks);
    }

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body,
      redirect: 'manual',  // Don't follow redirects — let browser handle them
    });

    const ms = Date.now() - startMs;
    const status = response.status;
    const icon = status < 400 ? '→' : '✗';
    const color = status < 400 ? c.green : status < 500 ? c.yellow : c.red;
    console.log(`  ${icon} ${req.method} ${req.url}  ${color(status)}  ${c.dim(`${ms}ms`)}`);

    // Rewrite Location headers to point back to proxy
    const responseHeaders = {};
    for (const [key, val] of response.headers.entries()) {
      if (key === 'location' && val.startsWith(TARGET)) {
        // Rewrite absolute redirects to go through the proxy
        responseHeaders[key] = val.replace(TARGET, `http://localhost:${PORT}`);
      } else if (key === 'set-cookie') {
        // Rewrite Secure flag for localhost and strip Domain
        responseHeaders[key] = val
          .replace(/;\s*Secure/gi, '')
          .replace(/;\s*Domain=[^;]*/gi, '');
      } else {
        responseHeaders[key] = val;
      }
    }

    // Remove content-encoding since we're passing through the raw body
    delete responseHeaders['content-encoding'];

    const responseBody = Buffer.from(await response.arrayBuffer());

    // For HTML responses, rewrite absolute URLs to go through the proxy
    const ct = responseHeaders['content-type'] || '';
    if (ct.includes('text/html')) {
      let html = responseBody.toString('utf-8');
      // Rewrite absolute links to the target to go through the proxy
      html = html.replaceAll(TARGET, `http://localhost:${PORT}`);
      res.writeHead(status, responseHeaders);
      res.end(html);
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
  console.log(c.dim(`  Target:  ${TARGET}`));
  console.log(c.dim(`  Token:   ***${TOKEN.slice(-4)}`));
  console.log(c.dim(`  Proxy:   http://localhost:${PORT}`));
  console.log();
  console.log(`  ${c.green('Open in browser:')}  ${c.cyan(`http://localhost:${PORT}/__proxy`)}`);
  console.log(c.dim(`  Or go directly:  http://localhost:${PORT}/cockpit`));
  console.log(c.dim(`                   http://localhost:${PORT}/dashboard`));
  console.log(c.dim(`                   http://localhost:${PORT}/admin`));
  console.log(c.dim(`                   http://localhost:${PORT}/my`));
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
