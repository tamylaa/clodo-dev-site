import { describe, expect, it, vi } from 'vitest';
import { handleTenantRoutes } from '../../src/tenancy/tenant-api.mjs';
import { handlePartnerTenantOffboard } from '../../src/workers/routes/partner-routes.mjs';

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

describe('provisioning resilience integration', () => {
    it('keeps last known domain-control state when live reconcile providers fail and supports rollback', async () => {
        const env = createMockEnv({
            CLOUDFLARE_API_TOKEN: 'cf_test_token',
            CLOUDFLARE_ZONE_ID: 'zone_123',
            EMAIL_PROVIDER: 'resend',
            RESEND_API_KEY: 're_test_token',
        });

        let response = await handleTenantRoutes(
            makeRequest('POST', '/api/tenants', {
                siteId: 'fault-tenant',
                domain: 'fault.example.com',
                hostname: 'app.fault.example.com',
                name: 'Fault Tenant',
                tier: 'pro',
            }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env
        );
        expect(response.status).toBe(201);

        response = await handleTenantRoutes(
            makeRequest('PUT', '/api/tenants/fault-tenant/domain-control', {
                appHostname: 'app.clientbrand.com',
                appOrigin: 'https://app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'pending_dns',
                sslStatus: 'provisioning',
                emailAuthStatus: 'pending_dns',
            }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env
        );
        expect(response.status).toBe(200);

        const originalFetch = global.fetch;
        global.fetch = vi.fn(async (url) => {
            const href = String(url);
            if (href.includes('/custom_hostnames') || href.includes('api.resend.com/domains/')) {
                return new Response(JSON.stringify({ error: 'provider unavailable' }), {
                    status: 503,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            return new Response(JSON.stringify({ error: 'unexpected url' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        });

        try {
            response = await handleTenantRoutes(
                makeRequest('POST', '/api/tenants/fault-tenant/domain-control/reconcile?apply=1', { apply: true }, {
                    Authorization: 'Bearer test-admin-token',
                    'X-Actor-Email': 'ops@test.com',
                }),
                env
            );
            const reconcilePayload = await response.json();

            expect(response.status).toBe(200);
            expect(reconcilePayload.success).toBe(true);
            expect(reconcilePayload.applied).toBe(true);
            expect(reconcilePayload.automation.customHostname.ok).toBe(false);
            expect(reconcilePayload.automation.emailAuth.ok).toBe(false);

            // On provider failure, persisted statuses should remain last-known-safe values.
            expect(reconcilePayload.domainControl.domainStatus).toBe('pending_dns');
            expect(reconcilePayload.domainControl.sslStatus).toBe('provisioning');
            expect(reconcilePayload.domainControl.emailAuthStatus).toBe('pending_dns');

            response = await handleTenantRoutes(
                makeRequest('PUT', '/api/tenants/fault-tenant/domain-control', {
                    domainStatus: 'error',
                    sslStatus: 'error',
                    emailAuthStatus: 'error',
                }, {
                    Authorization: 'Bearer test-admin-token',
                    'X-Actor-Email': 'ops@test.com',
                }),
                env
            );
            expect(response.status).toBe(200);

            response = await handleTenantRoutes(
                makeRequest('GET', '/api/tenants/fault-tenant/config-history?limit=10', null, {
                    Authorization: 'Bearer test-admin-token',
                }),
                env
            );
            const history = await response.json();
            expect(response.status).toBe(200);

            const latestDomainRevision = history.revisions.find((entry) => entry.scope === 'domain-control');
            expect(latestDomainRevision?.revisionId).toBeTruthy();

            response = await handleTenantRoutes(
                makeRequest(
                    'POST',
                    `/api/tenants/fault-tenant/config-history/${encodeURIComponent(latestDomainRevision.revisionId)}/rollback`,
                    { restoreMode: 'before' },
                    {
                        Authorization: 'Bearer test-admin-token',
                        'X-Actor-Email': 'ops@test.com',
                    }
                ),
                env
            );
            expect(response.status).toBe(200);

            response = await handleTenantRoutes(
                makeRequest('GET', '/api/tenants/fault-tenant/domain-control', null, {
                    Authorization: 'Bearer test-admin-token',
                }),
                env
            );
            const restored = await response.json();
            expect(response.status).toBe(200);
            expect(restored.domainControl.domainStatus).toBe('pending_dns');
            expect(restored.domainControl.sslStatus).toBe('provisioning');
            expect(restored.domainControl.emailAuthStatus).toBe('pending_dns');
        } finally {
            global.fetch = originalFetch;
        }
    });

    it('offboards with purgeSkipped=false and validates cleanup across registry, mapping, config, history, and events', async () => {
        const env = createMockEnv();

        let response = await handleTenantRoutes(
            makeRequest('POST', '/api/tenants', {
                siteId: 'cleanup-tenant',
                domain: 'cleanup.example.com',
                hostname: 'app.cleanup.example.com',
                name: 'Cleanup Tenant',
                tier: 'growth',
            }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env
        );
        expect(response.status).toBe(201);

        response = await handleTenantRoutes(
            makeRequest('PUT', '/api/tenants/cleanup-tenant/domain-control', {
                appHostname: 'app.cleanup.example.com',
                appOrigin: 'https://app.cleanup.example.com',
                domainStatus: 'active',
                sslStatus: 'active',
            }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env
        );
        expect(response.status).toBe(200);

        // Ensure config-history exists pre-offboard and remains queryable post-offboard.
        response = await handleTenantRoutes(
            makeRequest('GET', '/api/tenants/cleanup-tenant/config-history?limit=10', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const preHistory = await response.json();
        expect(response.status).toBe(200);
        expect(preHistory.count).toBeGreaterThan(0);

        response = await handlePartnerTenantOffboard(
            makeRequest('POST', '/api/partner/tenants/cleanup-tenant/offboard', {
                consent: true,
                confirmPhrase: 'OFFBOARD cleanup-tenant',
                purgeSkipped: false,
                exportAcknowledged: true,
            }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env,
            'cleanup-tenant',
            { waitUntil: vi.fn() }
        );
        const offboard = await response.json();

        expect(response.status).toBe(200);
        expect(offboard.ok).toBe(true);
        expect(offboard.status).toBe('deactivated');

        const registry = JSON.parse(env.KV_ANALYTICS._store['tenant-registry:cleanup-tenant']);
        expect(registry.active).toBe(false);

        // Hostname mapping should be removed for deactivated tenant.
        expect(env.KV_ANALYTICS._store['tenant-map:app.cleanup.example.com']).toBeUndefined();

        // Config key should remain available for auditability/handoff flows.
        expect(env.KV_ANALYTICS._store['customer-config:cleanup-tenant']).toBeDefined();

        // Offboarding event record should be stored.
        const offboardingKeys = Object.keys(env.KV_ANALYTICS._store).filter((key) =>
            key.startsWith('tenant-offboarding:cleanup-tenant:')
        );
        expect(offboardingKeys.length).toBeGreaterThan(0);

        // Config history remains accessible after deactivation for cleanup/audit traceability.
        response = await handleTenantRoutes(
            makeRequest('GET', '/api/tenants/cleanup-tenant/config-history?limit=10', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const postHistory = await response.json();

        expect(response.status).toBe(200);
        expect(postHistory.count).toBeGreaterThanOrEqual(preHistory.count);
    });
});
