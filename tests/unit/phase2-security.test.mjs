import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Phase 2 Security Tests — CORS origin fix, admin route guards,
 * apikey-connect CSRF/rate-limit, error sanitization, migration admin routes.
 *
 * Exercises the fetch handler directly (integration-level).
 */

let workerModule;

// ── Mocks ────────────────────────────────────────────────────────────

vi.mock('../../src/workers/routes/api-routes.mjs', () => ({
  handleActionRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleFeedbackRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleAnalyticsAPI: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleAIRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  loadLatestAnalyticsData: vi.fn(async () => ({})),
}));

vi.mock('../../src/workers/routes/admin-routes.mjs', () => ({
  handleDataManagementRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleTestRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleLegacyDashboard: vi.fn(async () => new Response('ok', { status: 200 })),
}));

vi.mock('../../src/api/dashboard-actions.mjs', () => ({
  handleDashboardActions: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
}));

vi.mock('../../src/ai/analytics-orchestrator.mjs', () => ({
  createAnalyticsOrchestrator: vi.fn(() => ({ executeWorkflow: vi.fn() })),
}));

vi.mock('../../src/ai/feature-flags.mjs', () => ({
  createAnalyticsFeatureFlags: vi.fn(() => ({})),
}));

vi.mock('../../src/ai/config-manager.mjs', () => ({
  createAnalyticsConfigManager: vi.fn(() => ({})),
}));

vi.mock('../../src/notifications/index.js', () => ({
  parseContactsFromEnv: vi.fn(() => ({})),
}));

vi.mock('../../src/ai/action-tracker.mjs', () => ({
  createActionTracker: vi.fn(() => ({ updateRecommendationStatus: vi.fn() })),
}));

vi.mock('@tamyla/clodo-framework', () => ({
  createLogger: vi.fn(() => ({
    log: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn(),
  })),
}));

function makeKv(data = new Map()) {
  return {
    get: vi.fn(async (k, format) => {
      const val = data.get(k);
      if (!val) return null;
      return format === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (k, v) => data.set(k, typeof v === 'string' ? v : JSON.stringify(v))),
    delete: vi.fn(async (k) => data.delete(k)),
    list: vi.fn(async () => ({ keys: [], list_complete: true })),
  };
}

function makeEnv(overrides = {}) {
  return {
    ADMIN_TOKEN: 'test-admin-token',
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
    SITE_URL: 'sc-domain:clodo.dev',
    APP_URL: 'https://visibility.clodo.dev',
    KV_ANALYTICS: makeKv(),
    KV_SESSIONS: makeKv(),
    KV_NOTIFICATIONS: makeKv(),
    KV_HISTORY: makeKv(),
    R2_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
      list: vi.fn(async () => ({ objects: [], truncated: false })),
    },
    ...overrides,
  };
}

function makeRequest(path, options = {}) {
  const base = 'https://visibility-analytics.wetechfounders.workers.dev';
  return new Request(`${base}${path}`, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined,
  });
}

const ctx = { waitUntil: vi.fn() };

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  const mod = await import('../../src/workers/index-notification.mjs');
  workerModule = mod.default;
});

afterEach(() => { vi.restoreAllMocks(); });


// ════════════════════════════════════════════════════════════════════════════
// CORS — uses APP_URL, not SITE_URL
// ════════════════════════════════════════════════════════════════════════════

describe('CORS origin fix (APP_URL)', () => {
  it('allows requests from APP_URL origin', async () => {
    const request = makeRequest('/api/ai/chat', {
      method: 'OPTIONS',
      headers: { 'Origin': 'https://visibility.clodo.dev' },
    });
    const env = makeEnv();
    const response = await workerModule.fetch(request, env, ctx);

    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://visibility.clodo.dev');
  });

  it('does NOT grant wildcard * to unknown origins', async () => {
    const request = makeRequest('/api/ai/chat', {
      method: 'OPTIONS',
      headers: { 'Origin': 'https://evil.com' },
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);

    expect(response.headers.get('Access-Control-Allow-Origin')).not.toBe('*');
  });

  it('includes X-Requested-With in allowed headers', async () => {
    const request = makeRequest('/api/ai/chat', {
      method: 'OPTIONS',
      headers: { 'Origin': 'https://visibility.clodo.dev' },
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    const allowed = response.headers.get('Access-Control-Allow-Headers') || '';

    expect(allowed.toLowerCase()).toContain('x-requested-with');
  });
});


// ════════════════════════════════════════════════════════════════════════════
// Admin Route Guards — /admin/errors, /admin/users, /admin/enrich
// ════════════════════════════════════════════════════════════════════════════

describe('Admin route guards', () => {
  it('rejects /admin/errors without admin token', async () => {
    const request = makeRequest('/admin/errors');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(403);
  });

  it('allows /admin/errors with admin token', async () => {
    const request = makeRequest('/admin/errors', {
      headers: { 'Authorization': 'Bearer test-admin-token' },
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).not.toBe(403);
  });

  it('rejects /admin/users without admin token', async () => {
    const request = makeRequest('/admin/users');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(403);
  });

  it('allows /admin/users with admin token', async () => {
    const request = makeRequest('/admin/users', {
      headers: { 'Authorization': 'Bearer test-admin-token' },
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    // Should not be 403 — might be 200 or some other status depending on handler
    expect(response.status).not.toBe(403);
  });

  it('rejects POST /admin/enrich without admin token', async () => {
    const request = makeRequest('/admin/enrich', { method: 'POST' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(403);
  });

  it('rejects /admin/affiliates without admin token', async () => {
    const request = makeRequest('/admin/affiliates');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(403);
  });
});


// ════════════════════════════════════════════════════════════════════════════
// Admin Migrations Endpoint
// ════════════════════════════════════════════════════════════════════════════

describe('Admin migrations endpoint', () => {
  it('rejects /admin/migrations without admin token', async () => {
    const request = makeRequest('/admin/migrations');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(403);
  });

  it('returns 503 when D1 not bound', async () => {
    const request = makeRequest('/admin/migrations', {
      headers: { 'Authorization': 'Bearer test-admin-token' },
    });
    const env = makeEnv(); // no DB binding
    const response = await workerModule.fetch(request, env, ctx);
    expect(response.status).toBe(503);
  });

  it('returns migration status when DB is available', async () => {
    const request = makeRequest('/admin/migrations', {
      headers: { 'Authorization': 'Bearer test-admin-token' },
    });
    const env = makeEnv({
      DB: {
        exec: vi.fn(async () => ({ success: true })),
        prepare: vi.fn(() => ({
          bind: vi.fn(function () { return this; }),
          all: vi.fn(async () => ({ results: [] })),
          first: vi.fn(async () => null),
          run: vi.fn(async () => ({ success: true })),
        })),
      },
    });
    const response = await workerModule.fetch(request, env, ctx);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toHaveProperty('pending');
    expect(body).toHaveProperty('applied');
  });

  it('rejects POST /admin/migrations/run without admin token', async () => {
    const request = makeRequest('/admin/migrations/run', { method: 'POST' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(403);
  });
});


// ════════════════════════════════════════════════════════════════════════════
// Affiliate Click Redirect (/ref/:code)
// ════════════════════════════════════════════════════════════════════════════

describe('Affiliate click redirect (/ref/:code)', () => {
  it('redirects with 302 and sets attribution cookie', async () => {
    const env = makeEnv({
      DB: {
        prepare: vi.fn(() => ({
          bind: vi.fn(function () { return this; }),
          first: vi.fn(async () => ({ id: 1, status: 'active' })),
          run: vi.fn(async () => { }),
        })),
      },
    });
    const request = makeRequest('/ref/test-partner', {
      headers: { 'CF-Connecting-IP': '1.2.3.4' },
    });

    const response = await workerModule.fetch(request, env, ctx);

    expect(response.status).toBe(302);
    expect(response.headers.get('Set-Cookie')).toContain('__aff=test-partner');
    expect(response.headers.get('Location')).toBeTruthy();
  });
});
