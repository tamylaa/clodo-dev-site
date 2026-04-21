import { describe, it, expect, vi, beforeEach } from 'vitest';
import workerModule from '../../src/workers/index-notification.mjs';
import { listAllTenants } from '@internal/cloudflare-wl-platform/tenancy';

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
  listAllTenants: vi.fn().mockResolvedValue([]),
  resolveTenantContextForSite: vi.fn().mockResolvedValue(null),
}));

// ── Helpers ──────────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    }),
    put: vi.fn(async () => { }),
    delete: vi.fn(async () => { }),
    list: vi.fn(async () => ({ keys: [] })),
  };
}

function makeEnv(kvStore = new Map()) {
  return {
    ADMIN_TOKEN: 'test-admin-token',
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
    SITE_URL: 'https://visibility.clodo.dev',
    KV_ANALYTICS: makeKV(kvStore),
    KV_NOTIFICATIONS: makeKV(),
    KV_HISTORY: makeKV(),
    R2_ANALYTICS: { get: vi.fn(async () => null), put: vi.fn(), list: vi.fn(async () => ({ objects: [], truncated: false })) },
  };
}

function makeRequest(path, options = {}) {
  return new Request(`https://visibility.clodo.dev${path}`, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined,
  });
}

const ctx = { waitUntil: vi.fn() };

// ── Tests ────────────────────────────────────────────────────────────────

describe('Admin Users Dashboard (/admin/users)', () => {

  it('rejects unauthenticated requests with 403', async () => {
    const resp = await workerModule.fetch(makeRequest('/admin/users'), makeEnv(), ctx);
    expect(resp.status).toBe(403);
  });

  it('allows localhost dashboard access in strict local dev without bearer token', async () => {
    const store = new Map();
    store.set('prospects:all', JSON.stringify([]));
    store.set('journey:all:recent', JSON.stringify([]));

    const resp = await workerModule.fetch(
      new Request('http://localhost:9090/admin/users?format=json'),
      { ...makeEnv(store), FF_STRICT_INTERNAL_AUTH: 'true' },
      ctx
    );

    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.prospects).toEqual([]);
  });

  it('returns HTML dashboard for authenticated admin', async () => {
    listAllTenants.mockResolvedValue(['test-tenant']);
    const store = new Map();
    store.set('test-tenant:prospects:all', JSON.stringify(['alice@test.com', 'bob@test.com']));
    store.set('test-tenant:prospect:alice@test.com', JSON.stringify({
      email: 'alice@test.com', connectionCount: 2,
      firstConnectedAt: '2025-01-01', lastConnectedAt: '2025-02-01'
    }));
    store.set('test-tenant:prospect:bob@test.com', JSON.stringify({
      email: 'bob@test.com', connectionCount: 1,
      firstConnectedAt: '2025-02-15', lastConnectedAt: '2025-02-15'
    }));
    store.set('test-tenant:journey:all:recent', JSON.stringify([
      { email: 'alice@test.com', event: 'cockpit_loaded', timestamp: new Date().toISOString() },
    ]));

    const resp = await workerModule.fetch(
      makeRequest('/admin/users', { headers: { Authorization: 'Bearer test-admin-token' } }),
      makeEnv(store),
      ctx
    );

    expect(resp.status).toBe(200);
    const html = await resp.text();
    expect(html).toContain('User Journey Dashboard');
    expect(html).toContain('alice@test.com');
    expect(html).toContain('bob@test.com');
    expect(html).toContain('Total Users');
  });

  it('returns JSON when ?format=json', async () => {
    const store = new Map();
    store.set('prospects:all', JSON.stringify([]));
    store.set('journey:all:recent', JSON.stringify([]));

    const resp = await workerModule.fetch(
      makeRequest('/admin/users?format=json', { headers: { Authorization: 'Bearer test-admin-token' } }),
      makeEnv(store),
      ctx
    );

    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.prospects).toBeDefined();
    expect(body.recentEvents).toBeDefined();
  });

  it('returns individual user drill-down when ?user=email', async () => {
    const store = new Map();
    store.set('prospect:drill@test.com', JSON.stringify({
      email: 'drill@test.com', connectionCount: 3,
      firstConnectedAt: '2025-01-01', lastConnectedAt: '2025-02-20'
    }));
    store.set('journey:drill@test.com', JSON.stringify([
      { event: 'auth_gate_viewed', timestamp: '2025-01-01T00:00:00Z' },
      { event: 'oauth_completed', timestamp: '2025-01-01T00:01:00Z' },
      { event: 'cockpit_loaded', timestamp: '2025-01-01T00:01:30Z' },
    ]));

    const resp = await workerModule.fetch(
      makeRequest('/admin/users?user=drill@test.com', { headers: { Authorization: 'Bearer test-admin-token' } }),
      makeEnv(store),
      ctx
    );

    expect(resp.status).toBe(200);
    const html = await resp.text();
    expect(html).toContain('drill@test.com');
    expect(html).toContain('auth_gate_viewed');
    expect(html).toContain('oauth_completed');
    expect(html).toContain('cockpit_loaded');
  });
});
