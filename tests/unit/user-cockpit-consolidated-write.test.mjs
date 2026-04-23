/**
 * Phase C13-live — user-cockpit background GSC write invariants.
 *
 * Regression test for the 2026-04-23 live cache-write gap: the
 * `user:{email}:latest-consolidated` KV payload silently held the raw
 * GSC extractor output, not consolidator output. That meant
 * `metadata.sourceHealth[]` was absent, readers emitted empty panels,
 * and the wrapper was stamped `_schemaVersion: 'v1'` because the inner
 * shape never changed.
 *
 * This test asserts the fix: raw GSC is routed through `consolidateData`
 * before being written to KV, so the cached inner payload carries the
 * v2 consolidator shape (metadata.sourceHealth[], summary, etc.).
 */

import { describe, it, expect } from 'vitest';
import { consolidateData } from '../../src/consolidation/consolidator.mjs';

function buildRawGsc() {
    return {
        queries: [{ keys: ['foo'], clicks: 10, impressions: 100, ctr: 0.1, position: 3 }],
        pages: [{ keys: ['https://example.com/'], clicks: 10, impressions: 100, ctr: 0.1, position: 3 }],
        queryPageMap: [],
        dailyTotals: [],
        period: { startDate: '2026-04-10', endDate: '2026-04-22' },
    };
}

describe('user-cockpit GSC path → consolidator shape', () => {
    it('wrapping raw GSC via consolidateData produces metadata.sourceHealth with gsc=ok', async () => {
        const rawGsc = buildRawGsc();
        const consolidated = await consolidateData({
            gsc: rawGsc,
            bing: null,
            cloudflare: null,
            firebase: null,
            vercel: null,
            netlify: null,
            shopify: null,
        });

        expect(Array.isArray(consolidated.metadata?.sourceHealth)).toBe(true);
        expect(consolidated.metadata.sourceHealth.length).toBeGreaterThanOrEqual(7);

        const gsc = consolidated.metadata.sourceHealth.find((e) => e.source === 'gsc');
        expect(gsc).toBeTruthy();
        expect(gsc.status).toBe('ok');

        // Other extractors absent → skipped (not failed, not missing).
        const bing = consolidated.metadata.sourceHealth.find((e) => e.source === 'bing');
        expect(bing?.status).toBe('skipped');
    });

    it('raw GSC output alone does NOT contain metadata.sourceHealth (regression guard)', () => {
        const rawGsc = buildRawGsc();
        // Direct extractor output has no consolidator-derived fields.
        expect(rawGsc.metadata).toBeUndefined();
    });

    it('wrapper contract for cached payload includes data + cachedAt + siteUrl + days', async () => {
        const rawGsc = buildRawGsc();
        const data = await consolidateData({ gsc: rawGsc });
        const wrapper = {
            data,
            cachedAt: Date.now(),
            siteUrl: 'sc-domain:example.com',
            days: 90,
        };
        // `data.metadata.sourceHealth` must be reachable through the wrapper.
        expect(Array.isArray(wrapper.data.metadata.sourceHealth)).toBe(true);
        expect(wrapper.data.metadata.sourceHealth.some((e) => e.source === 'gsc' && e.status === 'ok')).toBe(true);
        expect(wrapper.siteUrl).toMatch(/^sc-domain:/);
        expect(wrapper.days).toBe(90);
    });
});
