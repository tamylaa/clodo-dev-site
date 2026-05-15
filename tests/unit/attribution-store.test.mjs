import { describe, expect, it, vi } from 'vitest';
import {
    observeAttributionTouch,
    observeConversionEvent,
    computeAttributionCreditsForConversion,
    getAttributionHealthSummary,
} from '../../src/attribution/attribution-store.mjs';

function makeDb({
    touches = [],
    touchAgg = null,
    conversionAgg = null,
    creditedAgg = null,
    channelRows = [],
    modelRows = [],
} = {}) {
    const run = vi.fn(async () => ({ success: true }));

    return {
        prepare(sql) {
            return {
                bind(..._params) {
                    return {
                        async run() {
                            return run();
                        },
                        async all() {
                            if (sql.includes('FROM contact_attribution_touches') && sql.includes('ORDER BY touch_ts ASC')) {
                                return { results: touches };
                            }
                            if (sql.includes('COUNT(*) AS touches')) {
                                return {
                                    results: [
                                        touchAgg || {
                                            touches: 4,
                                            high_confidence_touches: 3,
                                            touched_contacts: 2,
                                        },
                                    ],
                                };
                            }
                            if (sql.includes('COUNT(*) AS conversions')) {
                                return {
                                    results: [
                                        conversionAgg || {
                                            conversions: 2,
                                            converted_contacts: 2,
                                        },
                                    ],
                                };
                            }
                            if (sql.includes('credited_conversions')) {
                                return {
                                    results: [
                                        creditedAgg || {
                                            credited_conversions: 2,
                                        },
                                    ],
                                };
                            }
                            if (sql.includes('GROUP BY t.channel')) {
                                return {
                                    results: channelRows.length
                                        ? channelRows
                                        : [
                                            {
                                                channel: 'email',
                                                touch_count: 3,
                                                high_confidence: 2,
                                                time_decay_credit: 0.8,
                                                last_touch_credit: 1,
                                            },
                                        ],
                                };
                            }
                            if (sql.includes('GROUP BY model_name')) {
                                return {
                                    results: modelRows.length
                                        ? modelRows
                                        : [
                                            { model_name: 'time_decay', rows_written: 3, avg_credit: 0.33 },
                                        ],
                                };
                            }
                            return { results: [] };
                        },
                    };
                },
            };
        },
        _runSpy: run,
    };
}

describe('attribution-store', () => {
    it('records touch rows when tenant + contact are available', async () => {
        const env = { DB: makeDb() };
        const result = await observeAttributionTouch(env, {
            tenantId: 'tenant-a',
            siteId: 'tenant-a',
            contactEmail: 'founder@example.com',
            channel: 'email',
            source: 'dispatch',
            touchTs: '2026-05-15T10:00:00.000Z',
            confidenceScore: 0.7,
        });

        expect(result.ok).toBe(true);
        expect(result.tenantId).toBe('tenant-a');
        expect(result.contactKey.startsWith('email:')).toBe(true);
        expect(result.channel).toBe('email');
    });

    it('records conversion rows and computes credits across multiple models', async () => {
        const env = {
            DB: makeDb({
                touches: [
                    {
                        touch_id: 'touch-1',
                        channel: 'email',
                        source: 'dispatch',
                        touch_ts: '2026-05-12T10:00:00.000Z',
                        outbound_ref: 'outbound_ref_1',
                        confidence_score: 0.8,
                    },
                    {
                        touch_id: 'touch-2',
                        channel: 'email',
                        source: 'engagement_feedback',
                        touch_ts: '2026-05-14T10:00:00.000Z',
                        outbound_ref: 'outbound_ref_1',
                        confidence_score: 0.9,
                    },
                ],
            }),
        };

        const conversion = await observeConversionEvent(env, {
            tenantId: 'tenant-a',
            siteId: 'tenant-a',
            contactEmail: 'founder@example.com',
            conversionType: 'trial_started',
            conversionTs: '2026-05-15T10:00:00.000Z',
            correlationId: 'corr-1',
            evidence: { outboundRef: 'outbound_ref_1' },
        });

        expect(conversion.ok).toBe(true);
        expect(conversion.contactKey.startsWith('email:')).toBe(true);

        const credits = await computeAttributionCreditsForConversion(env, {
            tenantId: 'tenant-a',
            siteId: 'tenant-a',
            conversionId: conversion.conversionId,
            contactKey: conversion.contactKey,
            conversionTs: conversion.conversionTs,
            lookbackDays: 30,
            conversionEvidence: { outboundRef: 'outbound_ref_1' },
        });

        expect(credits.ok).toBe(true);
        expect(credits.credits.length).toBeGreaterThan(0);
        expect(credits.credits.some((row) => row.modelName === 'time_decay')).toBe(true);
        expect(credits.credits.some((row) => row.modelName === 'last_touch')).toBe(true);
    });

    it('returns tenant-scoped attribution health summary', async () => {
        const env = { DB: makeDb() };
        const summary = await getAttributionHealthSummary(env, {
            tenantId: 'tenant-a',
            siteId: 'tenant-a',
            windowDays: 30,
        });

        expect(summary.available).toBe(true);
        expect(summary.totals.touches).toBeGreaterThan(0);
        expect(summary.coverage.conversionCoverage).toBeGreaterThan(0);
        expect(Array.isArray(summary.byChannel)).toBe(true);
        expect(Array.isArray(summary.modelMix)).toBe(true);
    });
});
