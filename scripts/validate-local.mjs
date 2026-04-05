#!/usr/bin/env node
/**
 * Local Validation Script
 * 
 * Runs against a locally-running worker (npm run dev → http://localhost:8787)
 * to validate every endpoint works end-to-end with real KV, R2, and API calls.
 * 
 * Usage:
 *   1. Start the worker:  npm run dev
 *   2. In another terminal: node scripts/validate-local.mjs
 * 
 * Options:
 *   --env-check          Only check .env variables, don't hit any endpoints
 *   --base-url=URL       Override base URL (default: http://localhost:8787)
 *   --admin-token=TOKEN  Admin token for /trigger (default: reads from .env)
 *   --skip-trigger       Skip the /trigger endpoint (avoids full pipeline run)
 *   --proxy-mode         Treat target as auth-injecting proxy (skips unauth /trigger check)
 *   --strict-health      Require /health to be fully healthy (status 200)
 *   --verbose            Print full response bodies + show configured var values
 */

const ENV_CHECK_ONLY = process.argv.includes('--env-check');
const BASE_URL = getArg('--base-url') || 'http://127.0.0.1:8787';
const SKIP_TRIGGER = process.argv.includes('--skip-trigger');
const STRICT_HEALTH = process.argv.includes('--strict-health');
const VERBOSE = process.argv.includes('--verbose');
const parsedBaseUrl = safeParseUrl(BASE_URL);
const PROXY_MODE =
  process.argv.includes('--proxy-mode') ||
  (parsedBaseUrl && parsedBaseUrl.hostname === 'localhost' && parsedBaseUrl.port === '9090');

// Load all env vars from .env for checking
const envVars = await loadKeyValueFile(new URL('../.env', import.meta.url));
const rootDevVars = await loadKeyValueFile(new URL('../.dev.vars', import.meta.url), { silent: true });
const configDevVars = await loadKeyValueFile(new URL('../config/.dev.vars', import.meta.url), {
  silent: true,
});

const ADMIN_TOKEN_CANDIDATES = uniqueNonEmpty([
  getArg('--admin-token'),
  process.env.ADMIN_TOKEN,
  rootDevVars.ADMIN_TOKEN,
  configDevVars.ADMIN_TOKEN,
  envVars.ADMIN_TOKEN,
]);
const ADMIN_TOKEN = ADMIN_TOKEN_CANDIDATES[0] || null;

// ── Colour helpers (no deps) ────────────────────────────────────────────
const c = {
  green: s => `\x1b[32m${s}\x1b[0m`,
  red: s => `\x1b[31m${s}\x1b[0m`,
  yellow: s => `\x1b[33m${s}\x1b[0m`,
  cyan: s => `\x1b[36m${s}\x1b[0m`,
  dim: s => `\x1b[2m${s}\x1b[0m`,
  bold: s => `\x1b[1m${s}\x1b[0m`,
};

// ── Test runner ─────────────────────────────────────────────────────────
const results = [];

async function test(name, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    results.push({ name, pass: true, ms });
    console.log(`  ${c.green('✓')} ${name} ${c.dim(`(${ms}ms)`)}`);
  } catch (err) {
    const ms = Date.now() - start;
    results.push({ name, pass: false, ms, error: err.message });
    console.log(`  ${c.red('✗')} ${name} ${c.dim(`(${ms}ms)`)}`);
    console.log(`    ${c.red(err.message)}`);
  }
}

async function request(path, opts = {}) {
  const { useAdminAuth = false, ...requestOptions } = opts;
  const url = `${BASE_URL}${path}`;
  const baseHeaders = {
    'Content-Type': 'application/json',
    ...(requestOptions.headers || {}),
  };

  // In proxy mode, auth is injected upstream; avoid overriding Authorization.
  if (useAdminAuth && PROXY_MODE) {
    return doRequest(url, {
      ...requestOptions,
      headers: baseHeaders,
    });
  }

  // Try available admin tokens until one is accepted.
  if (useAdminAuth && ADMIN_TOKEN_CANDIDATES.length > 0) {
    let last = null;
    for (const token of ADMIN_TOKEN_CANDIDATES) {
      const response = await doRequest(url, {
        ...requestOptions,
        headers: { ...baseHeaders, Authorization: `Bearer ${token}` },
      });
      if (response.status !== 401 && response.status !== 403) {
        return response;
      }
      last = response;
    }
    return last;
  }

  return doRequest(url, {
    ...requestOptions,
    headers: baseHeaders,
  });
}

async function doRequest(url, fetchOptions) {
  const res = await fetch(url, fetchOptions);
  let body;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('json')) {
    body = await res.json();
  } else if (ct.includes('html') || ct.includes('svg')) {
    body = await res.text();
  } else {
    body = await res.text();
  }
  if (VERBOSE) {
    console.log(
      c.dim(
        `    → ${res.status} ${typeof body === 'string' ? body.slice(0, 200) : JSON.stringify(body).slice(0, 200)}`
      )
    );
  }
  return { status: res.status, body, headers: res.headers };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// ── Tests ───────────────────────────────────────────────────────────────

console.log(`\n${c.bold('🔍 Visibility Analytics — Local Validation')}`);
console.log(`${c.dim(`   Target: ${BASE_URL}`)}\n`);
console.log(
  `${c.dim(`   Mode: ${PROXY_MODE ? 'proxy (auth-injected)' : 'direct'}${STRICT_HEALTH ? ', strict health' : ''}`)}`
);
console.log(
  `${c.dim(`   Admin token candidates: ${ADMIN_TOKEN_CANDIDATES.length > 0 ? ADMIN_TOKEN_CANDIDATES.length : 0}`)}\n`
);

// ─── 0. Environment Variable Audit ─────────────────────────────────────
console.log(c.cyan('▸ Environment Variables (.env audit)'));

const ENV_GROUPS = [
  {
    name: 'Pipeline (Core)',
    required: true,
    vars: [
      { key: 'ADMIN_TOKEN', desc: 'Auth token for /trigger endpoint', required: true },
      { key: 'AI_PROVIDER', desc: 'AI provider (openai / anthropic / azure)', required: true },
      { key: 'SITE_URL', desc: 'GSC site property (e.g. sc-domain:clodo.dev)', required: true },
      { key: 'SITE_NAME', desc: 'Site display name', required: true },
    ]
  },
  {
    name: 'AI Provider',
    required: true,
    vars: [
      { key: 'OPENAI_API_KEY', desc: 'OpenAI API key', requiredIf: () => (envVars.AI_PROVIDER || 'anthropic') === 'openai' },
      { key: 'OPENAI_MODEL', desc: 'OpenAI model (default: gpt-4-turbo-preview)', optional: true },
      { key: 'ANTHROPIC_API_KEY', desc: 'Anthropic API key', requiredIf: () => (envVars.AI_PROVIDER || 'anthropic') === 'anthropic' },
      { key: 'ANTHROPIC_MODEL', desc: 'Anthropic model (default: claude-3-5-sonnet)', optional: true },
      { key: 'AZURE_OPENAI_API_KEY', desc: 'Azure OpenAI key', requiredIf: () => envVars.AI_PROVIDER === 'azure' },
      { key: 'AZURE_OPENAI_ENDPOINT', desc: 'Azure OpenAI endpoint URL', requiredIf: () => envVars.AI_PROVIDER === 'azure' },
      { key: 'AZURE_OPENAI_DEPLOYMENT', desc: 'Azure deployment name', requiredIf: () => envVars.AI_PROVIDER === 'azure' },
    ]
  },
  {
    name: 'Google Search Console',
    required: true,
    vars: [
      { key: 'GOOGLE_SEARCH_CONSOLE_AUTH_METHOD', desc: 'Auth method (service_account / oauth)', required: true },
      { key: 'GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY', desc: 'Service account JSON', requiredIf: () => envVars.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD === 'service_account' },
      { key: 'GOOGLE_SEARCH_CONSOLE_CLIENT_ID', desc: 'OAuth client ID', requiredIf: () => (envVars.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD || 'oauth') === 'oauth' },
      { key: 'GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET', desc: 'OAuth client secret', requiredIf: () => (envVars.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD || 'oauth') === 'oauth' },
      { key: 'GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN', desc: 'OAuth refresh token', requiredIf: () => (envVars.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD || 'oauth') === 'oauth' },
    ]
  },
  {
    name: 'Cloudflare Analytics',
    required: false,
    vars: [
      { key: 'CLOUDFLARE_API_TOKEN', desc: 'Cloudflare API token', required: true },
      { key: 'CLOUDFLARE_ACCOUNT_ID', desc: 'Cloudflare account ID', required: true },
      { key: 'CLOUDFLARE_ZONE_ID', desc: 'Cloudflare zone ID', required: true },
    ]
  },
  {
    name: 'Bing Webmaster (optional)',
    required: false,
    vars: [
      { key: 'BING_WEBMASTER_API_KEY', desc: 'Bing Webmaster API key', optional: true },
    ]
  },
  {
    name: 'Notifications — Email',
    required: false,
    vars: [
      { key: 'NOTIFY_EMAIL', desc: 'Enable email (true/false)', optional: true },
      { key: 'EMAIL_PROVIDER', desc: 'Email provider (brevo/sendgrid/mailgun/resend)', requiredIf: () => envVars.NOTIFY_EMAIL === 'true' },
      { key: 'EMAIL_API_KEY', desc: 'Email provider API key', requiredIf: () => envVars.NOTIFY_EMAIL === 'true' },
      { key: 'WEBMASTER_EMAIL', desc: 'Recipient email address', requiredIf: () => envVars.NOTIFY_EMAIL === 'true' },
    ]
  },
  {
    name: 'Notifications — WhatsApp (optional)',
    required: false,
    vars: [
      { key: 'NOTIFY_WHATSAPP', desc: 'Enable WhatsApp (true/false)', optional: true },
      { key: 'WEBMASTER_WHATSAPP', desc: 'Recipient WhatsApp number', requiredIf: () => envVars.NOTIFY_WHATSAPP === 'true' },
      { key: 'TWILIO_ACCOUNT_SID', desc: 'Twilio account SID', requiredIf: () => envVars.NOTIFY_WHATSAPP === 'true' },
      { key: 'TWILIO_AUTH_TOKEN', desc: 'Twilio auth token', requiredIf: () => envVars.NOTIFY_WHATSAPP === 'true' },
      { key: 'TWILIO_WHATSAPP_NUMBER', desc: 'Twilio WhatsApp sender number', requiredIf: () => envVars.NOTIFY_WHATSAPP === 'true' },
    ]
  },
  {
    name: 'Notifications — Slack (optional)',
    required: false,
    vars: [
      { key: 'NOTIFY_SLACK', desc: 'Enable Slack (true/false)', optional: true },
      { key: 'SLACK_WEBHOOK_URL', desc: 'Slack webhook URL', requiredIf: () => envVars.NOTIFY_SLACK === 'true' },
    ]
  }
];

let envMissing = 0;
let envWarnings = 0;
let envOk = 0;

for (const group of ENV_GROUPS) {
  const issues = [];
  const oks = [];

  for (const v of group.vars) {
    const val = envVars[v.key];
    const isPlaceholder = val && (
      val.includes('your-') || val.includes('YOUR') ||
      val === 'your-email-provider-key-here' ||
      val === 'webmaster@your-site.com' ||
      val === 'whatsapp:+1234567890' ||
      val.startsWith('https://hooks.slack.com/services/YOUR')
    );
    const isEmpty = !val || val.trim() === '';
    const isMissing = isEmpty || isPlaceholder;

    // Determine if this var is required for the current config
    let isRequired = false;
    if (v.required) isRequired = true;
    else if (v.requiredIf && typeof v.requiredIf === 'function') isRequired = v.requiredIf();
    else if (v.optional) isRequired = false;

    if (isRequired && isMissing) {
      issues.push({ key: v.key, desc: v.desc, level: 'error', reason: isPlaceholder ? 'placeholder value' : 'not set' });
      envMissing++;
    } else if (!v.optional && isMissing) {
      // Not strictly required but probably should be set
    } else if (!isEmpty && !isPlaceholder) {
      oks.push(v.key);
      envOk++;
    }
  }

  // Print group summary
  if (issues.length > 0) {
    for (const issue of issues) {
      console.log(`  ${c.red('✗')} ${c.bold(issue.key)} — ${issue.desc} ${c.red(`(${issue.reason})`)}`);
    }
  }
  if (oks.length > 0 && VERBOSE) {
    for (const key of oks) {
      const maskedVal = envVars[key].length > 8 ? envVars[key].slice(0, 4) + '••••' + envVars[key].slice(-4) : '••••';
      console.log(`  ${c.green('✓')} ${key} ${c.dim(`= ${maskedVal}`)}`);
    }
  } else if (oks.length > 0) {
    console.log(`  ${c.green('✓')} ${group.name} — ${oks.length} key${oks.length > 1 ? 's' : ''} configured`);
  }
}

// Summary line
if (envMissing > 0) {
  console.log(`\n  ${c.red(`⚠ ${envMissing} required variable${envMissing > 1 ? 's' : ''} missing or placeholder — pipeline will fail`)}`);
} else {
  console.log(`\n  ${c.green(`✓ All required variables set (${envOk} configured)`)}`);
}

console.log(c.cyan('\n▸ Worker Runtime Secrets (.dev.vars audit)'));
if (PROXY_MODE) {
  console.log(c.yellow('  ⊘ Skipping local worker secret audit in proxy mode'));
} else {
  await test('Required worker secrets are configured', async () => {
    const missing = [];
    if (!pickNonEmpty(rootDevVars.ENCRYPTION_KEY, configDevVars.ENCRYPTION_KEY)) {
      missing.push('ENCRYPTION_KEY');
    }
    if (!pickNonEmpty(rootDevVars.ADMIN_TOKEN, configDevVars.ADMIN_TOKEN)) {
      missing.push('ADMIN_TOKEN');
    }
    assert(
      missing.length === 0,
      `Missing ${missing.join(', ')} in .dev.vars or config/.dev.vars (required for local worker startup/auth)`
    );
  });
}

if (ENV_CHECK_ONLY) {
  console.log('');
  process.exit(envMissing > 0 ? 1 : results.some((r) => !r.pass) ? 1 : 0);
}

// ─── 1. Connectivity & Health ───────────────────────────────────────────
console.log(c.cyan('▸ Health & Connectivity'));

await test('GET / serves landing page or health payload', async () => {
  const { status, body, headers } = await request('/');
  assert(status === 200, `Expected 200, got ${status}`);

  if (typeof body === 'object' && body !== null) {
    assert(
      body.status === 'healthy' || body.status === 'unhealthy',
      `Expected health payload, got ${JSON.stringify(body).slice(0, 200)}`
    );
    assert(body.service === 'visibility-analytics', `Wrong service name: ${body.service}`);
    return;
  }

  const contentType = headers.get('content-type') || '';
  assert(
    contentType.includes('html') || (typeof body === 'string' && body.includes('<')),
    `Expected HTML response, got content-type=${contentType}`
  );
});

await test('GET /health returns valid health payload', async () => {
  const { status, body } = await request('/health');
  assert(typeof body === 'object' && body !== null, `Expected JSON object, got ${typeof body}`);
  assert(body.service === 'visibility-analytics', `Wrong service name: ${body.service}`);

  const checks = Array.isArray(body.checks) ? body.checks : [];
  const statuses = checks.map((check) => check.status);
  const hardFailures = statuses.filter(
    (s) => s !== 'healthy' && s !== 'not_configured' && s !== 'degraded'
  );

  if (STRICT_HEALTH) {
    assert(status === 200, `Expected 200 in strict mode, got ${status}`);
    assert(body.status === 'healthy', `Expected healthy in strict mode, got ${body.status}`);
    assert(statuses.every((s) => s === 'healthy' || s === 'not_configured'), `Health checks degraded: ${statuses.join(', ')}`);
    return;
  }

  assert(status === 200 || status === 503, `Expected 200 or 503, got ${status}`);
  assert(
    body.status === 'healthy' || body.status === 'unhealthy',
    `Expected health status field, got ${body.status}`
  );
  assert(hardFailures.length === 0, `Unexpected hard health failures: ${hardFailures.join(', ')}`);
  if (status === 503 && statuses.includes('degraded')) {
    console.log(c.yellow('    ⊘ /health is degraded (non-fatal in non-strict mode)'));
  }
});

await test('GET /nonexistent returns 404', async () => {
  const { status } = await request('/nonexistent');
  assert(status === 404, `Expected 404, got ${status}`);
});

// ─── 2. Auth & Trigger ─────────────────────────────────────────────────
console.log(c.cyan('\n▸ Authentication & Trigger'));

if (PROXY_MODE) {
  console.log(c.yellow('  ⊘ Skipping unauth /trigger check (proxy may inject auth token)'));
} else {
  await test('POST /trigger without auth returns 401', async () => {
    const { status } = await request('/trigger', { method: 'POST' });
    assert(status === 401, `Expected 401, got ${status}`);
  });
}

await test('POST /trigger with bad token returns 401', async () => {
  const { status } = await request('/trigger', {
    method: 'POST',
    headers: { Authorization: 'Bearer totally-wrong-token' }
  });
  assert(status === 401, `Expected 401, got ${status}`);
});

if (!SKIP_TRIGGER && ADMIN_TOKEN) {
  await test('POST /trigger with valid admin token runs pipeline', async () => {
    const { status, body } = await request('/trigger', {
      method: 'POST',
      useAdminAuth: true,
    });
    assert(status === 200, `Expected 200, got ${status}: ${JSON.stringify(body)}`);
    assert(body.success === true, `Expected success, got: ${JSON.stringify(body)}`);
  });
} else {
  console.log(c.yellow(`  ⊘ Skipping /trigger (${!ADMIN_TOKEN ? 'no ADMIN_TOKEN' : '--skip-trigger'})`));
}

// ─── 3. Analytics Data API ──────────────────────────────────────────────
console.log(c.cyan('\n▸ Analytics Data API'));

await test('GET /api/analytics/overview returns data', async () => {
  const { status, body } = await request('/api/analytics/overview', { useAdminAuth: true });
  assert(status === 200, `Expected 200, got ${status}`);
  assert(typeof body === 'object', 'Expected JSON object');
  // After first trigger, should have consolidatedData; before, empty is fine
});

// ─── 4. Action Tracking ────────────────────────────────────────────────
console.log(c.cyan('\n▸ Action Tracking'));

await test('GET /api/actions/recommendations returns array', async () => {
  const { status, body } = await request('/api/actions/recommendations', { useAdminAuth: true });
  assert(status === 200, `Expected 200, got ${status}`);
  assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
});

// Test action lifecycle (only if recommendations exist)
let testRecId = null;
try {
  const { body } = await request('/api/actions/recommendations', { useAdminAuth: true });
  const recs = body.recommendations || [];
  if (recs.length > 0) {
    testRecId = recs[0].id || recs[0].recId;
  }
} catch { /* no recommendations yet — OK */ }

if (testRecId) {
  await test(`POST /api/actions/view/${testRecId}`, async () => {
    const { status, body } = await request(`/api/actions/view/${testRecId}`, {
      method: 'POST',
      useAdminAuth: true,
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
  });

  await test(`POST /api/actions/act/${testRecId}`, async () => {
    const { status, body } = await request(`/api/actions/act/${testRecId}`, {
      method: 'POST',
      useAdminAuth: true,
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
  });
} else {
  console.log(c.yellow('  ⊘ Skipping action lifecycle tests (no recommendations yet — run /trigger first)'));
}

// ─── 5. Feedback & Learning Loop (Phase 5) ─────────────────────────────
console.log(c.cyan('\n▸ Feedback & Learning Loop (Phase 5)'));

await test('GET /api/feedback/effectiveness returns summary', async () => {
  const { status, body } = await request('/api/feedback/effectiveness', { useAdminAuth: true });
  assert(status === 200, `Expected 200, got ${status}`);
  assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
});

await test('GET /api/feedback/quality returns scores', async () => {
  const { status, body } = await request('/api/feedback/quality', { useAdminAuth: true });
  assert(status === 200, `Expected 200, got ${status}`);
  assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
});

await test('GET /api/feedback/anomalies returns data', async () => {
  const { status, body } = await request('/api/feedback/anomalies', { useAdminAuth: true });
  assert(status === 200, `Expected 200, got ${status}`);
  assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
});

await test('GET /api/feedback/learning-memory returns memory state', async () => {
  const { status, body } = await request('/api/feedback/learning-memory', {
    useAdminAuth: true,
  });
  assert(status === 200, `Expected 200, got ${status}`);
  assert(body.success === true, `Expected success: ${JSON.stringify(body)}`);
  assert(typeof body.hasMemory === 'boolean', `Expected hasMemory boolean, got ${typeof body.hasMemory}`);
});

// ─── 6. Dashboard ──────────────────────────────────────────────────────
console.log(c.cyan('\n▸ Dashboard (Phase 4)'));

await test('GET /dashboard returns HTML page', async () => {
  const { status, body, headers } = await request('/dashboard', { useAdminAuth: true });
  assert(status === 200, `Expected 200, got ${status}`);
  const ct = headers.get('content-type') || '';
  assert(ct.includes('html'), `Expected HTML content-type, got ${ct}`);
  assert(typeof body === 'string' && body.includes('<'), 'Expected HTML content');
});

// ─── 7. End-to-End Pipeline Verification ────────────────────────────────
// Only meaningful AFTER /trigger has run at least once
if (!SKIP_TRIGGER && ADMIN_TOKEN) {
  console.log(c.cyan('\n▸ Post-Pipeline Verification'));

  await test('Analytics overview has consolidated data after trigger', async () => {
    const { status, body } = await request('/api/analytics/overview', { useAdminAuth: true });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(
      body?.data || body?.consolidatedData || body?.summary,
      'Expected analytics data present after pipeline run'
    );
  });

  await test('Recommendations exist after trigger', async () => {
    const { status, body } = await request('/api/actions/recommendations', { useAdminAuth: true });
    assert(status === 200, `Expected 200, got ${status}`);
    const recs = body.recommendations || [];
    assert(recs.length > 0, `Expected at least 1 recommendation, got ${recs.length}`);
    console.log(c.dim(`    → ${recs.length} recommendations generated`));
  });

  await test('Feedback effectiveness returns data after trigger', async () => {
    const { status, body } = await request('/api/feedback/effectiveness', { useAdminAuth: true });
    assert(status === 200, `Expected 200, got ${status}`);
  });
}

// ─── Summary ────────────────────────────────────────────────────────────
console.log('\n' + c.bold('─'.repeat(60)));
const passed = results.filter(r => r.pass).length;
const failed = results.filter(r => !r.pass).length;
const totalMs = results.reduce((sum, r) => sum + r.ms, 0);

if (failed === 0) {
  console.log(c.green(`\n✅ All ${passed} checks passed (${totalMs}ms total)\n`));
} else {
  console.log(c.red(`\n❌ ${failed} of ${passed + failed} checks failed:\n`));
  for (const r of results.filter(r => !r.pass)) {
    console.log(`   ${c.red('•')} ${r.name}: ${r.error}`);
  }
  console.log('');
}

process.exit(failed > 0 ? 1 : 0);

// ── Utility functions ───────────────────────────────────────────────────

function getArg(prefix) {
  const arg = process.argv.find(a => a.startsWith(prefix + '='));
  return arg ? arg.split('=').slice(1).join('=') : null;
}

async function loadKeyValueFile(fileUrl, opts = {}) {
  const { silent = false } = opts;
  try {
    const { readFile } = await import('node:fs/promises');
    const content = await readFile(fileUrl, 'utf-8');
    const vars = {};
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let value = trimmed.slice(eqIdx + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      vars[key] = value;
    }
    return vars;
  } catch (err) {
    if (!silent) {
      console.log(`  ${c ? c.yellow('⚠') : '⚠'} Could not read ${fileUrl.pathname}: ${err.message}`);
    }
    return {};
  }
}

function uniqueNonEmpty(values) {
  return [...new Set((values || []).filter((v) => typeof v === 'string' && v.trim() !== ''))];
}

function pickNonEmpty(...values) {
  const match = values.find((v) => typeof v === 'string' && v.trim() !== '');
  return match || null;
}

function safeParseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
