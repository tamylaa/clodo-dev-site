import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Security Middleware Tests — index-notification.mjs
 *
 * Tests auth enforcement, rate limiting, and CORS on the main worker router.
 * These are integration-level tests that exercise the fetch handler directly.
 */

let workerModule;

// Mock all route handlers to isolate security layer
vi.mock('../../src/workers/routes/api-routes.mjs', () => ({
  handleActionRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleFeedbackRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleAnalyticsAPI: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleAIRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  loadLatestAnalyticsData: vi.fn(async () => ({}))
}));

vi.mock('../../src/workers/routes/admin-routes.mjs', () => ({
  handleDataManagementRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleTestRoutes: vi.fn(async () => new Response('{"ok":true}', { status: 200 })),
  handleLegacyDashboard: vi.fn(async () => new Response('ok', { status: 200 }))
}));

vi.mock('../../src/api/dashboard-actions.mjs', () => ({
  handleDashboardActions: vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
}));

vi.mock('../../src/ai/analytics-orchestrator.mjs', () => ({
  createAnalyticsOrchestrator: vi.fn(() => ({ executeWorkflow: vi.fn() }))
}));

vi.mock('../../src/ai/feature-flags.mjs', () => ({
  createAnalyticsFeatureFlags: vi.fn(() => ({}))
}));

vi.mock('../../src/ai/config-manager.mjs', () => ({
  createAnalyticsConfigManager: vi.fn(() => ({}))
}));

vi.mock('../../src/notifications/index.js', () => ({
  parseContactsFromEnv: vi.fn(() => ({}))
}));

vi.mock('../../src/ai/action-tracker.mjs', () => ({
  createActionTracker: vi.fn(() => ({ updateRecommendationStatus: vi.fn() }))
}));

vi.mock('@tamyla/clodo-framework', () => ({
  createLogger: vi.fn(() => ({
    log: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn()
  }))
}));

function makeEnv(overrides = {}) {
  const store = new Map();
  return {
    ADMIN_TOKEN: 'test-admin-token',
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
    SITE_URL: 'https://clodo.dev',
    KV_ANALYTICS: {
      get: vi.fn(async (k) => store.get(k) ?? null),
      put: vi.fn(async (k, v) => store.set(k, typeof v === 'string' ? v : JSON.stringify(v))),
      delete: vi.fn(async (k) => store.delete(k))
    },
    KV_NOTIFICATIONS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { })
    },
    KV_HISTORY: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { })
    },
    R2_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
      list: vi.fn(async () => ({ objects: [], truncated: false }))
    },
    ...overrides
  };
}

function makeRequest(path, options = {}) {
  const base = 'https://visibility-analytics.wetechfounders.workers.dev';
  const url = `${base}${path}`;
  return new Request(url, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined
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

// ── CORS ────────────────────────────────────────────────────────────

describe('CORS preflight', () => {
  it('returns 200 for OPTIONS on /api/* paths', async () => {
    const request = makeRequest('/api/ai/chat', { method: 'OPTIONS' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });
});

// ── AUTH on AI routes ───────────────────────────────────────────────

describe('Auth enforcement on /api/ai/ POST', () => {
  it('rejects POST /api/ai/generate-forecasts without auth', async () => {
    const request = makeRequest('/api/ai/generate-forecasts', { method: 'POST' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toContain('Unauthorized');
  });

  it('allows POST /api/ai/generate-forecasts with valid Bearer token', async () => {
    const request = makeRequest('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });

  it('allows POST /api/ai/ from same-origin (dashboard)', async () => {
    const origin = 'https://visibility-analytics.wetechfounders.workers.dev';
    const request = makeRequest('/api/ai/chat', {
      method: 'POST',
      headers: { 'Origin': origin }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });

  it('rejects POST /api/ai/ from different origin without token', async () => {
    const request = makeRequest('/api/ai/chat', {
      method: 'POST',
      headers: { 'Origin': 'https://evil.com' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(401);
  });

  it('allows GET /api/ai/ without auth (read-only)', async () => {
    const request = makeRequest('/api/ai/content-rewrites', { method: 'GET' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });
});

// ── AUTH on action routes ───────────────────────────────────────────

describe('Auth enforcement on /api/actions/ POST', () => {
  it('rejects POST /api/actions/recommendations without auth', async () => {
    const request = makeRequest('/api/actions/recommendations', { method: 'POST' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(401);
  });

  it('allows POST /api/actions/ with Bearer token', async () => {
    const request = makeRequest('/api/actions/recommendations', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });

  it('requires auth for GET /api/actions/ (same as POST)', async () => {
    const request = makeRequest('/api/actions/recommendations', { method: 'GET' });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(401);
  });

  it('allows GET /api/actions/ with admin token', async () => {
    const request = makeRequest('/api/actions/recommendations', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });
});

// ── Rate Limiting ───────────────────────────────────────────────────

describe('Rate limiting on AI generation', () => {
  it('allows requests within rate limit', async () => {
    const env = makeEnv();
    const request = makeRequest('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });

    const response = await workerModule.fetch(request, env, ctx);
    expect(response.status).toBe(200);
  });

  it('blocks requests that exceed rate limit', async () => {
    const store = new Map();
    const env = makeEnv({
      KV_ANALYTICS: {
        get: vi.fn(async (k, type) => {
          const val = store.get(k);
          if (!val) return null;
          return type === 'json' ? JSON.parse(val) : val;
        }),
        put: vi.fn(async (k, v) => store.set(k, typeof v === 'string' ? v : JSON.stringify(v)))
      }
    });

    // Pre-load the rate limit KV with count at max (key is per-shop, defaults to "global")
    store.set('ratelimit:ai-generate:global', JSON.stringify({ count: 5, windowStart: Date.now() }));

    const request = makeRequest('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });

    const response = await workerModule.fetch(request, env, ctx);
    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.error).toContain('Rate limited');
  });

  it('does not rate-limit non-generation AI routes', async () => {
    const request = makeRequest('/api/ai/chat', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });
});

// ── Read-only routes (no auth) ──────────────────────────────────────

describe('Public routes (no auth needed)', () => {
  it('/api/analytics/ requires auth (same-origin or admin token)', async () => {
    const request = makeRequest('/api/analytics/overview');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(401);
  });

  it('/api/analytics/ is accessible with admin token', async () => {
    const request = makeRequest('/api/analytics/overview', {
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });

  it('/api/feedback/ requires auth', async () => {
    const request = makeRequest('/api/feedback/effectiveness');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(401);
  });

  it('/api/feedback/ is accessible with admin token', async () => {
    const request = makeRequest('/api/feedback/effectiveness', {
      headers: { 'Authorization': 'Bearer test-admin-token' }
    });
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });

  it('/health is accessible without auth', async () => {
    const request = makeRequest('/health');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(200);
  });
});

// ── 404 ─────────────────────────────────────────────────────────────

describe('Unknown routes', () => {
  it('returns 404 for unknown paths', async () => {
    const request = makeRequest('/api/nonexistent');
    const response = await workerModule.fetch(request, makeEnv(), ctx);
    expect(response.status).toBe(404);
  });
});
