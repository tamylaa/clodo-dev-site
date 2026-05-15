import { describe, it, expect, vi, beforeEach } from 'vitest';

const oauthMocks = vi.hoisted(() => ({
  getAccessToken: vi.fn(async () => 'mock-access-token'),
}));

// ── Mock dependencies ────────────────────────────────────────────────────
vi.mock('../../src/workers/session.mjs', () => ({
  getSessionUser: vi.fn(async () => null),
  userSiteId: vi.fn((email) => `user:${email}`),
}));

vi.mock('../../src/validation/middleware.mjs', () => ({
  validateQueryParams: vi.fn((schema) => (params) => schema.parse(params)),
}));

vi.mock('../../src/validation/schemas.mjs', () => ({
  CockpitQueryParamsSchema: {
    parse: (p) => ({ days: parseInt(p.days || '90'), site: p.site || null, refresh: p.refresh === '1' })
  },
  DistributionSurfaceRegistryUpsertSchema: {
    safeParse: (data) => ({ success: true, data }),
  },
  DistributionSurfaceStoredSchema: {
    safeParse: (data) => ({ success: true, data: data || { entries: [] } }),
  },
}));

vi.mock('../../src/oauth/oauth-integration.mjs', () => ({
  OAuthIntegration: class MockOAuthIntegration {
    constructor() { }
    async getAccessToken() { return oauthMocks.getAccessToken(); }
  },
}));

vi.mock('../../src/extractors/gsc-fetcher.mjs', () => ({
  fetchGSCData: vi.fn(async () => ({
    summary: { totalClicks: 1000, totalImpressions: 25000, avgCTR: 0.04, avgPosition: 9.2 },
    queries: [{ query: 'test' }],
  })),
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { CONSOLIDATED_DATA: 14400, CACHE_SHORT: 300, OAUTH_TOKEN: 86400 },
  TTL_MS: { FOUR_HOURS: 14400000 },
}));

vi.mock('../../src/config/api-constants.mjs', () => ({
  GSC_API: { BASE_URL: 'https://www.googleapis.com/webmasters/v3/sites' },
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true })),
}));

import { handleCockpitDataAPI } from '../../src/api/cockpit-data-api.mjs';
import { getSessionUser } from '../../src/workers/session.mjs';
import { fetchGSCData } from '../../src/extractors/gsc-fetcher.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeRequest(path = '/api/my/cockpit-data', cookies = '') {
  return new Request(`https://visibility.clodo.dev${path}`, {
    headers: new Headers(cookies ? { Cookie: cookies } : {}),
  });
}

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? (typeof v === 'string' ? JSON.parse(v) : v) : v;
    }),
    put: vi.fn(async (key, value) => {
      store.set(key, value);
    }),
    delete: vi.fn(async () => { }),
    list: vi.fn(async () => ({ keys: [] })),
  };
}

function makeEnv(overrides = {}) {
  return {
    KV_ANALYTICS: makeKV(),
    SITE_URL: 'https://visibility.clodo.dev',
    ...overrides,
  };
}

const tenant = {
  siteId: 'test-site',
  getOAuthConfig: () => ({}),
  withSiteId: vi.fn(function withSiteId(siteId) {
    return { ...this, siteId };
  }),
};

// ── Tests ────────────────────────────────────────────────────────────────

describe('cockpit-data-api.mjs', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue(null);
    oauthMocks.getAccessToken.mockImplementation(async () => 'mock-access-token');
    tenant.withSiteId.mockClear();
    // Mock global fetch for _resolveDefaultSite
    global.fetch = vi.fn(async () => new Response(JSON.stringify({
      siteEntry: [{ siteUrl: 'https://example.com', permissionLevel: 'siteOwner' }]
    }), { status: 200 }));
  });

  describe('Authentication', () => {
    it('returns 401 when no session cookie', async () => {
      const resp = await handleCockpitDataAPI(makeRequest(), makeEnv(), tenant);
      expect(resp.status).toBe(401);
      const body = await resp.json();
      expect(body.error).toContain('Not authenticated');
    });

    it('returns 403 when access-token lookup throws', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      oauthMocks.getAccessToken.mockRejectedValueOnce(
        new Error('[TokenManager] Missing or invalid encryptedTokens field')
      );

      const resp = await handleCockpitDataAPI(makeRequest(), makeEnv(), tenant);
      expect(resp.status).toBe(403);
      const body = await resp.json();
      expect(body.error).toBe('GSC not connected');
    });
  });

  describe('Site resolution', () => {
    it('returns 404 when no verified sites found and no site param', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      // Mock fetch for _resolveDefaultSite to return multiple sites (returns null)
      global.fetch = vi.fn(async () => new Response(JSON.stringify({
        siteEntry: [
          { siteUrl: 'https://a.com', permissionLevel: 'siteOwner' },
          { siteUrl: 'https://b.com', permissionLevel: 'siteOwner' },
        ]
      }), { status: 200 }));
      const resp = await handleCockpitDataAPI(makeRequest(), makeEnv(), tenant);
      expect(resp.status).toBe(404);
    });
  });

  describe('Site resolution', () => {
    it('returns 404 when no verified sites found', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      // Mock fetch to return empty site list
      global.fetch = vi.fn(async () => new Response(JSON.stringify({
        siteEntry: []
      }), { status: 200 }));
      const resp = await handleCockpitDataAPI(makeRequest(), makeEnv(), tenant);
      expect(resp.status).toBe(404);
      const body = await resp.json();
      expect(body.error).toContain('No verified GSC sites');
    });

    it('uses site from query param when provided', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.meta.siteUrl).toBe('https://example.com');
      expect(tenant.withSiteId).toHaveBeenCalledWith('user:user@test.com');
    });

    it('uses persisted selected site when no query site is provided', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key === 'user:user@test.com:selected-site') return 'https://persisted.com';
        return null;
      });
      global.fetch = vi.fn(async () => new Response(JSON.stringify({
        siteEntry: [
          { siteUrl: 'https://persisted.com', permissionLevel: 'siteOwner' },
          { siteUrl: 'https://other.com', permissionLevel: 'siteOwner' },
        ]
      }), { status: 200 }));

      const resp = await handleCockpitDataAPI(makeRequest('/api/my/cockpit-data'), env, tenant);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.meta.siteUrl).toBe('https://persisted.com');
      expect(env.KV_ANALYTICS.put).not.toHaveBeenCalledWith(
        'user:user@test.com:selected-site',
        expect.anything(),
        expect.anything()
      );
    });

    it('persists selected site when explicit query site differs from persisted choice', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key === 'user:user@test.com:selected-site') return 'https://persisted.com';
        return null;
      });
      global.fetch = vi.fn(async () => new Response(JSON.stringify({
        siteEntry: [
          { siteUrl: 'https://persisted.com', permissionLevel: 'siteOwner' },
          { siteUrl: 'https://requested.com', permissionLevel: 'siteOwner' },
        ]
      }), { status: 200 }));

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://requested.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.meta.siteUrl).toBe('https://requested.com');
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        'user:user@test.com:selected-site',
        'https://requested.com',
        expect.objectContaining({ expirationTtl: 86400 })
      );
    });
  });

  describe('Cache behavior', () => {
    it('returns cached data when fresh', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key.includes('latest-consolidated')) {
          return {
            data: { summary: { totalClicks: 500 } },
            cachedAt: Date.now() - 1000, // 1 second ago = fresh
            siteUrl: 'https://example.com',
            days: 90,
          };
        }
        return null;
      });

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.consolidatedData.summary.totalClicks).toBe(500);
      expect(body.meta.cached).toBe(true);
    });

    it('fetches fresh data when cache is stale', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key.includes('latest-consolidated')) {
          return {
            data: { summary: { totalClicks: 100 } },
            cachedAt: Date.now() - 20000000, // very old
            siteUrl: 'https://example.com',
            days: 90,
          };
        }
        return null;
      });

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      // Should have fetched fresh data (from mock fetchGSCData)
      expect(body.consolidatedData.summary.totalClicks).toBe(1000);
      expect(body.meta.cached).toBe(false);
    });

    it('bypasses cache when refresh=1', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key.includes('latest-consolidated')) {
          return {
            data: { summary: { totalClicks: 100 } },
            cachedAt: Date.now() - 1000,
            siteUrl: 'https://example.com',
            days: 90,
          };
        }
        return null;
      });

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com&refresh=1'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.consolidatedData.summary.totalClicks).toBe(1000); // fresh fetch
    });

    it('serves stale cache and triggers background refresh via ctx.waitUntil (SWR)', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      // Cache is usable (< 4h) but past SWR threshold (> 2h) so we should
      // serve the cached payload immediately and schedule a background refresh.
      const STALE_AGE_MS = 2.5 * 60 * 60 * 1000;
      env.KV_ANALYTICS.get.mockImplementation(async (key) => {
        if (key.includes('latest-consolidated')) {
          return {
            data: { summary: { totalClicks: 42 } },
            cachedAt: Date.now() - STALE_AGE_MS,
            siteUrl: 'https://example.com',
            days: 90,
          };
        }
        return null;
      });
      const ctx = { waitUntil: vi.fn() };

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant,
        ctx
      );
      expect(resp.status).toBe(200);
      expect(resp.headers.get('X-Refreshing')).toBe('1');
      expect(resp.headers.get('X-Cache-Age-Minutes')).toBeTruthy();
      const body = await resp.json();
      expect(body.consolidatedData.summary.totalClicks).toBe(42); // stale served
      expect(body.meta.cached).toBe(true);
      expect(body.meta.refreshing).toBe(true);
      expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
    });

    it('coalesces 3 simultaneous uncached requests into one extraction and two pending responses', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });

      const env = makeEnv();
      let resolveFetch;
      fetchGSCData.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          })
      );

      const req = makeRequest('/api/my/cockpit-data?site=https://example.com');
      const p1 = handleCockpitDataAPI(req, env, tenant);
      const p2 = handleCockpitDataAPI(req, env, tenant);
      const p3 = handleCockpitDataAPI(req, env, tenant);

      // Allow pending requests to attempt lock acquisition.
      await new Promise((r) => setTimeout(r, 20));
      resolveFetch({ summary: { totalClicks: 777 }, queries: [{ query: 'q' }] });

      const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
      const statuses = [r1.status, r2.status, r3.status].sort((a, b) => a - b);

      expect(fetchGSCData).toHaveBeenCalledTimes(1);
      expect(statuses).toEqual([200, 202, 202]);
    });
  });

  describe('Response shape', () => {
    it('returns consolidatedData, aiResult, trends, and meta', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key) => {
        if (key.includes('latest-ai-result')) return { response: '1. Improve title tags\n2. Add internal links' };
        if (key.includes('latest-trends')) return { trend: 'up' };
        return null;
      });

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body).toHaveProperty('consolidatedData');
      expect(body).toHaveProperty('aiResult');
      expect(body).toHaveProperty('trends');
      expect(body).toHaveProperty('meta');
      expect(body).toHaveProperty('ranked');
      expect(body).toHaveProperty('appState');
      expect(body).toHaveProperty('materialization');
      expect(body).toHaveProperty('kpis');
      expect(body).toHaveProperty('siteStats');
      expect(body.meta.siteDomain).toBe('example.com');
      expect(Array.isArray(body.ranked)).toBe(true);
      expect(body.kpis.clicks).toBe(1000);
      expect(body.kpis.impressions).toBe(25000);
      expect(body.materialization.schemaVersion).toBe('cockpit-materialized-v1');
    });
  });

  describe('Cache edge cases', () => {
    it('skips cache when siteUrl does not match', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key.includes('latest-consolidated')) {
          return {
            data: { summary: { totalClicks: 500 } },
            cachedAt: Date.now() - 1000,
            siteUrl: 'https://different.com', // different site
            days: 90,
          };
        }
        return null;
      });

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.consolidatedData.summary.totalClicks).toBe(1000); // fresh, not cached
    });

    it('skips cache when days does not match', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
        if (key.includes('latest-consolidated')) {
          return {
            data: { summary: { totalClicks: 500 } },
            cachedAt: Date.now() - 1000,
            siteUrl: 'https://example.com',
            days: 28, // different days
          };
        }
        return null;
      });

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.consolidatedData.summary.totalClicks).toBe(1000); // fresh
    });

    it('handles KV cache read error silently', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockRejectedValue(new Error('KV down'));

      const resp = await handleCockpitDataAPI(
        makeRequest('/api/my/cockpit-data?site=https://example.com'),
        env,
        tenant
      );
      // KV errors are silently handled; fresh data is fetched instead
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.consolidatedData).toBeTruthy();
      expect(body.aiResult).toBeNull();
      expect(body.trends).toBeNull();
    });
  });
});
