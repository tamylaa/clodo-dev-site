import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  TenantContext,
  resolveTenantContext,
  resolveTenantContextForSite,
  listAllTenants,
  registerTenant,
  unregisterTenant,
  getDeployMode
} from '@internal/cloudflare-wl-platform/tenancy';

// ─── Mock Helpers ──────────────────────────────────────────────────────────

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (val === undefined) return null;
      return type === 'json' ? (typeof val === 'string' ? JSON.parse(val) : val) : val;
    }),
    put: vi.fn(async (key, val) => { store[key] = typeof val === 'string' ? val : JSON.stringify(val); }),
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

function createMockR2(files = {}) {
  return {
    list: vi.fn(async ({ prefix, cursor, limit } = {}) => {
      const objects = Object.keys(files)
        .filter(k => k.startsWith(prefix || ''))
        .map(key => ({ key }));
      return { objects, truncated: false, cursor: null };
    }),
    get: vi.fn(async (key) => {
      if (!files[key]) return null;
      return { json: async () => files[key], text: async () => JSON.stringify(files[key]) };
    }),
    put: vi.fn(async () => {}),
    delete: vi.fn(async () => {})
  };
}

function createMockEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(overrides.kvData || {}),
    KV_HISTORY: createMockKV(overrides.historyData || {}),
    R2_ANALYTICS: createMockR2(overrides.r2Data || {}),
    SITE_URL: overrides.siteUrl || 'sc-domain:example.com',
    DEPLOY_MODE: overrides.deployMode || 'dedicated',
    ...overrides
  };
}

// ─── TenantContext Class ───────────────────────────────────────────────────

describe('TenantContext', () => {
  let env, tenant;

  beforeEach(() => {
    env = createMockEnv();
    // Use SaaS mode for scoping tests since dedicated mode does NOT prefix keys
    tenant = new TenantContext({
      siteId: 'test-site',
      domain: 'test.example.com',
      displayName: 'Test Site',
      env,
      config: { features: { contentRewrites: true }, branding: { productName: 'Test Analytics' } },
      deployMode: 'saas'
    });
  });

  describe('KV key scoping (SaaS mode)', () => {
    it('prefixes KV keys with siteId in SaaS mode', () => {
      expect(tenant.kvKey('latest-consolidated')).toBe('test-site:latest-consolidated');
    });

    it('does NOT prefix keys in dedicated mode', () => {
      const dedicatedTenant = new TenantContext({
        siteId: 'test-site', env, config: {}, deployMode: 'dedicated'
      });
      expect(dedicatedTenant.kvKey('latest-consolidated')).toBe('latest-consolidated');
    });

    it('kvGet reads scoped key', async () => {
      await tenant.kvGet('latest-consolidated', 'json');
      expect(env.KV_ANALYTICS.get).toHaveBeenCalledWith('test-site:latest-consolidated', 'json');
    });

    it('kvPut writes scoped key', async () => {
      await tenant.kvPut('my-key', 'my-value', { expirationTtl: 3600 });
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith('test-site:my-key', 'my-value', { expirationTtl: 3600 });
    });

    it('kvDelete deletes scoped key', async () => {
      await tenant.kvDelete('my-key');
      expect(env.KV_ANALYTICS.delete).toHaveBeenCalledWith('test-site:my-key');
    });

    it('kvList prefixes the list prefix', async () => {
      await tenant.kvList({ prefix: 'catalog:' });
      expect(env.KV_ANALYTICS.list).toHaveBeenCalledWith(
        expect.objectContaining({ prefix: 'test-site:catalog:' })
      );
    });
  });

  describe('History KV scoping', () => {
    it('historyGet reads scoped key', async () => {
      await tenant.historyGet('recommendations:batch-1', 'json');
      expect(env.KV_HISTORY.get).toHaveBeenCalledWith('test-site:recommendations:batch-1', 'json');
    });

    it('historyPut writes scoped key', async () => {
      await tenant.historyPut('exec:run-1', 'data');
      expect(env.KV_HISTORY.put).toHaveBeenCalledWith('test-site:exec:run-1', 'data', undefined);
    });

    it('historyDelete deletes scoped key', async () => {
      await tenant.historyDelete('old-key');
      expect(env.KV_HISTORY.delete).toHaveBeenCalledWith('test-site:old-key');
    });

    it('historyList prefixes correctly', async () => {
      await tenant.historyList({ prefix: 'recommendations:' });
      expect(env.KV_HISTORY.list).toHaveBeenCalledWith(
        expect.objectContaining({ prefix: 'test-site:recommendations:' })
      );
    });
  });

  describe('R2 key scoping (SaaS mode)', () => {
    it('r2Key prefixes with siteId/', () => {
      expect(tenant.r2Key('gsc/daily/2025-01-01.json')).toBe('test-site/gsc/daily/2025-01-01.json');
    });

    it('r2Key does NOT prefix in dedicated mode', () => {
      const dedicatedTenant = new TenantContext({
        siteId: 'test-site', env, config: {}, deployMode: 'dedicated'
      });
      expect(dedicatedTenant.r2Key('gsc/daily/2025-01-01.json')).toBe('gsc/daily/2025-01-01.json');
    });

    it('r2Get reads scoped key', async () => {
      await tenant.r2Get('gsc/daily/2025-01-01.json');
      expect(env.R2_ANALYTICS.get).toHaveBeenCalledWith('test-site/gsc/daily/2025-01-01.json');
    });

    it('r2Put writes scoped key', async () => {
      await tenant.r2Put('gsc/daily/2025-01-01.json', '{}', { httpMetadata: {} });
      expect(env.R2_ANALYTICS.put).toHaveBeenCalledWith('test-site/gsc/daily/2025-01-01.json', '{}', { httpMetadata: {} });
    });
  });

  describe('Site URL and credentials', () => {
    it('getSiteUrl returns siteUrl from config', () => {
      tenant.config = { ...tenant.config, site: { siteUrl: 'sc-domain:test.com' } };
      expect(tenant.getSiteUrl()).toBe('sc-domain:test.com');
    });
  });

  describe('Branding', () => {
    it('getBranding returns branding config', () => {
      const branding = tenant.getBranding();
      expect(branding.productName).toBe('Test Analytics');
    });

    it('getBranding returns empty object when not configured', () => {
      const bare = new TenantContext({ siteId: 's1', env, config: {}, deployMode: 'dedicated' });
      expect(bare.getBranding()).toEqual({});
    });
  });

  describe('Feature flags', () => {
    it('isFeatureEnabled returns true for enabled features', () => {
      expect(tenant.isFeatureEnabled('contentRewrites')).toBe(true);
    });

    it('isFeatureEnabled returns false for missing features', () => {
      expect(tenant.isFeatureEnabled('nonExistent')).toBe(false);
    });
  });
});

// ─── Tenant Resolution ────────────────────────────────────────────────────

describe('resolveTenantContext', () => {
  it('resolves from env in dedicated mode', async () => {
    const env = createMockEnv({ deployMode: 'dedicated', siteUrl: 'sc-domain:mysite.com' });
    const request = new Request('https://visibility.clodo.dev/cockpit');
    const tenant = await resolveTenantContext(request, env);
    expect(tenant).toBeTruthy();
    expect(tenant.siteId).toBeDefined();
  });

  it('resolves from hostname in SaaS mode', async () => {
    const env = createMockEnv({
      deployMode: 'saas',
      kvData: {
        'tenant-map:customer.example.com': 'cust-1',
        'customer-config:cust-1': JSON.stringify({ site: { domain: 'customer.example.com' } })
      }
    });
    const request = new Request('https://customer.example.com/cockpit');
    const tenant = await resolveTenantContext(request, env);
    expect(tenant).toBeTruthy();
    expect(tenant.siteId).toBe('cust-1');
  });
});

describe('resolveTenantContextForSite', () => {
  it('creates tenant for a given siteId', async () => {
    const env = createMockEnv({
      kvData: {
        'tenant-registry:mysite': JSON.stringify({ siteId: 'mysite', domain: 'mysite.com', tier: 'growth' })
      }
    });
    const tenant = await resolveTenantContextForSite(env, 'mysite');
    expect(tenant).toBeTruthy();
    expect(tenant.siteId).toBe('mysite');
  });
});

// ─── Tenant Registry ──────────────────────────────────────────────────────

describe('listAllTenants', () => {
  it('returns single entry in dedicated mode', async () => {
    const env = createMockEnv({ deployMode: 'dedicated', siteUrl: 'sc-domain:solo.dev' });
    const tenants = await listAllTenants(env);
    expect(tenants.length).toBe(1);
  });

  it('lists registered tenants in SaaS mode', async () => {
    const env = createMockEnv({
      deployMode: 'saas',
      kvData: {
        'tenant-registry:site-a': JSON.stringify({ siteId: 'site-a' }),
        'tenant-registry:site-b': JSON.stringify({ siteId: 'site-b' })
      }
    });
    const tenants = await listAllTenants(env);
    expect(tenants.length).toBe(2);
  });
});

describe('registerTenant / unregisterTenant', () => {
  it('registers a tenant in KV', async () => {
    const env = createMockEnv();
    await registerTenant(env, 'new-site', { domain: 'new.com', tier: 'starter' });
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
      'tenant-registry:new-site',
      expect.any(String)
    );
  });

  it('unregisters a tenant (marks inactive) from KV', async () => {
    const env = createMockEnv({
      kvData: {
        'tenant-registry:old-site': JSON.stringify({ siteId: 'old-site', active: true })
      }
    });
    await unregisterTenant(env, 'old-site');
    // unregisterTenant marks as inactive, not deletes
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
      'tenant-registry:old-site',
      expect.stringContaining('"active":false')
    );
  });
});

// ─── Deploy Mode ──────────────────────────────────────────────────────────

describe('getDeployMode', () => {
  it('returns dedicated by default', () => {
    expect(getDeployMode({})).toBe('dedicated');
  });

  it('returns saas when set', () => {
    expect(getDeployMode({ DEPLOY_MODE: 'saas' })).toBe('saas');
  });

  it('returns dedicated when explicitly set', () => {
    expect(getDeployMode({ DEPLOY_MODE: 'dedicated' })).toBe('dedicated');
  });
});
