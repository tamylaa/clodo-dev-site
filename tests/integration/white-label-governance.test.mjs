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

describe('white-label governance integration', () => {
    it('supports rollback and auth-audit export for branded tenant operations', async () => {
        const today = new Date().toISOString().split('T')[0];
        const env = createMockEnv({
            kvData: {
                'tenant-registry:master-tenant': JSON.stringify({
                    siteId: 'master-tenant',
                    domain: 'master.example.com',
                    hostname: 'app.master.example.com',
                    name: 'Master Tenant',
                    tier: 'pro',
                    active: true,
                }),
                'customer-config:master-tenant': JSON.stringify({
                    site: {
                        id: 'master-tenant',
                        domain: 'master.example.com',
                        siteUrl: 'sc-domain:master.example.com',
                        name: 'Master Tenant',
                    },
                    domainControl: {
                        appHostname: 'app.clientbrand.com',
                        appOrigin: 'https://app.clientbrand.com',
                        docsUrl: 'https://help.clientbrand.com',
                        supportEmail: 'support@clientbrand.com',
                        sendingDomain: 'updates.clientbrand.com',
                        domainStatus: 'active',
                        sslStatus: 'active',
                        emailAuthStatus: 'active',
                    },
                }),
                [`master-tenant:oauth:audit:${today}`]: JSON.stringify([
                    {
                        timestamp: `${today}T10:00:00.000Z`,
                        action: 'session_created',
                        provider: 'session',
                        userId: 'owner@clientbrand.com',
                        success: true,
                        details: { cookieDomain: 'app.clientbrand.com' },
                        metadata: { subsystem: 'session' },
                    },
                ]),
            },
        });

        let response = await handleTenantRoutes(
            makeRequest(
                'PUT',
                '/api/tenants/master-tenant/domain-control',
                {
                    appHostname: 'portal.clientbrand.com',
                    appOrigin: 'https://portal.clientbrand.com',
                    docsUrl: 'https://knowledge.clientbrand.com',
                    supportEmail: 'support@clientbrand.com',
                    sendingDomain: 'mailer.clientbrand.com',
                    domainStatus: 'pending_dns',
                    sslStatus: 'provisioning',
                    emailAuthStatus: 'pending_dns',
                },
                {
                    Authorization: 'Bearer test-admin-token',
                    'X-Actor-Email': 'ops@test.com',
                    'X-Request-Id': 'req-white-label-rollback',
                }
            ),
            env
        );
        expect(response.status).toBe(200);

        response = await handleTenantRoutes(
            makeRequest(
                'PUT',
                '/api/tenants/master-tenant/communications',
                {
                    email: {
                        senderDisplayName: 'ClientBrand Success',
                        replyToAddress: 'support@clientbrand.com',
                        suppressPlatformFooter: true,
                    },
                    inApp: {
                        suppressVendorMessages: true,
                        bannerStyle: 'minimal',
                        welcomeHeadline: 'Welcome to ClientBrand Ops',
                    },
                    webhooks: {
                        eventNameMode: 'partner_safe',
                        eventNamespace: 'clientbrand',
                    },
                },
                {
                    Authorization: 'Bearer test-admin-token',
                    'X-Actor-Email': 'ops@test.com',
                }
            ),
            env
        );
        expect(response.status).toBe(200);

        const historyResponse = await handleTenantRoutes(
            makeRequest('GET', '/api/tenants/master-tenant/config-history?limit=10', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const history = await historyResponse.json();

        expect(historyResponse.status).toBe(200);
        expect(history.count).toBeGreaterThanOrEqual(2);

        const domainRevision = history.revisions.find((entry) => entry.scope === 'domain-control');
        expect(domainRevision?.revisionId).toBeTruthy();

        const rollbackResponse = await handleTenantRoutes(
            makeRequest(
                'POST',
                `/api/tenants/master-tenant/config-history/${encodeURIComponent(domainRevision.revisionId)}/rollback`,
                { restoreMode: 'before' },
                {
                    Authorization: 'Bearer test-admin-token',
                    'X-Actor-Email': 'ops@test.com',
                }
            ),
            env
        );
        const rollback = await rollbackResponse.json();

        expect(rollbackResponse.status).toBe(200);
        expect(rollback.success).toBe(true);
        expect(rollback.restoreMode).toBe('before');

        const restoredDomainResponse = await handleTenantRoutes(
            makeRequest('GET', '/api/tenants/master-tenant/domain-control', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const restoredDomain = await restoredDomainResponse.json();

        expect(restoredDomainResponse.status).toBe(200);
        expect(restoredDomain.domainControl.appHostname).toBe('app.clientbrand.com');
        expect(restoredDomain.domainControl.emailAuthStatus).toBe('active');

        const authExportResponse = await handleTenantRoutes(
            makeRequest('GET', '/api/tenants/master-tenant/auth-events/export?format=jsonl&days=1', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const authExportBody = await authExportResponse.text();

        expect(authExportResponse.status).toBe(200);
        expect(authExportResponse.headers.get('Content-Type')).toContain('application/x-ndjson');
        expect(authExportBody).toContain('"provider":"session"');
        expect(authExportBody).toContain('"action":"session_created"');
        expect(authExportBody).toContain('"cookieDomain":"app.clientbrand.com"');
    });
});
