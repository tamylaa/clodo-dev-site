#!/usr/bin/env node
import { execSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const EMAIL = process.env.EMAIL || process.argv[2];
if (!EMAIL) {
  console.error('Usage: EMAIL=you@example.com node scripts/inject-test-user.mjs');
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
    try { fs.unlinkSync(tmpFile); } catch {}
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

(async function main(){
  const kvMap = parseWranglerToml();
  const nsId = kvMap['KV_ANALYTICS'];
  if (!nsId) {
    console.error('Cannot find KV_ANALYTICS namespace id in config/wrangler.toml');
    process.exit(1);
  }

  // Always write to remote KV (production)
  const remote = ' --remote';

  const sessionId = crypto.randomUUID();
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

  try {
    // Put session
    kvPut(nsId, `session:${sessionId}`, sessionVal, remote);

    // Put tokens
    kvPut(nsId, `user:${EMAIL}:oauth:gsc:tokens`, tokensVal, remote);

    // Put prospect object
    kvPut(nsId, `prospect:${EMAIL}`, prospectVal, remote);

    // Update prospects:all (safe get-append)
    let current = '';
    try {
      current = run(`npx wrangler kv key get --namespace-id ${nsId} prospects:all${remote}`);
    } catch (e) {
      current = '';
    }
    let arr = [];
    try { arr = JSON.parse(current); } catch { arr = [] }
    if (!arr.includes(EMAIL)) arr.push(EMAIL);
    kvPut(nsId, 'prospects:all', arr, remote);

    // Write journey per-user and global recent
    kvPut(nsId, `journey:${EMAIL}`, journeyVal, remote);

    let recent = [];
    try { recent = JSON.parse(run(`npx wrangler kv key get --namespace-id ${nsId} journey:all:recent${remote}`)); } catch { recent = []; }
    recent = (Array.isArray(recent) ? recent : []).slice(-199);
    recent.push(...journeyVal);
    kvPut(nsId, 'journey:all:recent', recent, remote);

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
