import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handleTenantRoutes } from '../../src/tenancy/tenant-api.mjs';
import { createD1Harness } from '../helpers/credit-test-utils.mjs';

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
    APP_URL: 'https://visibility.clodo.dev',
    DEPLOY_MODE: 'saas',
    ADMIN_TOKEN: 'test-admin-token',
    ...overrides
  };
}

function makeRequest(method, path, body = null, extraHeaders = {}) {
  const opts = { method, headers: { 'Content-Type': 'application/json', ...extraHeaders } };
  if (body) opts.body = JSON.stringify(body);
  return new Request(`https://visibility.clodo.dev${path}`, opts);
}

// ─── Tests ────────────────────────────────────────────────────────────────

describe('Tenant API', () => {
  let env;
  let d1Harness;

  beforeEach(() => {
    env = createMockEnv();
  });

  afterEach(async () => {
    await d1Harness?.dispose?.();
    d1Harness = null;
  });

  describe('POST /api/tenants', () => {
    it('registers a new tenant', async () => {
      const request = makeRequest('POST', '/api/tenants', {
        siteId: 'new-site',
        domain: 'new.example.com',
        tier: 'growth'
      }, {
        Authorization: 'Bearer test-admin-token',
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

    it('persists mobile onboarding fields when provided', async () => {
      const request = makeRequest('POST', '/api/tenants', {
        siteId: 'mobile-site',
        domain: 'mobile.example.com',
        tier: 'growth',
        mobile: {
          pwaEnabled: true,
          pwaName: 'Partner Mobile',
          pwaShortName: 'PMobile',
          pwaIconUrl192: 'https://cdn.partner.com/icon-192.png',
          pwaIconUrl512: 'https://cdn.partner.com/icon-512.png',
          pwaThemeColor: '#2244aa',
          pushSenderName: 'Partner Alerts',
          pushVapidPublicKey: 'PUSH_VAPID_PUBLIC_KEY_PARTNER',
          appStoreName: 'Partner App',
          appStoreDeveloper: 'Partner LLC',
          appStoreId: '123456789',
          playStoreId: 'com.partner.app'
        }
      }, {
        Authorization: 'Bearer test-admin-token',
      });

      const response = await handleTenantRoutes(request, env);
      expect(response.status).toBe(201);

      const savedConfigRaw = env.KV_ANALYTICS._store['customer-config:mobile-site'];
      expect(savedConfigRaw).toBeDefined();
      const savedConfig = JSON.parse(savedConfigRaw);
      expect(savedConfig.mobile.pwaEnabled).toBe(true);
      expect(savedConfig.mobile.pwaName).toBe('Partner Mobile');
      expect(savedConfig.mobile.pushVapidPublicKey).toBe('PUSH_VAPID_PUBLIC_KEY_PARTNER');
      expect(savedConfig.mobile.appStoreDeveloper).toBe('Partner LLC');
    });

    it('rejects missing siteId', async () => {
      const request = makeRequest('POST', '/api/tenants', { domain: 'test.com' }, {
        Authorization: 'Bearer test-admin-token',
      });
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
      const request = makeRequest('GET', '/api/tenants', null, {
        Authorization: 'Bearer test-admin-token',
      });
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
      const request = makeRequest('GET', '/api/tenants/mysite', null, {
        Authorization: 'Bearer test-admin-token',
      });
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
      const request = makeRequest('DELETE', '/api/tenants/old-site', null, {
        Authorization: 'Bearer test-admin-token',
      });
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

  describe('GET/PUT /api/tenants/:id/domain-control', () => {
    it('updates and normalizes domain-control settings', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
        }
      });
      const request = makeRequest('PUT', '/api/tenants/site-1/domain-control', {
        appHostname: 'https://app.clientbrand.com',
        appOrigin: 'https://app.clientbrand.com/',
        docsUrl: 'help.clientbrand.com',
        supportEmail: 'support@clientbrand.com',
        sendingDomain: 'updates.clientbrand.com',
        domainStatus: 'pending_dns',
        sslStatus: 'provisioning',
        emailAuthStatus: 'active',
      }, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.domainControl.appHostname).toBe('app.clientbrand.com');
      expect(data.domainControl.appOrigin).toBe('https://app.clientbrand.com');
      expect(data.dnsRecords.length).toBeGreaterThan(0);
      expect(data.emailDnsRecords.length).toBeGreaterThan(0);
    });

    it('returns a summarized readiness view for a tenant', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
            domainControl: {
              appHostname: 'app.clientbrand.com',
              appOrigin: 'https://app.clientbrand.com',
              docsUrl: 'https://help.clientbrand.com',
              sendingDomain: 'updates.clientbrand.com',
              domainStatus: 'active',
              sslStatus: 'active',
              emailAuthStatus: 'pending_dns',
            },
          }),
        }
      });
      const request = makeRequest('GET', '/api/tenants/site-1/domain-control', null, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.domainControl.appHostname).toBe('app.clientbrand.com');
      expect(data.readiness.domainReady).toBe(true);
      expect(data.readiness.sslReady).toBe(true);
      expect(data.readiness.brandedEmailReady).toBe(false);
      expect(Array.isArray(data.nextSteps)).toBe(true);
    });

    it('reconciles live domain-control automation and can persist refreshed statuses', async () => {
      env = createMockEnv({
        CLOUDFLARE_API_TOKEN: 'cf_test_token',
        CLOUDFLARE_ZONE_ID: 'zone_123',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_token',
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
            email: { provider: 'resend' },
            domainControl: {
              appHostname: 'app.clientbrand.com',
              appOrigin: 'https://app.clientbrand.com',
              sendingDomain: 'updates.clientbrand.com',
              domainStatus: 'pending_dns',
              sslStatus: 'pending_dns',
              emailAuthStatus: 'pending_dns',
            },
          }),
        }
      });

      const originalFetch = global.fetch;
      global.fetch = vi.fn(async (url) => {
        const href = String(url);
        if (href.includes('/custom_hostnames')) {
          return new Response(JSON.stringify({
            result: [{ hostname: 'app.clientbrand.com', status: 'active', ssl: { status: 'active' } }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (href.includes('api.resend.com/domains/')) {
          return new Response(JSON.stringify({
            domain: {
              name: 'updates.clientbrand.com',
              status: 'verified',
              records: [{ type: 'TXT', name: 'updates.clientbrand.com', value: 'v=spf1 include:amazonses.com ~all' }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      });

      try {
        const response = await handleTenantRoutes(
          makeRequest('POST', '/api/tenants/site-1/domain-control/reconcile?apply=1', { apply: true }, {
            Authorization: 'Bearer test-admin-token',
          }),
          env
        );
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.success).toBe(true);
        expect(data.applied).toBe(true);
        expect(data.domainControl.domainStatus).toBe('active');
        expect(data.domainControl.sslStatus).toBe('active');
        expect(data.domainControl.emailAuthStatus).toBe('active');
        expect(data.automation.customHostname.hostnameFound).toBe(true);
      } finally {
        global.fetch = originalFetch;
      }
    });
  });

  describe('GET/PUT /api/tenants/:id/isolation', () => {
    it('updates and summarizes tenant hierarchy and learning policy', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
        }
      });

      const request = makeRequest('PUT', '/api/tenants/site-1/isolation', {
        organizationId: 'acme-group',
        tenantRole: 'master',
        subtenantIds: ['acme-us', 'acme-eu'],
        dataIsolationMode: 'shared_aggregates',
        crossTenantLearningMode: 'anonymized_aggregates',
        allowBenchmarking: true,
      }, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.tenantIsolation.tenantRole).toBe('master');
      expect(data.hierarchy.subtenantCount).toBe(2);
      expect(data.learning.enabled).toBe(true);
      expect(data.privacy.strictIsolation).toBe(false);
    });
  });

  describe('GET/PUT /api/tenants/:id/auth-identity', () => {
    it('updates and summarizes tenant auth identity policy', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
        }
      });

      const request = makeRequest('PUT', '/api/tenants/site-1/auth-identity', {
        ssoMode: 'oidc',
        oidcDiscoveryUrl: 'https://login.clientbrand.com/.well-known/openid-configuration',
        oidcClientIdSecret: 'OIDC_CLIENT_ID',
        mfaEnforcement: 'required',
        sessionCookieDomain: 'app.clientbrand.com',
        sessionCookieSameSite: 'none',
        auditExportFormat: 'jsonl',
        roleDefinitions: [
          { id: 'partner_admin', label: 'Partner Admin', permissions: ['tenant.manage', 'auth.manage'] },
        ],
        customPermissions: ['reports.export'],
      }, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.authIdentity.ssoMode).toBe('oidc');
      expect(data.sso.ready).toBe(true);
      expect(data.branding.mfaRequired).toBe(true);
      expect(data.sessions.domainScoped).toBe(true);
      expect(data.accessControl.customRoleCount).toBeGreaterThanOrEqual(1);
      expect(data.audit.siemCompatible).toBe(true);
    });
  });

  describe('GET/PUT /api/tenants/:id/communications', () => {
    it('updates and summarizes tenant communications controls', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
        }
      });

      const request = makeRequest('PUT', '/api/tenants/site-1/communications', {
        email: {
          senderDisplayName: 'ClientBrand Success',
          replyToAddress: 'support@clientbrand.com',
          suppressPlatformFooter: true,
          templates: {
            onboarding: { subject: 'Welcome to ClientBrand' },
            billing: { subject: 'ClientBrand billing update' },
          },
        },
        inApp: {
          suppressVendorMessages: true,
          bannerStyle: 'minimal',
          setupBannerTitle: 'Complete your ClientBrand setup',
        },
        webhooks: {
          eventNameMode: 'partner_safe',
          eventNamespace: 'clientbrand',
          publicSenderName: 'ClientBrand API',
        },
        push: {
          enabled: true,
          provider: 'fcm',
          senderName: 'ClientBrand',
          iconUrl: 'https://cdn.clientbrand.com/icon.png',
          deepLinkBaseUrl: 'https://app.clientbrand.com/my',
        },
      }, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.communications.email.senderDisplayName).toBe('ClientBrand Success');
      expect(data.inApp.suppressVendorMessages).toBe(true);
      expect(data.webhooks.sampleEventName).toBe('clientbrand.message.sent');
      expect(data.push.ready).toBe(true);
    });
  });

  describe('GET/PUT /api/tenants/:id/billing-reseller', () => {
    it('updates reseller billing controls and exposes readiness summary', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
        }
      });

      const response = await handleTenantRoutes(
        makeRequest('PUT', '/api/tenants/site-1/billing-reseller', {
          mode: 'reseller',
          vendorVisibility: 'hidden',
          portalMode: 'external',
          partnerPortalUrl: 'https://billing.clientbrand.com',
          partnerSupportEmail: 'billing@clientbrand.com',
          resellerMarginMode: 'fixed_pct',
          defaultMarkupPercent: 30,
          usageReportingEnabled: true,
          downstreamInvoiceFormat: 'csv',
          usagePricing: {
            baseMonthlyCents: 1500,
            aiCallCents: 25,
            ai1kTokenCents: 8,
          },
        }, {
          Authorization: 'Bearer test-admin-token',
        }),
        env
      );
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.billingReseller.mode).toBe('reseller');
      expect(data.portal.whiteLabeled).toBe(true);
      expect(data.margins.enabled).toBe(true);
      expect(data.usageReporting.enabled).toBe(true);
    });

    it('persists a D1-backed reseller pricebook and records invoice exports', async () => {
      d1Harness = await createD1Harness('DB');
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

      env = createMockEnv({
        DB: d1Harness.db,
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
            billingReseller: {
              mode: 'reseller',
              vendorVisibility: 'hidden',
              portalMode: 'external',
              partnerPortalUrl: 'https://billing.clientbrand.com',
              partnerSupportEmail: 'billing@clientbrand.com',
              resellerMarginMode: 'custom_pricebook',
              usageReportingEnabled: true,
              downstreamInvoiceFormat: 'json',
            },
          }),
          [`site-1:usage:ai:${monthKey}`]: JSON.stringify({ calls: 42, tokens: 10000 }),
        }
      });

      const savePriceBookResponse = await handleTenantRoutes(
        makeRequest('PUT', '/api/tenants/site-1/billing-reseller/pricebook', {
          name: 'Partner Gold Book',
          currency: 'USD',
          status: 'active',
          lineItems: [
            { metricCode: 'base_monthly', unitPriceCents: 1800, billingUnit: 'month' },
            { metricCode: 'ai_call', unitPriceCents: 12, includedUnits: 10, billingUnit: 'call' },
            { metricCode: 'ai_1k_token', unitPriceCents: 7, billingUnit: '1k_tokens' },
          ],
        }, {
          Authorization: 'Bearer test-admin-token',
        }),
        env
      );
      const priceBookData = await savePriceBookResponse.json();

      expect(savePriceBookResponse.status).toBe(200);
      expect(priceBookData.priceBook.id).toBeDefined();
      expect(priceBookData.priceBook.status).toBe('active');

      const exportResponse = await handleTenantRoutes(
        makeRequest('POST', '/api/tenants/site-1/billing-reseller/invoice-exports', {
          periodStart: `${monthKey}-01`,
          periodEnd: `${monthKey}-28`,
          invoiceFormat: 'json',
        }, {
          Authorization: 'Bearer test-admin-token',
        }),
        env
      );
      const exportData = await exportResponse.json();

      expect(exportResponse.status).toBe(201);
      expect(exportData.invoiceExport.id).toBeDefined();
      expect(exportData.invoiceExport.estimatedRetailCents).toBeGreaterThan(0);
      expect(exportData.invoiceExport.status).toBe('generated');

      const listResponse = await handleTenantRoutes(
        makeRequest('GET', '/api/tenants/site-1/billing-reseller/invoice-exports', null, {
          Authorization: 'Bearer test-admin-token',
        }),
        env
      );
      const listData = await listResponse.json();

      expect(listResponse.status).toBe(200);
      expect(listData.exports.length).toBeGreaterThan(0);
      expect(listData.exports[0].priceBookId).toBe(priceBookData.priceBook.id);

      const csvDownloadResponse = await handleTenantRoutes(
        makeRequest(
          'GET',
          `/api/tenants/site-1/billing-reseller/invoice-exports/${exportData.invoiceExport.id}/download?format=csv`,
          null,
          {
            Authorization: 'Bearer test-admin-token',
          }
        ),
        env
      );
      const csvBody = await csvDownloadResponse.text();

      expect(csvDownloadResponse.status).toBe(200);
      expect(csvDownloadResponse.headers.get('Content-Type')).toContain('text/csv');
      expect(csvDownloadResponse.headers.get('Content-Disposition')).toContain('.csv');
      expect(csvBody).toContain('Invoice Number,Site ID');
      expect(csvBody).toContain(exportData.exportPayload.invoiceNumber);

      const pdfDownloadResponse = await handleTenantRoutes(
        makeRequest(
          'GET',
          `/api/tenants/site-1/billing-reseller/invoice-exports/${exportData.invoiceExport.id}/download?format=pdf`,
          null,
          {
            Authorization: 'Bearer test-admin-token',
          }
        ),
        env
      );
      const pdfBytes = new Uint8Array(await pdfDownloadResponse.arrayBuffer());

      expect(pdfDownloadResponse.status).toBe(200);
      expect(pdfDownloadResponse.headers.get('Content-Type')).toContain('application/pdf');
      expect(pdfDownloadResponse.headers.get('Content-Disposition')).toContain('.pdf');
      expect(new TextDecoder().decode(pdfBytes.slice(0, 8))).toContain('%PDF-1.');
    });
  });

  describe('GET /api/tenants/:id/auth-events/export', () => {
    it('exports auth audit events as jsonl for SIEM ingestion', async () => {
      const today = new Date().toISOString().split('T')[0];
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          [`site-1:oauth:audit:${today}`]: JSON.stringify([
            {
              timestamp: `${today}T10:00:00.000Z`,
              action: 'initiate',
              provider: 'gsc',
              userId: 'owner@site1.com',
              success: true,
              details: { flow: 'oauth' },
              metadata: { subsystem: 'oauth' },
            },
          ]),
        }
      });

      const response = await handleTenantRoutes(
        makeRequest('GET', '/api/tenants/site-1/auth-events/export?format=jsonl&days=1', null, {
          Authorization: 'Bearer test-admin-token',
        }),
        env
      );
      const body = await response.text();

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('application/x-ndjson');
      expect(body).toContain('"action":"initiate"');
      expect(body).toContain('"provider":"gsc"');
    });
  });

  describe('GET /api/tenants/:id/config-history', () => {
    it('returns recent audited config revisions for a tenant', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
        }
      });

      const updateRequest = makeRequest(
        'PUT',
        '/api/tenants/site-1/domain-control',
        {
          appHostname: 'app.clientbrand.com',
          appOrigin: 'https://app.clientbrand.com',
          domainStatus: 'pending_dns',
        },
        {
          Authorization: 'Bearer test-admin-token',
          'X-Actor-Email': 'ops@test.com',
          'X-Request-Id': 'req-config-history',
        }
      );
      await handleTenantRoutes(updateRequest, env);

      const historyRequest = makeRequest('GET', '/api/tenants/site-1/config-history?limit=5', null, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(historyRequest, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.count).toBeGreaterThan(0);
      expect(data.revisions[0].actor).toBe('ops@test.com');
      expect(data.revisions.some((entry) => entry.scope === 'domain-control')).toBe(true);
      expect(data.revisions[0].before).toBeUndefined();
      expect(data.revisions[0].after).toBeUndefined();
    });

    it('rolls back a tenant config revision to its previous snapshot', async () => {
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
            domainControl: {
              appHostname: 'old.clientbrand.com',
              appOrigin: 'https://old.clientbrand.com',
              domainStatus: 'active',
            },
          }),
        }
      });

      await handleTenantRoutes(
        makeRequest(
          'PUT',
          '/api/tenants/site-1/domain-control',
          {
            appHostname: 'new.clientbrand.com',
            appOrigin: 'https://new.clientbrand.com',
            domainStatus: 'pending_dns',
          },
          {
            Authorization: 'Bearer test-admin-token',
            'X-Actor-Email': 'ops@test.com',
            'X-Request-Id': 'req-config-rollback',
          }
        ),
        env
      );

      const historyResponse = await handleTenantRoutes(
        makeRequest('GET', '/api/tenants/site-1/config-history?limit=5', null, {
          Authorization: 'Bearer test-admin-token',
        }),
        env
      );
      const historyData = await historyResponse.json();
      const revisionId = historyData.revisions[0].revisionId;

      const rollbackResponse = await handleTenantRoutes(
        makeRequest(
          'POST',
          `/api/tenants/site-1/config-history/${revisionId}/rollback`,
          { restoreMode: 'before' },
          {
            Authorization: 'Bearer test-admin-token',
            'X-Actor-Email': 'ops@test.com',
          }
        ),
        env
      );
      const rollbackData = await rollbackResponse.json();

      expect(rollbackResponse.status).toBe(200);
      expect(rollbackData.success).toBe(true);
      expect(rollbackData.restoreMode).toBe('before');

      const restoredResponse = await handleTenantRoutes(makeRequest('GET', '/api/tenants/site-1/domain-control', null, {
        Authorization: 'Bearer test-admin-token',
      }), env);
      const restoredData = await restoredResponse.json();
      expect(restoredData.domainControl.appHostname).toBe('old.clientbrand.com');
    });
  });

  describe('session-backed tenant owner access', () => {
    it('allows an authenticated instance owner to review config history and run reconcile actions', async () => {
      env = createMockEnv({
        WEBMASTER_EMAIL: 'owner@test.com',
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: {
              id: 'site-1',
              domain: 'site1.com',
              siteUrl: 'sc-domain:site1.com',
              name: 'Site 1',
              ownerEmail: 'owner@test.com',
            },
            domainControl: {
              appHostname: 'app.clientbrand.com',
              appOrigin: 'https://app.clientbrand.com',
              domainStatus: 'pending_dns',
              sslStatus: 'pending_dns',
            },
          }),
          'session:session-owner': JSON.stringify({ email: 'owner@test.com' }),
        }
      });

      await handleTenantRoutes(
        makeRequest('PUT', '/api/tenants/site-1/domain-control', {
          appHostname: 'app.clientbrand.com',
          appOrigin: 'https://app.clientbrand.com',
          domainStatus: 'pending_dns',
        }, {
          Cookie: '__session=session-owner',
          Origin: 'https://visibility.clodo.dev',
        }),
        env
      );

      const historyResp = await handleTenantRoutes(
        makeRequest('GET', '/api/tenants/site-1/config-history?limit=5', null, {
          Cookie: '__session=session-owner',
          Origin: 'https://visibility.clodo.dev',
        }),
        env
      );
      const reconcileResp = await handleTenantRoutes(
        makeRequest('POST', '/api/tenants/site-1/domain-control/reconcile?apply=1', { apply: true }, {
          Cookie: '__session=session-owner',
          Origin: 'https://visibility.clodo.dev',
          'X-Actor-Email': 'owner@test.com',
        }),
        env
      );

      expect(historyResp.status).toBe(200);
      expect(reconcileResp.status).toBe(200);
    });

    it('rejects a non-owner session when attempting tenant mutations', async () => {
      env = createMockEnv({
        WEBMASTER_EMAIL: 'owner@test.com',
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
          'session:session-user': JSON.stringify({ email: 'member@test.com' }),
        }
      });

      const response = await handleTenantRoutes(
        makeRequest('PUT', '/api/tenants/site-1/domain-control', {
          appHostname: 'app.clientbrand.com',
          appOrigin: 'https://app.clientbrand.com',
        }, {
          Cookie: '__session=session-user',
          Origin: 'https://visibility.clodo.dev',
        }),
        env
      );
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.error).toMatch(/instance owner|permission/i);
    });
  });

  describe('session-backed tenant owner access', () => {
    it('allows an authenticated instance owner to review config history and run reconcile actions', async () => {
      env = createMockEnv({
        WEBMASTER_EMAIL: 'owner@test.com',
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: {
              id: 'site-1',
              domain: 'site1.com',
              siteUrl: 'sc-domain:site1.com',
              name: 'Site 1',
              ownerEmail: 'owner@test.com',
            },
            domainControl: {
              appHostname: 'app.clientbrand.com',
              appOrigin: 'https://app.clientbrand.com',
              domainStatus: 'pending_dns',
              sslStatus: 'pending_dns',
            },
          }),
          'session:session-owner': JSON.stringify({ email: 'owner@test.com' }),
        }
      });

      await handleTenantRoutes(
        makeRequest('PUT', '/api/tenants/site-1/domain-control', {
          appHostname: 'app.clientbrand.com',
          appOrigin: 'https://app.clientbrand.com',
          domainStatus: 'pending_dns',
        }, {
          Cookie: '__session=session-owner',
          Origin: 'https://visibility.clodo.dev',
        }),
        env
      );

      const historyResp = await handleTenantRoutes(
        makeRequest('GET', '/api/tenants/site-1/config-history?limit=5', null, {
          Cookie: '__session=session-owner',
          Origin: 'https://visibility.clodo.dev',
        }),
        env
      );
      const reconcileResp = await handleTenantRoutes(
        makeRequest('POST', '/api/tenants/site-1/domain-control/reconcile?apply=1', { apply: true }, {
          Cookie: '__session=session-owner',
          Origin: 'https://visibility.clodo.dev',
          'X-Actor-Email': 'owner@test.com',
        }),
        env
      );

      expect(historyResp.status).toBe(200);
      expect(reconcileResp.status).toBe(200);
    });

    it('rejects a non-owner session when attempting tenant mutations', async () => {
      env = createMockEnv({
        WEBMASTER_EMAIL: 'owner@test.com',
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', domain: 'site1.com', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
          }),
          'session:session-user': JSON.stringify({ email: 'member@test.com' }),
        }
      });

      const response = await handleTenantRoutes(
        makeRequest('PUT', '/api/tenants/site-1/domain-control', {
          appHostname: 'app.clientbrand.com',
          appOrigin: 'https://app.clientbrand.com',
        }, {
          Cookie: '__session=session-user',
          Origin: 'https://visibility.clodo.dev',
        }),
        env
      );
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.error).toMatch(/instance owner|permission/i);
    });
  });

  describe('GET /api/tenants/:id/usage', () => {
    it('returns AI usage and reseller-ready billing estimates for a tenant', async () => {
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      env = createMockEnv({
        kvData: {
          'tenant-registry:site-1': JSON.stringify({ siteId: 'site-1', tier: 'pro' }),
          'customer-config:site-1': JSON.stringify({
            site: { id: 'site-1', domain: 'site1.com', siteUrl: 'sc-domain:site1.com', name: 'Site 1' },
            billingReseller: {
              mode: 'reseller',
              resellerMarginMode: 'fixed_pct',
              defaultMarkupPercent: 30,
              usageReportingEnabled: true,
              usagePricing: {
                baseMonthlyCents: 1500,
                aiCallCents: 25,
                ai1kTokenCents: 8,
              },
            },
          }),
          [`site-1:usage:ai:${monthKey}`]: JSON.stringify({ calls: 42, tokens: 10000 })
        }
      });
      const request = makeRequest('GET', '/api/tenants/site-1/usage', null, {
        Authorization: 'Bearer test-admin-token',
      });
      const response = await handleTenantRoutes(request, env);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.usage).toBeDefined();
      expect(data.billableEstimate).toBeDefined();
      expect(data.billableEstimate.estimatedRetailCents).toBeGreaterThan(0);
      expect(data.billableEstimate.estimatedMarginCents).toBeGreaterThanOrEqual(0);
    });
  });
});
