/**
 * Phase A4 — consolidator sourceHealth metadata.
 *
 * Verifies that `consolidateData` emits a per-source health array in
 * `metadata.sourceHealth` with `status: 'ok' | 'skipped' | 'failed'`.
 *
 * Non-breaking additive field — existing assertions elsewhere must still pass.
 */

import { describe, it, expect } from 'vitest';
import { consolidateData } from '../../src/consolidation/consolidator.mjs';

function minimalGsc() {
    return {
        queries: [],
        pages: [],
        queryPageMap: [],
        dailyTotals: [],
        period: {
            startDate: '2026-04-10',
            endDate: '2026-04-22',
        },
    };
}

describe('consolidator sourceHealth', () => {
    it('emits sourceHealth array in metadata', async () => {
        const c = await consolidateData({});
        expect(Array.isArray(c.metadata.sourceHealth)).toBe(true);
        expect(c.metadata.sourceHealth.length).toBeGreaterThan(0);
    });

    it('marks all extractors as skipped when none connected', async () => {
        const c = await consolidateData({});
        for (const entry of c.metadata.sourceHealth) {
            expect(entry.status).toBe('skipped');
            expect(entry.reason).toBe('not-connected');
        }
    });

    it('marks GSC as ok when data is present', async () => {
        const c = await consolidateData({ gsc: minimalGsc() });
        const gscEntry = c.metadata.sourceHealth.find((s) => s.source === 'gsc');
        expect(gscEntry.status).toBe('ok');
    });

    it('marks an extractor as failed when it returned an error payload', async () => {
        const c = await consolidateData({ bing: { error: 'auth-failed' } });
        const bingEntry = c.metadata.sourceHealth.find((s) => s.source === 'bing');
        expect(bingEntry.status).toBe('failed');
        expect(bingEntry.reason).toBe('auth-failed');
    });

    it('includes all 7 known sources', async () => {
        const c = await consolidateData({});
        const names = c.metadata.sourceHealth.map((e) => e.source).sort();
        expect(names).toEqual(
            ['bing', 'cloudflare', 'firebase', 'gsc', 'netlify', 'shopify', 'vercel'].sort()
        );
    });
});
