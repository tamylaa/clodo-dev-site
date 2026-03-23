import { describe, it, expect, vi } from 'vitest';
import { detectOwnershipDeterioration } from '../../src/insights/ownership-deterioration-detector.mjs';

describe('ownership-deterioration-detector', () => {
    it('returns empty when ownership trendline is missing', async () => {
        const result = await detectOwnershipDeterioration({}, {});
        expect(result).toEqual([]);
    });

    it('returns empty when drops are below threshold', async () => {
        const result = await detectOwnershipDeterioration({}, {
            ownershipTrendline: {
                rollups: {
                    weekly: {
                        periodKey: '2026-W13',
                        groups: {
                            geo: { share: 0.40, samples: 120, confidenceHint: 'high' },
                            aeo: { share: 0.35, samples: 120, confidenceHint: 'high' },
                            aio: { share: 0.25, samples: 120, confidenceHint: 'high' },
                        },
                    },
                    monthly: {
                        periodKey: '2026-03',
                        groups: {
                            geo: { share: 0.42 },
                            aeo: { share: 0.36 },
                            aio: { share: 0.24 },
                        },
                    },
                },
            },
        });
        expect(result).toEqual([]);
    });

    it('emits deterioration insight when weekly share drops vs monthly baseline', async () => {
        const result = await detectOwnershipDeterioration({}, {
            ownershipTrendline: {
                rollups: {
                    weekly: {
                        periodKey: '2026-W13',
                        groups: {
                            geo: { share: 0.34, samples: 150, confidenceHint: 'high' },
                            aeo: { share: 0.33, samples: 140, confidenceHint: 'medium' },
                            aio: { share: 0.23, samples: 130, confidenceHint: 'medium' },
                        },
                    },
                    monthly: {
                        periodKey: '2026-03',
                        groups: {
                            geo: { share: 0.46 },
                            aeo: { share: 0.37 },
                            aio: { share: 0.22 },
                        },
                    },
                },
            },
        });

        expect(result).toHaveLength(1);
        expect(result[0].type).toBe('ownership-deterioration');
        expect(result[0].severity).toBe('high');
        expect(result[0].data.signal).toBe('ownership-deterioration');
        expect(result[0].data.strongestDrop.group).toBe('geo');
    });

    it('can load trendline from R2 fallback context', async () => {
        const r2 = { get: vi.fn(async () => null) };
        const result = await detectOwnershipDeterioration({}, {
            r2Analytics: r2,
            tenantId: 'tenant-a',
            siteId: 'site-a',
        });
        expect(result).toEqual([]);
        expect(r2.get).toHaveBeenCalled();
    });
});
