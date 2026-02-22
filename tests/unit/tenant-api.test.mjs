import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleTenantRoutes } from '../../src/tenancy/tenant-api.mjs';

// ─── Mock Helpers ──────────────────────────────────────────────────────────

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (val === undefined) return null;
      return type === 'json' ? (typeof val === 'string' ? JSON.parse(val) : val) : val;
    }),
    put: vi.fn(async (key, val) => {
      store[key] = typeof val === 'string' ? val : JSON.stringify(val);
    }),
    delete: vi.fn(async (key) => { delete store[key]; }),
    list: vi.fn(async ({ prefix = '', limit = 1000 } = {}) => {
      const keys = Object.keys(store)
        .filter(k => k.startsWith(prefix))
        .slice(0, limit)
        .map(name => ({ name }));
      return { keys, list_complete: true };
    }),
    _store: store
  };
}

function createMockEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(overrides.kvData || {}),
    KV_HISTORY: createMockKV(),
    R2_ANALYTICS: { get: vi.fn(), put: vi.fn(), list: vi.fn(), delete: vi.fn() },
    SITE_URL: 'sc-domain:test.com',
    DEPLOY_MODE: 'saas',
    ADMIN_TOKEN: 'test-admin-token',
    ...overrides
  };
}

function makeRequest(method, path, body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  return new Request(`https://visibility.clodo.dev${path}`, opts);
}

// ─── Tests ────────────────────────────────────────────────────────────────

describe('Tenant API', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  describe('POST /api/tenants', () => {
    it('registers a new tenant', async () => {
      const request = makeRequest('POST', '/api/tenants', {
        siteId: 'new-site',
        domain: 'new.example.com',
        tier: 'growth'
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(201);
      expect(data.success).toBe(true);
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        'tenant-registry:new-site',
        expect.any(String)
      );
    });

    it('rejects missing siteId', async () => {
      const request = makeRequest('POST', '/api/tenants', { domain: 'test.com' });
      const response = await handleTenantRoutes(request, env);
      expect(response.status).toBe(400);
    });
  });

  describe('GET /api/tenants', () => {
    it('lists registered tenants', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-a': JSON.stringify({ siteId: 'site-a', domain: 'a.com' }),
          'tenant-registry:site-b': JSON.stringify({ siteId: 'site-b', domain: 'b.com' })
        }
      });
      const request = makeRequest('GET', '/api/tenants');
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.tenants.length).toBe(2);
    });
  });

  describe('GET /api/tenants/:id', () => {
    it('returns data for existing tenant', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:mysite': JSON.stringify({ siteId: 'mysite', domain: 'mysite.com', tier: 'pro' })
        }
      });
      const request = makeRequest('GET', '/api/tenants/mysite');
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.siteId).toBe('mysite');
      expect(data.registry.domain).toBe('mysite.com');
    });
  });

  describe('DELETE /api/tenants/:id', () => {
    it('deactivates a tenant (marks inactive)', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:old-site': JSON.stringify({ siteId: 'old-site', active: true })
        }
      });
      const request = makeRequest('DELETE', '/api/tenants/old-site');
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      // unregisterTenant marks inactive, not deletes
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        'tenant-registry:old-site',
        expect.stringContaining('"active":false')
      );
    });
  });

  describe('GET /api/tenants/:id/usage', () => {
    it('returns AI usage for a tenant', async () => {
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', tier: 'pro' }),
          [`site-1:usage:ai:${monthKey}`]: JSON.stringify({ calls: 42, tokens: 10000 })
        }
      });
      const request = makeRequest('GET', '/api/tenants/site-1/usage');
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.usage).toBeDefined();
    });
  });
});
