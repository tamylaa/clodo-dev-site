import { describe, expect, it, vi } from 'vitest';
import { handleTenantRoutes } from '../../src/tenancy/tenant-api.mjs';
import { handlePartnerListTenants } from '../../src/workers/routes/partner-routes.mjs';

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

describe('domain orchestration contract integration', () => {
    it('preserves split-domain consistency across update, reconcile, rollback, and partner projections', async () => {
        const env = createMockEnv();

        let response = await handleTenantRoutes(
            makeRequest('POST', '/api/tenants', {
                siteId: 'tenant-contract',
                domain: 'contract.example.com',
                hostname: 'app.contract.example.com',
                name: 'Contract Tenant',
                tier: 'pro',
            }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env
        );
        expect(response.status).toBe(201);

        response = await handleTenantRoutes(
            makeRequest('PUT', '/api/tenants/tenant-contract/domain-control', {
                appHostname: 'app.clientbrand.com',
                appOrigin: 'https://app.clientbrand.com',
                docsUrl: 'https://help.clientbrand.com',
                supportEmail: 'support@clientbrand.com',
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

        response = await handleTenantRoutes(
            makeRequest('POST', '/api/tenants/tenant-contract/domain-control/reconcile?apply=1', { apply: true }, {
                Authorization: 'Bearer test-admin-token',
                'X-Actor-Email': 'ops@test.com',
            }),
            env
        );
        const reconcilePayload = await response.json();
        expect(response.status).toBe(200);
        expect(reconcilePayload.applied).toBe(true);
        expect(reconcilePayload.runbook).toBeDefined();
        expect(Array.isArray(reconcilePayload.nextStepPayloads)).toBe(true);

        response = await handleTenantRoutes(
            makeRequest('PUT', '/api/tenants/tenant-contract/domain-control', {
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
            makeRequest('GET', '/api/tenants/tenant-contract/config-history?limit=10', null, {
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
                `/api/tenants/tenant-contract/config-history/${encodeURIComponent(latestDomainRevision.revisionId)}/rollback`,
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
            makeRequest('GET', '/api/tenants/tenant-contract', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const tenantSnapshot = await response.json();

        expect(response.status).toBe(200);
        expect(tenantSnapshot.config.domainControl.domainStatus).toBe('pending_dns');
        expect(tenantSnapshot.config.domainControl.sslStatus).toBe('provisioning');
        expect(tenantSnapshot.config.domainControl.emailAuthStatus).toBe('pending_dns');
        expect(tenantSnapshot.config.domainRouting.domainStatus).toBe('pending_dns');
        expect(tenantSnapshot.config.domainRouting.sslStatus).toBe('provisioning');
        expect(tenantSnapshot.config.domainBranding.emailAuthStatus).toBe('pending_dns');
        expect(tenantSnapshot.config.domainBranding.docsUrl).toBe('https://help.clientbrand.com');

        const partnerResponse = await handlePartnerListTenants(
            makeRequest('GET', '/api/partner/tenants', null, {
                Authorization: 'Bearer test-admin-token',
            }),
            env
        );
        const partnerData = await partnerResponse.json();
        const partnerTenant = partnerData.tenants.find((item) => item.id === 'tenant-contract');

        expect(partnerResponse.status).toBe(200);
        expect(partnerTenant).toBeDefined();
        expect(partnerTenant.branding.appHostname).toBe('app.clientbrand.com');
        expect(partnerTenant.branding.docsUrl).toBe('https://help.clientbrand.com');
        expect(partnerTenant.branding.supportEmail).toBe('support@clientbrand.com');
    });
});
