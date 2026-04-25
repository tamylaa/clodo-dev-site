import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveTenantContextForSiteMock = vi.fn(async (_env, siteId) => ({
    siteId,
    config: {},
    kvPut: vi.fn(async () => { }),
}));
const acquireExtractionLockMock = vi.fn(async () => ({ acquired: true, token: 'lock-token' }));
const releaseExtractionLockMock = vi.fn(async () => { });
const executeWorkflowMock = vi.fn(async () => ({}));

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
    getDeployMode: (env) => (env.DEPLOY_MODE || 'dedicated').toLowerCase(),
    resolveTenantContextForSite: (...args) => resolveTenantContextForSiteMock(...args),
}));

vi.mock('../../src/materialization/cockpit-extraction-state.mjs', () => ({
    buildCockpitVariantKey: (siteUrl, days) => `variant:${siteUrl}:${days}`,
    acquireExtractionLock: (...args) => acquireExtractionLockMock(...args),
    releaseExtractionLock: (...args) => releaseExtractionLockMock(...args),
}));

vi.mock('../../src/ai/analytics-orchestrator.mjs', () => ({
    createAnalyticsOrchestrator: vi.fn(() => ({
        executeWorkflow: executeWorkflowMock,
    })),
}));

import {
    extractDomainFromSiteUrl,
    mirrorConsolidatedDataToTenant,
    resolveTenantContextForSiteUrl,
    scheduleTenantAnalysisSync,
} from '../../src/tenancy/site-tenant-resolution.mjs';

describe('site-tenant-resolution', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('extracts normalized domains from GSC and URL site formats', () => {
        expect(extractDomainFromSiteUrl('sc-domain:productbees.com')).toBe('productbees.com');
        expect(extractDomainFromSiteUrl('https://ProductBees.com/store/')).toBe('productbees.com');
    });

    it('resolves mapped tenant ids from site URLs in saas mode', async () => {
        const env = {
            DEPLOY_MODE: 'saas',
            KV_ANALYTICS: {
                get: vi.fn(async (key) => (key === 'tenant-map:productbees.com' ? 'productbees.com' : null)),
            },
        };

        const tenant = await resolveTenantContextForSiteUrl(env, 'sc-domain:productbees.com');

        expect(resolveTenantContextForSiteMock).toHaveBeenCalledWith(env, 'productbees.com');
        expect(tenant.siteId).toBe('productbees.com');
    });

    it('mirrors consolidated data into tenant-scoped KV with provenance metadata', async () => {
        const kvPut = vi.fn(async () => { });
        const tenant = { kvPut };
        const consolidated = { summary: { clicks: 12 } };

        await mirrorConsolidatedDataToTenant({ KV_ANALYTICS: {} }, tenant, consolidated, {
            siteUrl: 'sc-domain:productbees.com',
            days: 90,
            source: 'user-cockpit',
        });

        expect(kvPut).toHaveBeenCalledWith(
            'latest-consolidated',
            expect.stringContaining('"mirroredFrom":"user-cockpit"'),
            expect.objectContaining({ expirationTtl: expect.any(Number) })
        );
    });

    it('schedules tenant analysis-only sync with a tenant-scoped lock', async () => {
        const pending = [];
        const ctx = {
            waitUntil: vi.fn((promise) => pending.push(Promise.resolve(promise))),
        };
        const tenant = { siteId: 'productbees.com', config: {} };

        const scheduled = await scheduleTenantAnalysisSync(ctx, {}, tenant, {
            siteUrl: 'sc-domain:productbees.com',
            days: 28,
            source: 'user-cockpit-analysis-sync',
        });

        expect(scheduled).toBe(true);
        await Promise.all(pending);
        expect(executeWorkflowMock).toHaveBeenCalledWith('analysis-only', {
            siteUrl: 'sc-domain:productbees.com',
            days: 28,
        });
        expect(releaseExtractionLockMock).toHaveBeenCalled();
    });
});