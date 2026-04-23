/**
 * Phase C12/C13/C14 — structured extractor outcomes + sourceHealth-driven
 * data source status.
 */
import { describe, it, expect } from 'vitest';
import { consolidateData } from '../../src/consolidation/consolidator.mjs';
import { buildContracts } from '../../src/contracts/index.mjs';

describe('consolidator sourceHealth — C12/C13', () => {
    it('records status=skipped with extractor-provided reason when extractor returns {status:skipped,reason}', async () => {
        const result = await consolidateData(
            {
                gsc: { status: 'skipped', reason: 'quota-exceeded' },
                bing: null,
            },
            {}
        );
        const entry = result.metadata.sourceHealth.find((e) => e.source === 'gsc');
        expect(entry).toEqual({ source: 'gsc', status: 'skipped', reason: 'quota-exceeded' });
    });

    it('records status=failed with extractor-provided reason', async () => {
        const result = await consolidateData(
            {
                bing: { status: 'failed', reason: 'auth-token-expired' },
            },
            {}
        );
        const entry = result.metadata.sourceHealth.find((e) => e.source === 'bing');
        expect(entry).toEqual({ source: 'bing', status: 'failed', reason: 'auth-token-expired' });
    });

    it('legacy null still falls back to skipped/not-connected', async () => {
        const result = await consolidateData({}, {});
        const gsc = result.metadata.sourceHealth.find((e) => e.source === 'gsc');
        expect(gsc).toEqual({ source: 'gsc', status: 'skipped', reason: 'not-connected' });
    });

    it('does not treat status=skipped object as connected data source', async () => {
        // `{ status: 'skipped' }` has no error but also no data — hasGsc must be false.
        const result = await consolidateData({ gsc: { status: 'skipped', reason: 'no-creds' } }, {});
        expect(result.gsc).toBe(null);
        // And metadata.sourceHealth reflects the skip reason.
        const entry = result.metadata.sourceHealth.find((e) => e.source === 'gsc');
        expect(entry.status).toBe('skipped');
        expect(entry.reason).toBe('no-creds');
    });

    it('preserves ok for sources with real data', async () => {
        const gsc = {
            queries: [{ query: 'test', clicks: 10, impressions: 100 }],
            pages: [],
            dailyTotals: [{ date: '2025-01-01', clicks: 10, impressions: 100 }],
            period: { startDate: '2025-01-01', endDate: '2025-01-07' },
        };
        const result = await consolidateData({ gsc }, {});
        const entry = result.metadata.sourceHealth.find((e) => e.source === 'gsc');
        expect(entry).toEqual({ source: 'gsc', status: 'ok' });
    });
});

describe('factory deriveDataSources reads sourceHealth — C14', () => {
    function makeAnalyticsData(consolidatedOverrides = {}) {
        return {
            consolidatedData: {
                gsc: null,
                bing: null,
                cloudflare: null,
                shopify: null,
                metadata: { sourceHealth: [] },
                ...consolidatedOverrides,
            },
        };
    }

    it('flags gsc=false when sourceHealth marks it skipped even if legacy truthy value present', () => {
        const data = makeAnalyticsData({
            // Legacy truthiness would say connected, but sourceHealth overrides.
            summary: { totalClicks: 5 },
            metadata: {
                sourceHealth: [{ source: 'gsc', status: 'skipped', reason: 'quota-exceeded' }],
            },
        });
        const contracts = buildContracts(data, {
            session: { userId: 'u', email: 'u@t.com' },
            brand: { productName: 'X' },
            communications: {},
            userContext: {
                plan: 'free',
                tierLabel: 'Free',
                isAdmin: false,
                isAuthenticated: true,
                connectedSources: {},
            },
        });
        expect(contracts.appState.dataSources.gsc).toBe(false);
    });

    it('flags gsc=true when sourceHealth status=ok', () => {
        const data = makeAnalyticsData({
            summary: { totalClicks: 5 },
            metadata: { sourceHealth: [{ source: 'gsc', status: 'ok' }] },
        });
        const contracts = buildContracts(data, {
            session: { userId: 'u', email: 'u@t.com' },
            brand: { productName: 'X' },
            communications: {},
            userContext: {
                plan: 'free',
                tierLabel: 'Free',
                isAdmin: false,
                isAuthenticated: true,
                connectedSources: {},
            },
        });
        expect(contracts.appState.dataSources.gsc).toBe(true);
    });

    it('falls back to legacy truthiness when sourceHealth is absent', () => {
        const data = makeAnalyticsData({
            summary: { totalClicks: 5 },
            metadata: {}, // no sourceHealth
        });
        const contracts = buildContracts(data, {
            session: { userId: 'u', email: 'u@t.com' },
            brand: { productName: 'X' },
            communications: {},
            userContext: {
                plan: 'free',
                tierLabel: 'Free',
                isAdmin: false,
                isAuthenticated: true,
                connectedSources: {},
            },
        });
        // Legacy path: totalClicks > 0 so gsc reads as connected.
        expect(contracts.appState.dataSources.gsc).toBe(true);
    });
});
