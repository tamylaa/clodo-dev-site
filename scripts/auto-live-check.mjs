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

const BASE = process.env.BASE_URL || 'https://visibility.clodo.dev';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const DO_MIGRATE = process.env.MIGRATE === '1' || process.env.MIGRATE === 'true';
const DO_DEPLOY = process.env.DEPLOY === '1' || process.env.DEPLOY === 'true';

function run(cmd, opts = {}) {
  console.log(`$ ${cmd}`);
  return execSync(cmd, { stdio: opts.stdio ?? 'pipe', encoding: 'utf8' }).toString();
}

async function httpFetch(path, opts = {}) {
  const url = path.startsWith('http') ? path : `${BASE}${path}`;
  const headers = opts.headers || {};
  const init = { method: opts.method || 'GET', headers };
  if (opts.body) init.body = opts.body;
  const res = await fetch(url, init);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) {}
  return { status: res.status, headers: Object.fromEntries(res.headers), text, json };
}

async function main() {
  const results = { timestamp: new Date().toISOString(), base: BASE, checks: [] };

  try {
    if (DO_MIGRATE) {
      results.checks.push({ name: 'd1:migrate', status: 'running' });
      run('npx wrangler d1 execute visibility-analytics-db --file=migrations/0002_platform_api_usage.sql --remote', { stdio: 'inherit' });
      results.checks[results.checks.length - 1].status = 'ok';
    } else {
      results.checks.push({ name: 'd1:migrate', status: 'skipped' });
    }
  } catch (err) {
    results.checks.push({ name: 'd1:migrate', status: 'error', error: String(err) });
  }

  try {
    if (DO_DEPLOY) {
      results.checks.push({ name: 'deploy', status: 'running' });
      run('npx wrangler deploy', { stdio: 'inherit' });
      results.checks[results.checks.length - 1].status = 'ok';
    } else {
      results.checks.push({ name: 'deploy', status: 'skipped' });
    }
  } catch (err) {
    results.checks.push({ name: 'deploy', status: 'error', error: String(err) });
  }

  try {
    const h = await httpFetch('/health');
    results.checks.push({ name: 'health', status: h.status === 200 ? 'ok' : 'fail', code: h.status, body: h.json ?? h.text });
  } catch (err) {
    results.checks.push({ name: 'health', status: 'error', error: String(err) });
  }

  try {
    const adminHeaders = ADMIN_TOKEN ? { Authorization: `Bearer ${ADMIN_TOKEN}` } : {};
    const a = await httpFetch('/admin/users?format=json', { headers: adminHeaders });
    results.checks.push({ name: 'admin_users_json', status: a.status === 200 ? 'ok' : 'fail', code: a.status, body: a.json ?? a.text });
  } catch (err) {
    results.checks.push({ name: 'admin_users_json', status: 'error', error: String(err) });
  }

  try {
    const cockpit = await httpFetch('/my');
    results.checks.push({ name: 'my_page', status: cockpit.status === 200 ? 'ok' : 'fail', code: cockpit.status });
  } catch (err) {
    results.checks.push({ name: 'my_page', status: 'error', error: String(err) });
  }

  try {
    const api = await httpFetch('/api/my/cockpit-data');
    results.checks.push({ name: 'cockpit_data_api_auth', expected: 401, status: api.status === 401 ? 'ok' : 'fail', code: api.status, body: api.json ?? api.text });
  } catch (err) {
    results.checks.push({ name: 'cockpit_data_api_auth', status: 'error', error: String(err) });
  }

  // Non-destructive checks done.
  const out = 'live-check-results.' + Date.now() + '.json';
  fs.writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`Results written to ${out}`);
  console.log('Summary:');
  results.checks.forEach(c => console.log(` - ${c.name}: ${c.status}${c.code ? ` (code ${c.code})` : ''}`));
}

main().catch(err => { console.error(err); process.exit(1); });
