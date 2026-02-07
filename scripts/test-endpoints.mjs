#!/usr/bin/env node
/**
 * Simple HTTP endpoint tester for the local worker.
 * Usage: node scripts/test-endpoints.mjs [BASE_URL]
 * Defaults to http://127.0.0.1:8787
 */

const BASE = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:8787';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || null;

async function check(path, options = {}) {
  const url = `${BASE}${path}`;
  try {
    const res = await fetch(url, options);
    const ct = res.headers.get('content-type') || '';
    let body = '';
    if (ct.includes('application/json')) body = await res.json();
    else body = await res.text();
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

function short(obj) {
  if (obj === undefined) return '';
  if (typeof obj === 'string') return obj.slice(0, 200);
  try { return JSON.stringify(obj).slice(0, 500); } catch { return String(obj); }
}

(async function main() {
  console.log(`Testing endpoints at ${BASE}`);

  const tests = [
    { path: '/health', method: 'GET' },
    { path: '/', method: 'GET' },
    { path: '/dashboard', method: 'GET' },
    { path: '/api/actions/recommendations', method: 'GET' },
    { path: '/api/actions/impact', method: 'GET' }
  ];

  let exitCode = 0;

  for (const t of tests) {
    process.stdout.write(`${t.method} ${t.path} ... `);
    const result = await check(t.path, { method: t.method });
    if (!result.ok) {
      console.log(`FAILED (status=${result.status})`);
      if (result.error) console.log('  error:', result.error);
      exitCode = 2;
    } else {
      console.log(`OK (status=${result.status})`);
      console.log('  body:', short(result.body));
    }
  }

  // Optional: test manual trigger if ADMIN_TOKEN is set
  if (ADMIN_TOKEN) {
    console.log('\nTesting POST /trigger with ADMIN_TOKEN');
    const r = await check('/trigger', {
      method: 'POST', headers: { 'Authorization': `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteUrl: 'https://example.com' })
    });
    if (!r.ok) {
      console.log(`  Trigger FAILED (status=${r.status})`, r.error || '');
      exitCode = 3;
    } else {
      console.log(`  Trigger OK (status=${r.status})`, short(r.body));
    }
  }

  process.exit(exitCode);
})();
