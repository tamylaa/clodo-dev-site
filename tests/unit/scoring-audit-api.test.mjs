import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(async () => null),
}));

vi.mock('../../src/api/distribution-surfaces-api.mjs', () => ({
    loadUserDistributionSurfaceRegistry: vi.fn(async () => ({ entries: [] })),
}));

vi.mock('../../src/outbound/outbound-funnel-query.mjs', () => ({
    getOutboundSummary: vi.fn(async () => ({
        status: 'active',
        discovered: 40,
        qualified: 20,
        sent: 10,
        engaged: 4,
        converted: 1,
    })),
}));

vi.mock('../../src/database/recommendation-outcomes-store.mjs', () => ({
    getOutcomeSummary: vi.fn(async () => ({ total: 6, improved: 2 })),
}));

vi.mock('../../src/api/user-cockpit-marketing-metrics.mjs', () => ({
    fetchTenantMarketingMetrics: vi.fn(async () => ({
        source: 'visibility-marketing',
        siteId: 'example.com',
        windowDays: 30,
        totals: { sent: 10, opened: 5, clicked: 2, replied: 1 },
        statusCounts: { delivered: 9 },
    })),
}));

vi.mock('../../src/attribution/attribution-store.mjs', () => ({
    getAttributionHealthSummary: vi.fn(async () => ({
        source: 'attribution-d1',
        available: true,
        tenantId: 'example.com',
        siteId: 'example.com',
        windowDays: 30,
        totals: {
            touches: 12,
            highConfidenceTouches: 9,
            touchedContacts: 6,
            conversions: 3,
            convertedContacts: 3,
            creditedConversions: 2,
        },
        coverage: {
            conversionCoverage: 0.667,
            confidenceRatio: 0.75,
            channelsWithCredit: 2,
            totalChannels: 3,
            channelCoverage: 0.667,
        },
        byChannel: [
            {
                channel: 'email',
                touchCount: 10,
                highConfidenceTouches: 8,
                timeDecayCredit: 0.85,
                lastTouchCredit: 1,
            },
        ],
        modelMix: [
            {
                modelName: 'time_decay',
                rowsWritten: 10,
                avgCredit: 0.22,
            },
        ],
    })),
}));

import { getSessionUser } from '../../src/workers/session.mjs';
import { loadUserDistributionSurfaceRegistry } from '../../src/api/distribution-surfaces-api.mjs';
import { handleGetFactorDrilldown, handleGetMeasurementReadiness } from '../../src/api/scoring-audit-api.mjs';
import { fetchTenantMarketingMetrics } from '../../src/api/user-cockpit-marketing-metrics.mjs';
import { getAttributionHealthSummary } from '../../src/attribution/attribution-store.mjs';
import { globalAuditStore } from '../../src/scoring/audit/audit-trail.mjs';

function makeEnvWithCachedPrefill(cachePayload = null) {
    const cacheKey = 'user:founder@example.com:default:presence-prefill.v1';
    return {
        SITE_ID: 'default',
        SITE_URL: 'https://clodo.dev',
        KV_ANALYTICS: {
            get: vi.fn(async (key) => {
                if (key === cacheKey) {
                    return cachePayload;
                }
                return null;
            }),
            put: vi.fn(async () => null),
        },
    };
}

describe('scoring-audit-api factor drilldown', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        globalAuditStore.entries = [];
    });

    it('returns 401 when user is not authenticated', async () => {
        getSessionUser.mockResolvedValue(null);

        const response = await handleGetFactorDrilldown(
            new Request('https://example.com/api/my/scoring/factor-drilldown/presence'),
            {}
        );

        expect(response.status).toBe(401);
    });

    it('returns live fallback drilldown when audit history is unavailable', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        loadUserDistributionSurfaceRegistry.mockResolvedValue({
            entries: [
                {
                    id: 'information_presence',
                    status: 'partial',
                    pageUrlCount: 1,
                    apiConnectedCount: 0,
                    proofUrls: ['https://www.clodo.dev/about'],
                    proofChecks: [
                        {
                            url: 'https://www.clodo.dev/about',
                            status: 'verified',
                            checkedAt: '2026-05-12T10:01:00.000Z',
                        },
                    ],
                    updatedAt: '2026-05-12T10:00:00.000Z',
                },
                {
                    id: 'discovery_presence',
                    status: 'not_active',
                    pageUrlCount: 0,
                    apiConnectedCount: 0,
                    proofUrls: [],
                    updatedAt: '2026-05-12T10:00:00.000Z',
                },
            ],
        });

        const response = await handleGetFactorDrilldown(
            new Request('https://example.com/api/my/scoring/factor-drilldown/presence'),
            {}
        );

        expect(response.status).toBe(200);
        const body = await response.json();

        expect(body.success).toBe(true);
        expect(body.notice).toContain('live snapshot');
        expect(body.drilldown).toBeTruthy();
        expect(body.drilldown.current.max).toBeGreaterThan(0);
        expect(body.drilldown.timeline.length).toBeGreaterThan(0);
        expect(body.drilldown.presenceChecklist.length).toBeGreaterThan(0);
        expect(body.drilldown.prefillMeta).toBeTruthy();

        const informationPresence = body.drilldown.presenceChecklist.find(
            (item) => item.id === 'information_presence'
        );
        expect(informationPresence).toBeTruthy();
        expect(informationPresence.title).toBe('Core links');
        expect(Array.isArray(informationPresence.proofOptions)).toBe(true);
        expect(informationPresence.proofOptions.length).toBeGreaterThan(1);
        expect(informationPresence.verificationState).toBe('verified');
        expect(informationPresence.verificationSummary).toBeTruthy();
        expect(typeof informationPresence.verificationSummary.confidenceWeight).toBe('number');
        expect(['high', 'medium', 'low']).toContain(informationPresence.verificationSummary.confidenceLabel);
        expect(Array.isArray(informationPresence.proofChecks)).toBe(true);
        expect(Array.isArray(informationPresence.prefillSuggestions)).toBe(true);
        expect(Array.isArray(informationPresence.recommendedProofOptions)).toBe(true);
        expect(Array.isArray(informationPresence.additionalProofOptions)).toBe(true);
        expect(informationPresence.recommendedProofOptions.length).toBeGreaterThan(0);
        expect(informationPresence.recommendedProofOptions.length).toBeLessThanOrEqual(3);
        expect(
            informationPresence.proofOptions.some((option) =>
                String(option?.label || '').toLowerCase().includes('website')
            )
        ).toBe(true);

        const discoveryPresence = body.drilldown.presenceChecklist.find(
            (item) => item.id === 'discovery_presence'
        );
        expect(discoveryPresence).toBeTruthy();
        expect(discoveryPresence.title).toBe('Discovery links');
    });

    it('filters redundant same-host prefill links and prioritizes channel diversity', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        loadUserDistributionSurfaceRegistry.mockResolvedValue({
            entries: [
                {
                    id: 'information_presence',
                    status: 'active',
                    pageUrlCount: 1,
                    apiConnectedCount: 0,
                    proofUrls: [
                        'https://www.clodo.dev/about',
                        'https://clodo.dev/about',
                        'https://clodo.dev',
                    ],
                    proofChecks: [
                        {
                            url: 'https://www.clodo.dev/about',
                            status: 'verified',
                            checkedAt: '2026-05-12T10:01:00.000Z',
                        },
                    ],
                    updatedAt: '2026-05-12T10:00:00.000Z',
                },
            ],
        });

        const env = makeEnvWithCachedPrefill({
            version: 'presence-prefill.v1',
            generatedAt: '2026-05-13T08:00:00.000Z',
            siteUrl: 'https://clodo.dev',
            bySurface: {
                information_presence: [
                    { url: 'https://www.clodo.dev/about', source: 'website', label: 'About page' },
                    { url: 'https://clodo.dev/blog', source: 'website', label: 'Blog page' },
                    { url: 'https://linkedin.com/company/clodo', source: 'enrichment', label: 'LinkedIn profile' },
                    { url: 'https://github.com/clodo-dev', source: 'enrichment', label: 'GitHub organization' },
                ],
            },
        });

        const response = await handleGetFactorDrilldown(
            new Request('https://example.com/api/my/scoring/factor-drilldown/presence'),
            env
        );

        expect(response.status).toBe(200);
        const body = await response.json();
        const informationPresence = body.drilldown.presenceChecklist.find(
            (item) => item.id === 'information_presence'
        );

        expect(informationPresence).toBeTruthy();
        expect(informationPresence.proofUrls.length).toBe(2);
        expect(informationPresence.uniqueHostCount).toBeGreaterThanOrEqual(1);
        expect(informationPresence.verifiedHostCount).toBeGreaterThanOrEqual(1);
        expect(informationPresence.verificationSummary.submittedProofCount).toBe(2);
        expect(informationPresence.verificationSummary.verifiedProofCount).toBeGreaterThanOrEqual(1);

        const prefillHosts = informationPresence.prefillSuggestions.map((entry) => {
            try {
                return new URL(entry.url).hostname.replace(/^www\./, '');
            } catch {
                return '';
            }
        });
        const sameDomainSuggestions = prefillHosts.filter((host) => host === 'clodo.dev');
        expect(sameDomainSuggestions.length).toBe(0);
        expect(
            informationPresence.prefillSuggestions.some((entry) =>
                String(entry?.url || '').includes('linkedin.com')
            )
        ).toBe(true);
        expect(informationPresence.nextAction == null || informationPresence.nextAction === '').toBe(true);
    });

    it('returns tenant-scoped measurement readiness snapshot', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        loadUserDistributionSurfaceRegistry.mockResolvedValue({ entries: [] });

        const response = await handleGetMeasurementReadiness(
            new Request('https://example.com/api/my/scoring/measurement-readiness?site=https://example.com'),
            {
                KV_ANALYTICS: {
                    get: vi.fn(async () => null),
                },
                DB: {
                    prepare: vi.fn(),
                },
                MARKETING: {
                    fetch: vi.fn(),
                },
            },
            { siteId: 'tenant-default' }
        );

        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.success).toBe(true);
        expect(body.scope.siteId).toContain('example.com');
        expect(body.measurementReadiness).toBeTruthy();
        expect(body.measurementReadiness.sourceCoveragePercent).toBeGreaterThan(0);
        expect(Array.isArray(body.measurementReadiness.signals)).toBe(true);
        expect(body.measurementReadiness.pillarScores).toBeTruthy();
        expect(body.measurementReadiness.diagnostics).toBeTruthy();
        expect(typeof body.measurementReadiness.diagnostics.reachBreadthScore).toBe('number');
        expect(typeof body.measurementReadiness.diagnostics.reachDepthScore).toBe('number');
        expect(typeof body.measurementReadiness.diagnostics.signalDensityScore).toBe('number');
        expect(['high', 'medium', 'low']).toContain(body.measurementReadiness.diagnostics.confidence);
        expect(body.measurementReadiness.attribution).toBeTruthy();
        expect(body.measurementReadiness.attribution.source).toBe('attribution-d1');
        expect(body.measurementReadiness.attribution.touches).toBe(12);
        expect(body.measurementReadiness.diagnostics.attributionCoverage).toBeGreaterThan(0);
        expect(fetchTenantMarketingMetrics).toHaveBeenCalled();
        expect(getAttributionHealthSummary).toHaveBeenCalled();
    });
});
