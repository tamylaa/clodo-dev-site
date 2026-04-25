/**
 * Tests — Engagement-Aware Score Decay
 *
 * Tests the weekly score decay function with:
 *   - Freshness tiering (grace → hot → stale)
 *   - Engagement shielding (recent opens/clicks skip decay)
 *   - Half-rate decay during hot period
 *   - Full-rate decay after hot period
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SCORE_DECAY, PROSPECT_STATUS } from '../../src/config/outbound-constants.mjs';

// Mock only the modules score decay does NOT use directly.
vi.mock('../../src/api/marketing/free-audit-handler.mjs', () => ({ analyzeHTML: vi.fn() }));
vi.mock('../../src/enrichment/contact-extractor.mjs', () => ({
    extractContacts: vi.fn(),
    extractOutreachChannels: vi.fn(),
}));
vi.mock('../../src/enrichment/topic-extractor.mjs', () => ({ extractTopics: vi.fn() }));
vi.mock('../../src/platform/event-bus.mjs', () => ({
    PLATFORM_EVENTS: {},
    emitPlatformEvent: vi.fn(),
}));
vi.mock('../../src/outbound/prospect-report.mjs', () => ({
    storeProspectReport: vi.fn(),
}));

const { applyScoreDecay } = await import('../../src/outbound/prospect-enrichment.mjs');

// ── Mock Helpers ─────────────────────────────────────────────────────────

function createMockDB(rows = []) {
    const queries = [];
    return {
        prepare: vi.fn((sql) => {
            return {
                bind: vi.fn(function (...params) {
                    queries.push({ sql, params });
                    return this;
                }),
                run: vi.fn(async () => ({ success: true, meta: { changes: 1 } })),
                first: vi.fn(async () => null),
                all: vi.fn(async () => ({ results: rows })),
            };
        }),
        _queries: queries,
    };
}

/** Build an ISO timestamp N days ago from now. */
function daysAgo(n) {
    return new Date(Date.now() - n * 86400000).toISOString();
}

describe('applyScoreDecay', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => { });
    });

    // ── Basic guards ─────────────────────────────────────────────────

    it('returns zeros when env.DB is missing', async () => {
        const result = await applyScoreDecay({});
        expect(result).toEqual({ decayed: 0, rejected: 0, shielded: 0 });
    });

    it('returns zeros when env is null', async () => {
        const result = await applyScoreDecay(null);
        expect(result).toEqual({ decayed: 0, rejected: 0, shielded: 0 });
    });

    it('returns zeros when no stale prospects found', async () => {
        const db = createMockDB([]);
        const result = await applyScoreDecay({ DB: db });
        expect(result).toEqual({ decayed: 0, rejected: 0, shielded: 0 });
    });

    // ── Updated SCORE_DECAY constants ────────────────────────────────

    it('has updated freshness tier constants', () => {
        expect(SCORE_DECAY.GRACE_PERIOD_DAYS).toBe(7);
        expect(SCORE_DECAY.HOT_PERIOD_DAYS).toBe(30);
        expect(SCORE_DECAY.DECAY_POINTS).toBe(5);
        expect(SCORE_DECAY.HOT_DECAY_POINTS).toBe(2);
        expect(SCORE_DECAY.FLOOR).toBe(20);
        expect(SCORE_DECAY.ENGAGEMENT_SHIELD_DAYS).toBe(14);
    });

    // ── Full-rate decay (stale period, 30+ days) ─────────────────────

    it('applies full DECAY_POINTS to stale prospects (30+ days)', async () => {
        const db = createMockDB([
            { id: 1, score: 60, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: null },
            { id: 2, score: 45, status: PROSPECT_STATUS.QUALIFIED, enriched_at: daysAgo(60), last_engaged_at: null },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(2);
        expect(result.rejected).toBe(0);
        expect(result.shielded).toBe(0);

        const updates = db._queries.filter(q => q.sql.includes('UPDATE'));
        expect(updates).toHaveLength(2);
        expect(updates[0].params).toContain(60 - SCORE_DECAY.DECAY_POINTS);  // 55
        expect(updates[1].params).toContain(45 - SCORE_DECAY.DECAY_POINTS);  // 40
    });

    // ── Half-rate decay (hot period, 7-30 days) ──────────────────────

    it('applies half-rate HOT_DECAY_POINTS to hot prospects (7-30 days)', async () => {
        const db = createMockDB([
            { id: 1, score: 60, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(15), last_engaged_at: null },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(1);

        const updates = db._queries.filter(q => q.sql.includes('UPDATE'));
        expect(updates[0].params).toContain(60 - SCORE_DECAY.HOT_DECAY_POINTS);  // 58
    });

    // ── Engagement shielding ─────────────────────────────────────────

    it('shields prospects that were recently engaged', async () => {
        const db = createMockDB([
            { id: 1, score: 50, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: daysAgo(5) },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.shielded).toBe(1);
        expect(result.decayed).toBe(0);
        expect(result.rejected).toBe(0);

        // No UPDATE should have been issued
        const updates = db._queries.filter(q => q.sql.includes('UPDATE'));
        expect(updates).toHaveLength(0);
    });

    it('does not shield prospects whose engagement is older than ENGAGEMENT_SHIELD_DAYS', async () => {
        const db = createMockDB([
            { id: 1, score: 50, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(60), last_engaged_at: daysAgo(20) },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(1);
        expect(result.shielded).toBe(0);
    });

    // ── Rejection ────────────────────────────────────────────────────

    it('rejects prospects that fall below FLOOR', async () => {
        const db = createMockDB([
            { id: 1, score: 22, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: null },
            { id: 2, score: 15, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: null },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(0);
        expect(result.rejected).toBe(2);

        const updates = db._queries.filter(q => q.sql.includes('UPDATE'));
        for (const q of updates) {
            expect(q.params).toContain(PROSPECT_STATUS.REJECTED);
        }
    });

    // ── Mixed scenarios ──────────────────────────────────────────────

    it('handles mix of decay, reject, and shield in same batch', async () => {
        const db = createMockDB([
            { id: 1, score: 50, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: null },        // stale, decayed
            { id: 2, score: 23, status: PROSPECT_STATUS.QUALIFIED, enriched_at: daysAgo(45), last_engaged_at: null },       // stale, rejected (23-5=18 < 20)
            { id: 3, score: 100, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: daysAgo(3) }, // shielded
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(1);
        expect(result.rejected).toBe(1);
        expect(result.shielded).toBe(1);
    });

    // ── Edge cases ───────────────────────────────────────────────────

    it('never sets score below 0', async () => {
        const db = createMockDB([
            { id: 1, score: 3, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: null },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.rejected).toBe(1);

        const updates = db._queries.filter(q => q.sql.includes('UPDATE'));
        expect(updates[0].params[0]).toBe(0);
    });

    it('treats null last_engaged_at as no engagement', async () => {
        const db = createMockDB([
            { id: 1, score: 50, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: null },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(1);
        expect(result.shielded).toBe(0);
    });

    // ── P1 regression: D1 datetime format vs ISO format ──────────────

    it('shields when last_engaged_at is in D1 datetime format (YYYY-MM-DD HH:MM:SS)', async () => {
        // D1 sqlite datetime('now') stores as "YYYY-MM-DD HH:MM:SS" without T/Z.
        // This must still be correctly compared against ISO cutoffs.
        const recentD1 = new Date(Date.now() - 3 * 86400000)
            .toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
        const db = createMockDB([
            { id: 1, score: 70, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: recentD1 },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.shielded).toBe(1);
        expect(result.decayed).toBe(0);
    });

    it('does not shield when D1-format engagement is older than shield window', async () => {
        const oldD1 = new Date(Date.now() - 20 * 86400000)
            .toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
        const db = createMockDB([
            { id: 1, score: 70, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(45), last_engaged_at: oldD1 },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(1);
        expect(result.shielded).toBe(0);
    });

    it('correctly determines hot tier with ISO-format enriched_at', async () => {
        // enriched_at is stored as ISO in the DB
        const db = createMockDB([
            { id: 1, score: 60, status: PROSPECT_STATUS.ENRICHED, enriched_at: daysAgo(15), last_engaged_at: null },
        ]);
        const result = await applyScoreDecay({ DB: db });
        expect(result.decayed).toBe(1);
        const updates = db._queries.filter(q => q.sql.includes('UPDATE'));
        // Hot decay: 60 - HOT_DECAY_POINTS (2) = 58
        expect(updates[0].params).toContain(60 - SCORE_DECAY.HOT_DECAY_POINTS);
    });
});
