/**
 * API Routes — _histList recommendation batch resilience
 *
 * Covers the two new try/catch layers added to the _histList block in
 * handleAnalyticsAPI (loadLatestAnalyticsData):
 *   1. Outer guard: KV list() itself throws → recommendationBatches stays []
 *   2. Inner guard: individual batch get() throws → that key is skipped,
 *      other valid batches still load
 *
 * These failure paths were previously unguarded and could abort the entire
 * analytics data load.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Helpers (mirrors api-routes.test.mjs patterns) ─────────────────

function makeKV(store = new Map()) {
    return {
        get: vi.fn(async (key, type) => {
            const val = store.get(key);
            if (val === undefined) return null;
            if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
            return val;
        }),
        put: vi.fn(async (key, value) => {
            store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
        }),
        delete: vi.fn(async (key) => { store.delete(key); }),
        list: vi.fn(async ({ prefix = '', limit } = {}) => {
            const keys = [];
            for (const k of store.keys()) {
                if (k.startsWith(prefix)) {
                    keys.push({ name: k });
                    if (limit && keys.length >= limit) break;
                }
            }
            return { keys };
        }),
        __store: store,
    };
}

function makeEnv(analyticsData = {}, historyData = {}) {
    return {
        KV_ANALYTICS: makeKV(new Map(Object.entries(analyticsData))),
        KV_HISTORY: makeKV(new Map(Object.entries(historyData))),
        KV_NOTIFICATIONS: makeKV(),
        SITE_URL: 'https://example.com',
    };
}

function makeRequest(path) {
    return new Request(`http://localhost${path}`);
}

// ═══════════════════════════════════════════════════════════════════
// Outer try/catch — KV list() throws entirely
// ═══════════════════════════════════════════════════════════════════

describe('api-routes: _histList outer failure — KV list() throws', () => {
    let handleAnalyticsAPI;

    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();

        vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
            createAiEngineClient: vi.fn(() => ({
                enabled: false,
                isAvailable: vi.fn(async () => false),
            })),
        }));

        vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
            getEffectivenessSummary: vi.fn(async () => ({
                overall: { successRate: 0.5 },
                recentWins: [],
            })),
        }));

        const mod = await import('../../src/workers/routes/api-routes.mjs');
        handleAnalyticsAPI = mod.handleAnalyticsAPI;
    });

    afterEach(() => { vi.restoreAllMocks(); });

    it('returns 200 and empty recommendationBatches when KV_HISTORY.list throws', async () => {
        const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) });
        // Override KV_HISTORY to simulate list() failure
        env.KV_HISTORY.list = vi.fn(async () => { throw new Error('KV network timeout'); });

        const res = await handleAnalyticsAPI(makeRequest('/api/analytics/overview'), env);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.success).toBe(true);
        expect(body.data.recommendationBatches).toEqual([]);
    });

    it('still returns all other analytics data when list() throws', async () => {
        const env = makeEnv({
            'latest-consolidated': JSON.stringify({ summary: { totalClicks: 42 } }),
            'latest-opportunities': JSON.stringify({ pages: [] }),
        });
        env.KV_HISTORY.list = vi.fn(async () => { throw new Error('KV quota exceeded'); });

        const res = await handleAnalyticsAPI(makeRequest('/api/analytics/overview'), env);
        const body = await res.json();
        expect(body.data.consolidatedData.summary.totalClicks).toBe(42);
        expect(body.data.opportunities.pages).toEqual([]);
        expect(body.data.recommendationBatches).toEqual([]);
    });
});

// ═══════════════════════════════════════════════════════════════════
// Inner try/catch — individual batch get() throws for one key
// ═══════════════════════════════════════════════════════════════════

describe('api-routes: _histList inner failure — individual batch get() throws', () => {
    let handleAnalyticsAPI;

    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();

        vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
            createAiEngineClient: vi.fn(() => ({
                enabled: false,
                isAvailable: vi.fn(async () => false),
            })),
        }));

        vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
            getEffectivenessSummary: vi.fn(async () => ({
                overall: { successRate: 0.5 },
                recentWins: [],
            })),
        }));

        const mod = await import('../../src/workers/routes/api-routes.mjs');
        handleAnalyticsAPI = mod.handleAnalyticsAPI;
    });

    afterEach(() => { vi.restoreAllMocks(); });

    it('skips a corrupted batch key and still loads other valid batches', async () => {
        const env = makeEnv(
            { 'latest-consolidated': JSON.stringify({}) },
            {
                'recommendations:good': JSON.stringify({ id: 'good', recommendations: [{ id: 'r1' }] }),
                'recommendations:bad': 'NOT_VALID_JSON_{{{{',
            }
        );

        // Make the specific bad-key get() throw (simulating parse error or corruption)
        const originalGet = env.KV_HISTORY.get.getMockImplementation?.() || env.KV_HISTORY.get;
        env.KV_HISTORY.get = vi.fn(async (key, type) => {
            if (key === 'recommendations:bad') throw new Error('Corrupted value');
            const val = env.KV_HISTORY.__store.get(key);
            if (val === undefined) return null;
            if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
            return val;
        });

        const res = await handleAnalyticsAPI(makeRequest('/api/analytics/overview'), env);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.success).toBe(true);
        // Good batch should still be present despite bad batch failing
        expect(body.data.recommendationBatches).toHaveLength(1);
        expect(body.data.recommendationBatches[0].id).toBe('good');
    });

    it('loads all batches when none of them fail', async () => {
        const env = makeEnv(
            { 'latest-consolidated': JSON.stringify({}) },
            {
                'recommendations:a': JSON.stringify({ id: 'a', recommendations: [{ id: 'r1' }, { id: 'r2' }] }),
                'recommendations:b': JSON.stringify({ id: 'b', recommendations: [{ id: 'r3' }] }),
                'recommendations:c': JSON.stringify({ id: 'c', recommendations: [{ id: 'r4' }] }),
            }
        );

        const res = await handleAnalyticsAPI(makeRequest('/api/analytics/overview'), env);
        const body = await res.json();
        expect(body.data.recommendationBatches).toHaveLength(3);
    });

    it('returns 200 with empty batches when all individual gets throw', async () => {
        const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) });

        // list() returns keys but get() always throws
        env.KV_HISTORY.list = vi.fn(async () => ({
            keys: [{ name: 'recommendations:x' }, { name: 'recommendations:y' }],
        }));
        env.KV_HISTORY.get = vi.fn(async () => { throw new Error('Storage error'); });

        const res = await handleAnalyticsAPI(makeRequest('/api/analytics/overview'), env);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.success).toBe(true);
        expect(body.data.recommendationBatches).toEqual([]);
    });

    it('handles list returning null batch values without crashing', async () => {
        const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) });

        env.KV_HISTORY.list = vi.fn(async () => ({
            keys: [{ name: 'recommendations:null-val' }],
        }));
        // get() returns null (key expired or deleted)
        env.KV_HISTORY.get = vi.fn(async () => null);

        const res = await handleAnalyticsAPI(makeRequest('/api/analytics/overview'), env);
        const body = await res.json();
        expect(body.data.recommendationBatches).toEqual([]);
    });
});
