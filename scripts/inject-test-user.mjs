#!/usr/bin/env node
import { execSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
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
if (!EMAIL) {
  console.error('Usage: EMAIL=you@example.com node scripts/inject-test-user.mjs');
  console.error('  or:  node scripts/inject-test-user.mjs --email you@example.com');
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(EMAIL)) {
  console.error(`Invalid email: "${EMAIL}"`);
  process.exit(1);
}

function run(cmd) {
  console.log(`$ ${cmd}`);
  return execSync(cmd, { stdio: 'pipe', encoding: 'utf8' }).toString();
}

function safeJson(v) {
  return JSON.stringify(v).replace(/'/g, "\\'");
}

/**
 * Write a JSON value to KV via a temp file — avoids PowerShell/cmd
 * stripping double-quotes from inline JSON arguments.
 */
function kvPut(nsId, key, value, remote) {
  const tmpFile = path.resolve(os.tmpdir(), `kv-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(value));
  try {
    run(`npx wrangler kv key put --namespace-id ${nsId} "${key}" --path "${tmpFile}"${remote}`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { }
  }
}

function kvPutRaw(nsId, key, value, remote) {
  const tmpFile = path.resolve(os.tmpdir(), `kv-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(tmpFile, String(value), 'utf8');
  try {
    run(`npx wrangler kv key put --namespace-id ${nsId} "${key}" --path "${tmpFile}"${remote}`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { }
  }
}

function parseWranglerToml() {
  const cfg = path.resolve('config', 'wrangler.toml');
  if (!fs.existsSync(cfg)) return {};
  const txt = fs.readFileSync(cfg, 'utf8');
  const map = {};
  const re = /\[\[kv_namespaces\]\][\s\S]*?binding\s*=\s*"([^"]+)"[\s\S]*?id\s*=\s*"([0-9a-fA-F-]+)"/g;
  let m;
  while ((m = re.exec(txt))) {
    map[m[1]] = m[2];
  }
  return map;
}

(async function main() {
  const kvMap = parseWranglerToml();
  const analyticsNsId = kvMap['KV_ANALYTICS'];
  const sessionsNsId = kvMap['KV_SESSIONS'] || analyticsNsId;

  if (!analyticsNsId) {
    console.error('Cannot find KV_ANALYTICS namespace id in config/wrangler.toml');
    process.exit(1);
  }
  if (!sessionsNsId) {
    console.error('Cannot find KV_SESSIONS/KV_ANALYTICS namespace id in config/wrangler.toml');
    process.exit(1);
  }

  // Always write to remote KV (production)
  const remote = ' --remote';

  let sessionId = crypto.randomUUID();
  const now = Date.now();
  const sessionVal = { email: EMAIL, connectedAt: now };
  const tokensVal = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    token_type: 'Bearer',
    expiry_date: now + 3600 * 1000
  };
  const prospectVal = {
    email: EMAIL,
    connectionCount: 1,
    firstConnectedAt: new Date(now).toISOString(),
    lastConnectedAt: new Date(now).toISOString()
  };
  const journeyVal = [
    { email: EMAIL, event: 'oauth_completed', timestamp: new Date(now).toISOString() },
    { email: EMAIL, event: 'cockpit_loaded', timestamp: new Date(now + 30000).toISOString() }
  ];

  // Build realistic cached consolidated data so the cockpit renders charts
  // via the cache fast-path (bypasses OAuth token validation entirely).
  // computeKPITrend() reads gsc.dailyTotals → produces kpiTrend.days for chart SVGs.
  const SITE_URL = process.env.SITE_URL || 'https://clodo.dev';
  const dailyTotals = [];
  for (let i = 89; i >= 0; i--) {
    const d = new Date(now - i * 86400000);
    const dateStr = d.toISOString().split('T')[0];
    // Synthetic but plausible daily traffic (slight upward trend + noise)
    const base = 40 + Math.round((90 - i) * 0.5);
    const clicks = base + Math.round(Math.sin(i * 0.7) * 10);
    const impressions = clicks * (8 + Math.round(Math.sin(i * 0.3) * 3));
    dailyTotals.push({
      date: dateStr,
      clicks: Math.max(1, clicks),
      impressions: Math.max(10, impressions),
      ctr: impressions > 0 ? +(clicks / impressions * 100).toFixed(2) : 0,
      position: +(12 - (90 - i) * 0.03 + Math.sin(i) * 2).toFixed(1)
    });
  }
  const consolidatedCacheVal = {
    cachedAt: now,
    siteUrl: SITE_URL,
    days: 90,
    data: {
      timestamp: new Date(now).toISOString(),
      period: {
        start: dailyTotals[0].date,
        end: dailyTotals[dailyTotals.length - 1].date,
      },
      summary: {
        totalClicks: dailyTotals.reduce((s, d) => s + d.clicks, 0),
        totalImpressions: dailyTotals.reduce((s, d) => s + d.impressions, 0),
        avgCTR: 0.05,
        avgPosition: 11.5,
        totalQueries: 150,
        totalPages: 30,
      },
      gsc: {
        dailyTotals,
        queries: [
          { query: 'test query 1', clicks: 120, impressions: 3200, ctr: 3.75, position: 8.2 },
          { query: 'test query 2', clicks: 85, impressions: 2100, ctr: 4.05, position: 12.1 },
          { query: 'test query 3', clicks: 40, impressions: 1800, ctr: 2.22, position: 18.5 },
        ],
        pages: [
          { page: `${SITE_URL}/`, clicks: 200, impressions: 5000, ctr: 4.0, position: 6.3 },
          { page: `${SITE_URL}/blog`, clicks: 45, impressions: 1500, ctr: 3.0, position: 14.2 },
        ],
        queryPageMap: [],
        queryCountryMap: [],
        queryDeviceMap: [],
        queryDateSeries: [],
        pageCountryMap: [],
        pageDeviceMap: [],
        pageDateSeries: [],
        searchAppearance: [],
        errors: [],
      },
      dailyTrends: [],
      deviceBreakdown: null,
      geoBreakdown: null,
      queryPageMapping: null,
      metadata: {
        extractedAt: new Date(now).toISOString(),
        dataAgeInHours: 0,
        sourceCount: 1,
        dateRange: `${dailyTotals[0].date} → ${dailyTotals[dailyTotals.length - 1].date}`,
      },
    },
  };

  try {
    // Put a bootstrap session in runtime session namespace first (fallback).
    kvPut(sessionsNsId, `session:${sessionId}`, sessionVal, remote);
    // Keep legacy copy in analytics namespace for compatibility tools.
    if (analyticsNsId !== sessionsNsId) {
      kvPut(analyticsNsId, `session:${sessionId}`, sessionVal, remote);
    }

    // Put tokens
    kvPut(analyticsNsId, `user:${EMAIL}:oauth:gsc:tokens`, tokensVal, remote);

    // Create remember-me token so runtime /my/quick-login can mint the session
    // using the worker's own session creation logic.
    const rememberId = crypto.randomUUID();
    kvPutRaw(sessionsNsId, `remember:${rememberId}`, EMAIL, remote);
    if (analyticsNsId !== sessionsNsId) {
      kvPutRaw(analyticsNsId, `remember:${rememberId}`, EMAIL, remote);
    }

    // Put prospect object
    kvPut(analyticsNsId, `prospect:${EMAIL}`, prospectVal, remote);

    // Update prospects:all (safe get-append)
    let current = '';
    try {
      current = run(`npx wrangler kv key get --namespace-id ${analyticsNsId} prospects:all${remote}`);
    } catch (e) {
      current = '';
    }
    let arr = [];
    try { arr = JSON.parse(current); } catch { arr = [] }
    if (!arr.includes(EMAIL)) arr.push(EMAIL);
    kvPut(analyticsNsId, 'prospects:all', arr, remote);

    // Write journey per-user and global recent
    kvPut(analyticsNsId, `journey:${EMAIL}`, journeyVal, remote);

    let recent = [];
    try { recent = JSON.parse(run(`npx wrangler kv key get --namespace-id ${analyticsNsId} journey:all:recent${remote}`)); } catch { recent = []; }
    recent = (Array.isArray(recent) ? recent : []).slice(-199);
    recent.push(...journeyVal);
    kvPut(analyticsNsId, 'journey:all:recent', recent, remote);

    // Write cached consolidated data so /my renders charts via cache fast-path
    // (bypasses OAuth token validation — tokens are encrypted and can't be faked)
    kvPut(analyticsNsId, `user:${EMAIL}:latest-consolidated`, consolidatedCacheVal, remote);
    kvPutRaw(analyticsNsId, `user:${EMAIL}:selected-site`, SITE_URL, remote);
    kvPut(
      analyticsNsId,
      `user:${EMAIL}:available-sites`,
      [
        {
          siteUrl: SITE_URL,
          domain: SITE_URL.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/$/, ''),
          permissionLevel: 'siteOwner',
        },
      ],
      remote
    );
    console.log('✓ Cached consolidated data injected (90 days of dailyTotals)');

    // Optionally insert a platform_api_usage row into D1 if requested
    const addCosts = process.env.ADD_PLATFORM_COSTS === '1' || process.env.ADD_PLATFORM_COSTS === 'true';
    if (addCosts) {
      const dbName = 'visibility-analytics-db';
      const id = crypto.randomUUID();
      const created = Math.floor(Date.now() / 1000);
      const sql = `INSERT INTO platform_api_usage (id, user_id, api_type, provider, tokens_used, cost_estimate_usd, context, created_at) VALUES ('${id}', '${EMAIL}', 'pagespeed', 'pagespeed', 3, 0.12, 'initial-connect', ${created});`;
      const tmp = 'tmp_insert_platform_usage.sql';
      fs.writeFileSync(tmp, sql);
      run(`npx wrangler d1 execute ${dbName} --file ${tmp} --remote`);
      fs.unlinkSync(tmp);
      console.log('Inserted platform_api_usage row for', EMAIL);
    }

    // Prefer runtime-issued session id (authoritative).
    try {
      const quickResp = await fetch('https://visibility.clodo.dev/my/quick-login', {
        method: 'POST',
        headers: {
          Cookie: `__remember=${rememberId}`,
          Accept: 'application/json',
        },
      });
      const quickSetCookies =
        typeof quickResp.headers.getSetCookie === 'function'
          ? quickResp.headers.getSetCookie()
          : [quickResp.headers.get('set-cookie')].filter(Boolean);
      const quickSetCookie = quickSetCookies.join('; ');
      const runtimeMatch = quickSetCookie.match(/__session=([0-9a-f-]{36})/i);
      if (!quickResp.ok) {
        console.warn('⚠ Runtime quick-login failed with status', quickResp.status);
      } else if (runtimeMatch) {
        sessionId = runtimeMatch[1];
        console.log('✓ Runtime quick-login minted session id:', sessionId);
      } else {
        console.log(
          '✓ Runtime quick-login succeeded (Set-Cookie not readable in this Node runtime); using injected session id'
        );
      }
    } catch (e) {
      console.warn('⚠ Runtime quick-login check failed; using injected session id:', e.message);
    }

    console.log('\nInjection complete. Test session id:', sessionId);
    console.log('Use this cookie in your browser requests:');
    console.log(`__session=${sessionId}`);

    // Quick validation: hit /my with Cookie header
    const fetchCmd = `node -e "(async()=>{const r=await fetch('https://visibility.clodo.dev/my',{ headers:{ Cookie: '__session=${sessionId}' } });console.log('status',r.status);console.log((await r.text()).slice(0,200));})()"`;
    console.log('\nRunning quick remote validation (GET /my)');
    console.log(run(fetchCmd));

    console.log('Done');
  } catch (err) {
    console.error('Error during injection:', err.message);
    process.exit(1);
  }
})();
