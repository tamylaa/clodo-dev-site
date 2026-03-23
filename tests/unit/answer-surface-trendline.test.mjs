import { describe, it, expect, vi } from 'vitest';
import {
    buildOwnershipSnapshot,
    aggregateOwnershipSnapshots,
    buildOwnershipKeys,
    persistOwnershipTrendlineToR2,
    loadOwnershipRollupsFromR2,
    normalizeOwnershipRollup,
} from '../../src/insights/answer-surface-trendline.mjs';

function makeConsolidated() {
    return {
        gsc: {
            queries: [
                { query: 'near me plumber', impressions: 200, position: 2.1 },
                { query: 'what is structured data', impressions: 180, position: 3.0 },
                { query: 'ai overview seo', impressions: 120, position: 7.0 },
                { query: 'seo checklist', impressions: 100, position: 2.4 },
            ],
        },
    };
}

describe('answer-surface-trendline', () => {
    it('builds grouped snapshot with shares', () => {
        const snapshot = buildOwnershipSnapshot(makeConsolidated(), {
            tenantId: 'tenant-a',
            siteId: 'site-a',
            querySetId: 'core-brand-us',
            capturedAt: new Date('2026-03-23T12:00:00.000Z'),
        });

        expect(snapshot.schemaVersion).toBe(1);
        expect(snapshot.groups.geo.eligible).toBe(1);
        expect(snapshot.groups.geo.owned).toBe(1);
        expect(snapshot.groups.aeo.eligible).toBe(2);
        expect(snapshot.groups.aio.eligible).toBe(1);
        expect(snapshot.groups.aio.share).toBe(0);
    });

    it('aggregates rollup and computes deltas vs previous', () => {
        const snapshots = [
            {
                groups: {
                    geo: { owned: 2, eligible: 4 },
                    aeo: { owned: 3, eligible: 6 },
                    aio: { owned: 1, eligible: 5 },
                },
            },
        ];

        const previous = {
            groups: {
                geo: { share: 0.25 },
                aeo: { share: 0.45 },
                aio: { share: 0.3 },
            },
        };

        const rollup = aggregateOwnershipSnapshots(snapshots, {
            period: 'daily',
            periodKey: '2026-03-23',
            tenantId: 'tenant-a',
            siteId: 'site-a',
            previousRollup: previous,
        });

        expect(rollup.groups.geo.share).toBe(0.5);
        expect(rollup.groups.geo.delta).toBe(0.25);
        expect(rollup.groups.aeo.delta).toBe(0.05);
        expect(rollup.groups.aio.delta).toBe(-0.1);
    });

    it('builds R2 keys with expected schema', () => {
        const capturedAt = new Date('2026-03-23T12:00:00.000Z');
        const keys = buildOwnershipKeys({
            tenantId: 'tenant-a',
            siteId: 'site-a',
            querySetId: 'core-brand-us',
        }, capturedAt);

        expect(keys.snapshot).toContain('ownership/v1/snapshots/tenant-a/site-a/2026/03/23/');
        expect(keys.snapshot).toContain('-core-brand-us.json');
        expect(keys.dailyRollup).toBe('ownership/v1/rollups/daily/tenant-a/site-a/2026/03/23.json');
        expect(keys.weeklyRollup).toContain('ownership/v1/rollups/weekly/tenant-a/site-a/2026-W');
        expect(keys.monthlyRollup).toBe('ownership/v1/rollups/monthly/tenant-a/site-a/2026-03.json');
    });

    it('persists snapshot and three rollups to R2', async () => {
        const put = vi.fn(async () => { });
        const get = vi.fn(async () => null);
        const r2 = { put, get };

        const result = await persistOwnershipTrendlineToR2(r2, makeConsolidated(), {
            tenantId: 'tenant-a',
            siteId: 'site-a',
            querySetId: 'core-brand-us',
            capturedAt: new Date('2026-03-23T12:00:00.000Z'),
        });

        expect(result).toBeDefined();
        expect(put).toHaveBeenCalledTimes(4);
        expect(put.mock.calls[0][0]).toContain('ownership/v1/snapshots/tenant-a/site-a/2026/03/23/');
        expect(put.mock.calls[1][0]).toBe('ownership/v1/rollups/daily/tenant-a/site-a/2026/03/23.json');
        expect(put.mock.calls[2][0]).toContain('ownership/v1/rollups/weekly/tenant-a/site-a/2026-W');
        expect(put.mock.calls[3][0]).toBe('ownership/v1/rollups/monthly/tenant-a/site-a/2026-03.json');
    });

    it('returns null when no R2 binding is provided', async () => {
        const result = await persistOwnershipTrendlineToR2(null, makeConsolidated(), {
            tenantId: 'tenant-a',
            siteId: 'site-a',
        });
        expect(result).toBeNull();
    });

    it('normalizes rollup groups with confidence hints', () => {
        const rollup = normalizeOwnershipRollup({
            period: 'daily',
            periodKey: '2026-03-23',
            groups: {
                geo: { share: 0.5, delta: 0.1, samples: 120 },
                aeo: { share: 0.3, delta: -0.02, samples: 40 },
                aio: { share: 0.1, delta: 0.01, samples: 12 },
            },
        });

        expect(rollup.groups.geo.confidenceHint).toBe('high');
        expect(rollup.groups.aeo.confidenceHint).toBe('medium');
        expect(rollup.groups.aio.confidenceHint).toBe('low');
    });

    it('loads latest rollups from R2 and returns normalized contract', async () => {
        const get = vi.fn(async (key) => {
            if (key.includes('/rollups/daily/tenant-a/site-a/2026/03/23.json')) {
                return {
                    json: async () => ({
                        period: 'daily',
                        periodKey: '2026-03-23',
                        groups: {
                            geo: { share: 0.4, delta: 0.03, samples: 95 },
                            aeo: { share: 0.35, delta: -0.01, samples: 70 },
                            aio: { share: 0.15, delta: 0.02, samples: 22 },
                        },
                    })
                };
            }
            if (key.includes('/rollups/weekly/tenant-a/site-a/2026-W13.json')) {
                return {
                    json: async () => ({
                        period: 'weekly',
                        periodKey: '2026-W13',
                        groups: {
                            geo: { share: 0.38, delta: 0.0, samples: 400 },
                            aeo: { share: 0.33, delta: 0.0, samples: 320 },
                            aio: { share: 0.14, delta: 0.0, samples: 110 },
                        },
                    })
                };
            }
            if (key.includes('/rollups/monthly/tenant-a/site-a/2026-03.json')) {
                return {
                    json: async () => ({
                        period: 'monthly',
                        periodKey: '2026-03',
                        groups: {
                            geo: { share: 0.37, delta: 0.0, samples: 1200 },
                            aeo: { share: 0.31, delta: 0.0, samples: 900 },
                            aio: { share: 0.13, delta: 0.0, samples: 300 },
                        },
                    })
                };
            }
            return null;
        });

        const r2 = { get };
        const result = await loadOwnershipRollupsFromR2(r2, {
            tenantId: 'tenant-a',
            siteId: 'site-a',
            capturedAt: new Date('2026-03-23T12:00:00.000Z'),
        });

        expect(result).toBeDefined();
        expect(result.rollups.daily.groups.geo.share).toBe(0.4);
        expect(result.rollups.daily.groups.geo.confidenceHint).toBe('high');
        expect(result.rollups.weekly.groups.aeo.samples).toBe(320);
        expect(result.periods.daily).toBe('2026-03-23');
    });

    it('returns null when rollups are missing in R2', async () => {
        const r2 = { get: vi.fn(async () => null) };
        const result = await loadOwnershipRollupsFromR2(r2, {
            tenantId: 'tenant-a',
            siteId: 'site-a',
            capturedAt: new Date('2026-03-23T12:00:00.000Z'),
        });
        expect(result).toBeNull();
    });
});
