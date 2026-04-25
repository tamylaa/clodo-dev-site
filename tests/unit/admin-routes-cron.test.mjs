import { handleDataManagementRoutes } from '../../src/workers/routes/admin-routes.mjs';
import { listAllTenants, resolveTenantContextForSite } from '@internal/cloudflare-wl-platform/tenancy';

vi.mock('@internal/cloudflare-wl-platform/tenancy');

function makeRequest(path, method = 'GET', body = null) {
  const headers = new Headers();
  headers.set('Authorization', 'Bearer admin-token');
  const init = { method, headers };
  if (body) init.body = JSON.stringify(body);
  return new Request(`https://example.com${path}`, init);
}

function makeEnv() {
  return {
    KV_ANALYTICS: {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      list: vi.fn().mockResolvedValue({ keys: [] }),
    },
  };
}

function makeTenant(env, siteId = 'test-site') {
  const kv = env.KV_ANALYTICS;
  return {
    siteId,
    kvGet: vi.fn((k, t) => kv.get(k, t)),
    kvPut: vi.fn((k, v, o) => kv.put(k, v, o)),
    kvDelete: vi.fn((k) => kv.delete?.(k)),
    historyGet: vi.fn().mockResolvedValue(null),
    historyPut: vi.fn().mockResolvedValue(undefined),
    historyDelete: vi.fn().mockResolvedValue(undefined),
    historyList: vi.fn().mockResolvedValue({ keys: [] }),
    getSiteUrl: () => `https://${siteId}.example.com`,
  };
}

describe('admin /admin/cron-status', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('returns cron timestamps for each tenant', async () => {
    listAllTenants.mockResolvedValue(['tenantA', 'tenantB']);
    const tenantA = {
      siteId: 'tenantA', domain: 'a.example.com',
      kvGet: vi.fn().mockResolvedValue('2026-03-08T01:00:00Z'),
    };
    const tenantB = {
      siteId: 'tenantB', domain: 'b.example.com',
      kvGet: vi.fn().mockResolvedValue(null),
    };
    resolveTenantContextForSite
      .mockResolvedValueOnce(tenantA)
      .mockResolvedValueOnce(tenantB);
    const req = makeRequest('/admin/cron-status?format=json');
    const env = makeEnv();
    const resp = await handleDataManagementRoutes(req, env, () => true, makeTenant(env));
    const json = await resp.json();
    expect(resp.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.tenantStatus).toHaveProperty('tenantA');
    expect(json.tenantStatus.tenantA.daily).toBe('2026-03-08T01:00:00Z');
    expect(json.tenantStatus.tenantB.daily).toBeNull();
    // Verify stats are included
    expect(json.stats).toBeDefined();
    expect(json.pipelineHistory).toBeInstanceOf(Array);
  });

  it('handles errors resolving a tenant gracefully', async () => {
    listAllTenants.mockResolvedValue(['tenantX']);
    resolveTenantContextForSite.mockRejectedValue(new Error('nope'));
    const req = makeRequest('/admin/cron-status?format=json');
    const env = makeEnv();
    const resp = await handleDataManagementRoutes(req, env, () => true, makeTenant(env));
    const json = await resp.json();
    expect(resp.status).toBe(200);
    expect(json.ok).toBe(true);
    // The fallback tenant has siteId='tenantX' and kvGet stub returning null
    expect(json.tenantStatus.tenantX).toBeDefined();
  });

  it('renders an HTML dashboard when accessed without format=json', async () => {
    listAllTenants.mockResolvedValue(['t1']);
    const tenant = {
      siteId: 't1', domain: 't1.example.com',
      kvGet: vi.fn().mockResolvedValue('2026-03-08T01:00:00Z'),
    };
    resolveTenantContextForSite.mockResolvedValue(tenant);
    const req = makeRequest('/admin/cron-status');
    const env = makeEnv();
    const resp = await handleDataManagementRoutes(req, env, () => true, makeTenant(env));
    const text = await resp.text();
    expect(resp.status).toBe(200);
    expect(resp.headers.get('Content-Type')).toContain('text/html');
    expect(text).toMatch(/<table/);
    expect(text).toMatch(/Pipeline Status Dashboard/);
    expect(text).toMatch(/t1\.example\.com/);
  });

  it('includes last error message in HTML when present', async () => {
    listAllTenants.mockResolvedValue(['t2']);
    const tenant = {
      siteId: 't2', domain: 't2.example.com',
      kvGet: vi.fn()
        .mockResolvedValueOnce('2026-03-08T01:00:00Z')  // daily
        .mockResolvedValueOnce(null)                       // weekly
        .mockResolvedValueOnce(null)                       // monthly
        .mockResolvedValueOnce('something broke')          // error
    };
    resolveTenantContextForSite.mockResolvedValue(tenant);
    const req = makeRequest('/admin/cron-status');
    const env = makeEnv();
    const resp = await handleDataManagementRoutes(req, env, () => true, makeTenant(env));
    const text = await resp.text();
    expect(text).toMatch(/something broke/);
  });
});
