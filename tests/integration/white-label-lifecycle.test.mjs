import { describe, it, expect, vi } from 'vitest';
import { handleTenantRoutes } from '../../src/tenancy/tenant-api.mjs';

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const value = store[key];
      if (value === undefined) {
        return null;
      }
      return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value;
    }),
    put: vi.fn(async (key, value) => {
      store[key] = typeof value === 'string' ? value : JSON.stringify(value);
    }),
    delete: vi.fn(async (key) => {
      delete store[key];
    }),
    list: vi.fn(async ({ prefix = '', limit = 1000 } = {}) => ({
      keys: Object.keys(store)
        .filter((key) => key.startsWith(prefix))
        .slice(0, limit)
        .map((name) => ({ name })),
      list_complete: true,
    })),
    _store: store,
  };
}

function createMockEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(overrides.kvData || {}),
    KV_HISTORY: createMockKV(),
    R2_ANALYTICS: { get: vi.fn(), put: vi.fn(), list: vi.fn(), delete: vi.fn() },
    SITE_URL: 'sc-domain:test.com',
    APP_URL: 'https://visibility.clodo.dev',
    DEPLOY_MODE: 'saas',
    ADMIN_TOKEN: 'test-admin-token',
    ...overrides,
  };
}

function makeRequest(method, path, body = null, extraHeaders = {}) {
  const init = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  };

  if (body !== null) {
    init.body = JSON.stringify(body);
  }

  return new Request(`https://visibility.clodo.dev${path}`, init);
}

async function registerTenant(env, body) {
  return handleTenantRoutes(
    makeRequest('POST', '/api/tenants', body, {
      Authorization: 'Bearer test-admin-token',
      'X-Actor-Email': 'ops@test.com',
    }),
    env
  );
}

async function putTenantRoute(env, path, body, headers = {}) {
  return handleTenantRoutes(
    makeRequest('PUT', path, body, {
      Authorization: 'Bearer test-admin-token',
      'X-Actor-Email': 'ops@test.com',
      ...headers,
    }),
    env
  );
}

describe('white-label lifecycle integration', () => {
  it('covers master/subtenant white-label creation, deletion, recreation, and business-surface safety', async () => {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const env = createMockEnv({
      kvData: {
        [`master-tenant:usage:ai:${monthKey}`]: JSON.stringify({ calls: 85, tokens: 30000 }),
      },
    });

    let response = await registerTenant(env, {
      siteId: 'master-tenant',
      domain: 'master.example.com',
      hostname: 'app.master.example.com',
      name: 'Master Tenant',
      tier: 'pro',
    });
    expect(response.status).toBe(201);

    response = await registerTenant(env, {
      siteId: 'child-tenant',
      domain: 'child.example.com',
      hostname: 'app.child.example.com',
      name: 'Child Tenant',
      tier: 'growth',
    });
    expect(response.status).toBe(201);

    response = await putTenantRoute(env, '/api/tenants/master-tenant/domain-control', {
      appHostname: 'app.clientbrand.com',
      appOrigin: 'https://app.clientbrand.com',
      docsUrl: 'https://help.clientbrand.com',
      supportEmail: 'support@clientbrand.com',
      sendingDomain: 'updates.clientbrand.com',
      domainStatus: 'active',
      sslStatus: 'active',
      emailAuthStatus: 'active',
    });
    expect(response.status).toBe(200);

    response = await putTenantRoute(env, '/api/tenants/master-tenant/isolation', {
      organizationId: 'clientbrand-group',
      tenantRole: 'master',
      subtenantIds: ['child-tenant'],
      dataIsolationMode: 'shared_aggregates',
      crossTenantLearningMode: 'anonymized_aggregates',
      allowBenchmarking: true,
    });
    expect(response.status).toBe(200);

    response = await putTenantRoute(env, '/api/tenants/master-tenant/auth-identity', {
      ssoMode: 'oidc',
      oidcDiscoveryUrl: 'https://login.clientbrand.com/.well-known/openid-configuration',
      oidcClientIdSecret: 'OIDC_CLIENT_ID',
      mfaEnforcement: 'required',
      sessionCookieDomain: 'app.clientbrand.com',
      sessionCookieSameSite: 'none',
      auditExportFormat: 'jsonl',
    });
    expect(response.status).toBe(200);

    response = await putTenantRoute(env, '/api/tenants/master-tenant/communications', {
      email: {
        senderDisplayName: 'ClientBrand Success',
        replyToAddress: 'support@clientbrand.com',
        suppressPlatformFooter: true,
      },
      inApp: {
        suppressVendorMessages: true,
        bannerStyle: 'minimal',
        setupBannerTitle: 'Complete your ClientBrand setup',
      },
      webhooks: {
        eventNameMode: 'partner_safe',
        eventNamespace: 'clientbrand',
      },
      push: {
        enabled: true,
        provider: 'fcm',
        senderName: 'ClientBrand',
        iconUrl: 'https://cdn.clientbrand.com/icon.png',
        deepLinkBaseUrl: 'https://app.clientbrand.com/my',
      },
    });
    expect(response.status).toBe(200);

    response = await putTenantRoute(env, '/api/tenants/master-tenant/billing-reseller', {
      mode: 'reseller',
      vendorVisibility: 'hidden',
      portalMode: 'external',
      partnerPortalUrl: 'https://billing.clientbrand.com',
      partnerSupportEmail: 'billing@clientbrand.com',
      resellerMarginMode: 'fixed_pct',
      defaultMarkupPercent: 25,
      usageReportingEnabled: true,
      downstreamInvoiceFormat: 'csv',
      usagePricing: {
        baseMonthlyCents: 1800,
        aiCallCents: 12,
        ai1kTokenCents: 7,
      },
    });
    expect(response.status).toBe(200);

    const masterSnapshotResponse = await handleTenantRoutes(
      makeRequest('GET', '/api/tenants/master-tenant', null, {
        Authorization: 'Bearer test-admin-token',
      }),
      env
    );
    const masterSnapshot = await masterSnapshotResponse.json();

    expect(masterSnapshotResponse.status).toBe(200);
    expect(masterSnapshot.config.domainControl.appHostname).toBe('app.clientbrand.com');
    expect(masterSnapshot.config.tenantIsolation.tenantRole).toBe('master');
    expect(masterSnapshot.config.authIdentity.ssoMode).toBe('oidc');
    expect(masterSnapshot.config.communications.email.senderDisplayName).toBe('ClientBrand Success');
    expect(masterSnapshot.config.billingReseller.mode).toBe('reseller');

    const usageResponse = await handleTenantRoutes(
      makeRequest('GET', '/api/tenants/master-tenant/usage', null, {
        Authorization: 'Bearer test-admin-token',
      }),
      env
    );
    const usage = await usageResponse.json();

    expect(usageResponse.status).toBe(200);
    expect(usage.billableEstimate).toBeDefined();
    expect(usage.billableEstimate.estimatedRetailCents).toBeGreaterThan(0);

    const childBillingResponse = await handleTenantRoutes(
      makeRequest('GET', '/api/tenants/child-tenant/billing-reseller', null, {
        Authorization: 'Bearer test-admin-token',
      }),
      env
    );
    const childBilling = await childBillingResponse.json();

    expect(childBillingResponse.status).toBe(200);
    expect(childBilling.billingReseller.mode).toBe('direct');
    expect(childBilling.portal.whiteLabeled).toBe(false);

    const historyResponse = await handleTenantRoutes(
      makeRequest('GET', '/api/tenants/master-tenant/config-history?limit=10', null, {
        Authorization: 'Bearer test-admin-token',
      }),
      env
    );
    const history = await historyResponse.json();

    expect(historyResponse.status).toBe(200);
    expect(history.count).toBeGreaterThanOrEqual(5);
    expect(history.revisions.some((entry) => entry.scope === 'domain-control')).toBe(true);
    expect(history.revisions.some((entry) => entry.scope === 'tenant-isolation')).toBe(true);
    expect(history.revisions.some((entry) => entry.scope === 'auth-identity')).toBe(true);

    const deleteResponse = await handleTenantRoutes(
      makeRequest('DELETE', '/api/tenants/child-tenant', null, {
        Authorization: 'Bearer test-admin-token',
      }),
      env
    );
    const deleted = await deleteResponse.json();

    expect(deleteResponse.status).toBe(200);
    expect(deleted.success).toBe(true);
    expect(env.KV_ANALYTICS._store['tenant-map:app.child.example.com']).toBeUndefined();

    const recreateResponse = await registerTenant(env, {
      siteId: 'child-tenant',
      domain: 'reborn-child.example.com',
      hostname: 'reborn.child.example.com',
      name: 'Child Tenant Recreated',
      tier: 'pro',
    });
    const recreatedPayload = await recreateResponse.json();

    expect(recreateResponse.status).toBe(201);
    expect(recreatedPayload.success).toBe(true);

    const recreatedTenantResponse = await handleTenantRoutes(
      makeRequest('GET', '/api/tenants/child-tenant', null, {
        Authorization: 'Bearer test-admin-token',
      }),
      env
    );
    const recreatedTenant = await recreatedTenantResponse.json();

    expect(recreatedTenantResponse.status).toBe(200);
    expect(recreatedTenant.registry.active).toBe(true);
    expect(recreatedTenant.registry.domain).toBe('reborn-child.example.com');
    expect(recreatedTenant.config.site.domain).toBe('reborn-child.example.com');
    expect(recreatedTenant.config.billingReseller?.mode || 'direct').toBe('direct');
  });

  it('rejects non-owner white-label mutations during the lifecycle flow', async () => {
    const env = createMockEnv({
      kvData: {
        'tenant-registry:child-tenant': JSON.stringify({
          siteId: 'child-tenant',
          domain: 'child.example.com',
          hostname: 'app.child.example.com',
          active: true,
        }),
        'customer-config:child-tenant': JSON.stringify({
          site: {
            id: 'child-tenant',
            domain: 'child.example.com',
            siteUrl: 'sc-domain:child.example.com',
            name: 'Child Tenant',
            ownerEmail: 'child-owner@example.com',
          },
        }),
        'session:session-member': JSON.stringify({ email: 'member@example.com' }),
      },
    });

    const response = await handleTenantRoutes(
      makeRequest(
        'PUT',
        '/api/tenants/child-tenant/domain-control',
        {
          appHostname: 'app.evil-example.com',
          appOrigin: 'https://app.evil-example.com',
        },
        {
          Cookie: '__session=session-member',
          Origin: 'https://visibility.clodo.dev',
        }
      ),
      env
    );
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data.error).toMatch(/permission|owner/i);
  });
});
