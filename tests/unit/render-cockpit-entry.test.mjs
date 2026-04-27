/**
 * Miniflare-free unit test for the pure render entry point.
 *
 * Asserts that `renderUserCockpit` is a true SSR function: no `env`,
 * no `ctx`, no `request`, no KV, no fetch. It takes an analyticsData
 * envelope plus auth context and returns a streaming HTML Response,
 * the telemetry collector, and the contract-shaped data.
 *
 * This test proves the render boundary by running without any
 * Cloudflare runtime shims (no `cloudflare:test` import, no Miniflare).
 */

import { describe, it, expect } from 'vitest';
import { renderUserCockpit } from '../../src/render/cockpit/entry.mjs';
import { computeCockpitData } from '../../src/visualization/cockpit/cockpit-renderer.mjs';
import { CONSOLIDATED_CLASSIFICATION } from '../../src/config/consolidated-cache.mjs';
import { ISSUE_KIND } from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

function makeAnalyticsData(overrides = {}) {
    return {
        consolidatedData: {
            summary: { totalClicks: 100, totalImpressions: 1000 },
            metadata: { extractedAt: new Date().toISOString() },
        },
        opportunities: null,
        trends: null,
        clusters: null,
        aiResult: null,
        recommendationBatches: [],
        contentAudit: null,
        contentRewrites: null,
        intentAnalysis: null,
        serpAnalysis: null,
        indexingResults: null,
        anomalyResults: null,
        aiEngineStatus: { enabled: false, available: false, capabilities: [] },
        impactData: null,
        predictions: null,
        pageSpeed: null,
        backlinks: null,
        backlinkTrends: null,
        contentBriefs: null,
        weeklyMissionState: null,
        shareMetadata: {},
        insightsEngine: null,
        linkProspects: null,
        ownershipTrendline: null,
        outboundStats: null,
        outcomeScores: {},
        agentQueue: [],
        agentLedger: [],
        agentCumulativeImpact: null,
        automationPolicy: null,
        branding: { productName: 'Test Brand' },
        tenantInfo: {
            siteId: 'user-oauth',
            domain: 'example.com',
            displayName: 'example.com',
            selectedPropertyDomain: 'example.com',
            selectedPropertySiteUrl: 'https://example.com',
            availableProperties: [],
        },
        authContext: { isAuthenticated: true, logoutUrl: '/my/logout' },
        injections: { afterHeader: '', beforeBody: '' },
        ...overrides,
    };
}

const authContext = {
    role: 'user',
    isAuthenticated: true,
    email: 'user@example.com',
    siteId: 'user-oauth',
    pipeline: 'user-oauth',
    connectedSources: {
        gsc: true,
        bing: false,
        cloudflare: false,
        firebase: false,
        vercel: false,
        netlify: false,
    },
};

describe('render/cockpit/entry — pure SSR boundary', () => {
    it('returns a streaming Response from plain data (no env / fetch / KV required)', async () => {
        const { response, telemetry, contractData } = renderUserCockpit({
            analyticsData: makeAnalyticsData(),
            authContext,
            precomputed: null,
            cacheClassification: null,
            consolidatedCacheKey: null,
            headers: {
                'Cache-Control': 'private, max-age=60',
            },
        });

        expect(response).toBeInstanceOf(Response);
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toMatch(/text\/html/);
        expect(response.headers.get('Cache-Control')).toBe('private, max-age=60');

        // Telemetry collector should always be provided (even with no issues).
        expect(telemetry).toBeTruthy();
        expect(typeof telemetry.snapshot).toBe('function');

        // Contract data must exist and carry the appState overlay.
        expect(contractData).toBeTruthy();
        expect(contractData.appState).toBeTruthy();
    });

    it('records a CACHE_V1_EVICTED telemetry issue when cacheClassification is LEGACY_V1', () => {
        const { telemetry } = renderUserCockpit({
            analyticsData: makeAnalyticsData(),
            authContext,
            cacheClassification: {
                classification: CONSOLIDATED_CLASSIFICATION.LEGACY_V1,
                schemaVersion: 'v1',
            },
            consolidatedCacheKey: 'user:x@example.com:latest-consolidated',
        });

        const snap = telemetry.snapshot();
        const issues = Array.isArray(snap.issues) ? snap.issues : [];
        const legacyIssues = issues.filter((i) => i.kind === ISSUE_KIND.CACHE_V1_EVICTED);
        expect(legacyIssues.length).toBeGreaterThan(0);
    });

    it('records CACHE_VARIANT_MISMATCH when cacheClassification is UNKNOWN_VERSION', () => {
        const { telemetry } = renderUserCockpit({
            analyticsData: makeAnalyticsData(),
            authContext,
            cacheClassification: {
                classification: CONSOLIDATED_CLASSIFICATION.UNKNOWN_VERSION,
                schemaVersion: 'v999',
            },
            consolidatedCacheKey: 'user:x@example.com:latest-consolidated',
        });

        const snap = telemetry.snapshot();
        const issues = Array.isArray(snap.issues) ? snap.issues : [];
        const mismatch = issues.filter((i) => i.kind === ISSUE_KIND.CACHE_VARIANT_MISMATCH);
        expect(mismatch.length).toBeGreaterThan(0);
    });

    it('does not touch globalThis.fetch, globalThis.caches, or require any env binding', async () => {
        // Swap fetch for a tripwire — if render entry tries to fetch(), the test fails.
        const originalFetch = globalThis.fetch;
        const originalCaches = globalThis.caches;
        let fetchCalled = false;
        let cachesAccessed = false;
        globalThis.fetch = () => {
            fetchCalled = true;
            throw new Error('render entry must not call fetch()');
        };
        Object.defineProperty(globalThis, 'caches', {
            configurable: true,
            get: () => {
                cachesAccessed = true;
                throw new Error('render entry must not access caches');
            },
        });

        try {
            const { response } = renderUserCockpit({
                analyticsData: makeAnalyticsData(),
                authContext,
            });
            // Consume the body to ensure the stream produces HTML end-to-end.
            const body = await response.text();
            expect(body.length).toBeGreaterThan(0);
            expect(fetchCalled).toBe(false);
            expect(cachesAccessed).toBe(false);
        } finally {
            globalThis.fetch = originalFetch;
            if (originalCaches === undefined) {
                // Restore to undefined if it wasn't defined originally
                Object.defineProperty(globalThis, 'caches', {
                    configurable: true,
                    value: undefined,
                    writable: true,
                });
            } else {
                Object.defineProperty(globalThis, 'caches', {
                    configurable: true,
                    value: originalCaches,
                    writable: true,
                });
            }
        }
    });

    it('preserves handler-computed lazy mode into rendered HTML placeholders', async () => {
        const { response } = renderUserCockpit({
            analyticsData: makeAnalyticsData({
                cockpitLazyViewsEnabled: true,
            }),
            authContext,
        });

        const html = await response.text();
        expect(html).toContain('id="view-explore"');
        expect(html).toContain('data-lazy-view="explore"');
        expect(html).toContain('id="view-growth"');
        expect(html).toContain('data-lazy-view="growth"');
    });

    it('keeps request lazy override authoritative over precomputed payloads', async () => {
        const precomputed = computeCockpitData(
            makeAnalyticsData({
                cockpitLazyViewsEnabled: true,
            })
        );

        const { response } = renderUserCockpit({
            analyticsData: makeAnalyticsData({
                cockpitLazyViewsEnabled: false,
            }),
            authContext,
            precomputed,
        });

        const html = await response.text();
        expect(html).toContain('id="view-explore"');
        expect(html).not.toContain('data-lazy-view="explore"');
        expect(html).toContain('id="view-growth"');
        expect(html).not.toContain('data-lazy-view="growth"');
    });
});
