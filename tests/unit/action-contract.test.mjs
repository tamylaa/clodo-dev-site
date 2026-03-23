import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ActionContractEngine, createActionContractEngine } from '../../src/ai/action-contract.mjs';

// ── Helpers ────────────────────────────────────────────────────────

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
                    if (limit && keys.length >= limit) { break; }
                }
            }
            return { keys, list_complete: true };
        }),
        __store: store,
    };
}

function makeEnv() {
    return { KV_HISTORY: makeKV() };
}

function validContractDef(overrides = {}) {
    return {
        hypothesis: 'If I improve the title, CTR should increase by 1pp',
        kpi: 'ctr',
        targetDelta: 0.01,
        windowDays: 14,
        baselineMetrics: { ctr: 0.035, impressions: 500, clicks: 18 },
        category: 'content_optimization',
        ...overrides,
    };
}

// ── Tests ──────────────────────────────────────────────────────────

describe('ActionContractEngine', () => {
    let env, engine;

    beforeEach(() => {
        env = makeEnv();
        engine = new ActionContractEngine(env);
    });

    // ── Factory ──────────────────────────────────────────────────
    it('createActionContractEngine returns engine instance', () => {
        const e = createActionContractEngine(env);
        expect(e).toBeInstanceOf(ActionContractEngine);
    });

    // ── createContract ───────────────────────────────────────────
    describe('createContract', () => {
        it('creates a valid contract with correct fields', async () => {
            const c = await engine.createContract('rec-1', validContractDef(), 'site-a');
            expect(c.id).toBe('contract-rec-1');
            expect(c.actionId).toBe('rec-1');
            expect(c.scope).toBe('site-a');
            expect(c.kpi).toBe('ctr');
            expect(c.targetDelta).toBe(0.01);
            expect(c.windowDays).toBe(14);
            expect(c.status).toBe('active');
            expect(c.outcome).toBeNull();
            expect(c.createdAt).toBeTruthy();
            expect(c.validationDueAt).toBeTruthy();
        });

        it('stores contract in KV with scoped key', async () => {
            await engine.createContract('rec-2', validContractDef(), 'mysite');
            expect(env.KV_HISTORY.put).toHaveBeenCalledWith(
                'contract:mysite:rec-2',
                expect.any(String),
                expect.objectContaining({ expirationTtl: expect.any(Number) }),
            );
        });

        it('uses default scope when none provided', async () => {
            await engine.createContract('rec-3', validContractDef());
            const key = env.KV_HISTORY.put.mock.calls[0][0];
            expect(key).toBe('contract:default-site:rec-3');
        });

        // ── Validation rejections ────────────────────────────────
        it('rejects hypothesis shorter than 8 chars', async () => {
            await expect(engine.createContract('x', validContractDef({ hypothesis: 'short' })))
                .rejects.toThrow('Hypothesis must be at least 8 characters');
        });

        it('rejects invalid KPI', async () => {
            await expect(engine.createContract('x', validContractDef({ kpi: 'pageviews' })))
                .rejects.toThrow('kpi must be one of');
        });

        it('rejects invalid window', async () => {
            await expect(engine.createContract('x', validContractDef({ windowDays: 30 })))
                .rejects.toThrow('windowDays must be one of');
        });

        it('rejects non-finite targetDelta', async () => {
            await expect(engine.createContract('x', validContractDef({ targetDelta: 'abc' })))
                .rejects.toThrow('targetDelta must be a finite number');
        });

        it('rejects missing baseline metric for KPI', async () => {
            await expect(engine.createContract('x', validContractDef({ kpi: 'clicks', baselineMetrics: { ctr: 0.03 } })))
                .rejects.toThrow('baselineMetrics.clicks is required');
        });

        it('rejects zero baseline for impressions KPI', async () => {
            await expect(engine.createContract('x', validContractDef({ kpi: 'impressions', baselineMetrics: { impressions: 0 } })))
                .rejects.toThrow('baselineMetrics.impressions must be > 0');
        });

        it('rejects zero baseline for clicks KPI', async () => {
            await expect(engine.createContract('x', validContractDef({ kpi: 'clicks', baselineMetrics: { clicks: 0 } })))
                .rejects.toThrow('baselineMetrics.clicks must be > 0');
        });

        it('accepts all valid KPIs', async () => {
            for (const kpi of ['ctr', 'clicks', 'impressions', 'position']) {
                const baseline = { ctr: 0.03, clicks: 50, impressions: 1000, position: 12 };
                const c = await engine.createContract(`rec-${kpi}`, validContractDef({ kpi, baselineMetrics: baseline }));
                expect(c.kpi).toBe(kpi);
            }
        });

        it('accepts all valid windows', async () => {
            for (const windowDays of [7, 14, 28]) {
                const c = await engine.createContract(`rec-w${windowDays}`, validContractDef({ windowDays }));
                expect(c.windowDays).toBe(windowDays);
            }
        });
    });

    // ── evaluateContract ─────────────────────────────────────────
    describe('evaluateContract', () => {
        async function seedActive(actionId, overrides = {}) {
            const def = validContractDef(overrides);
            return engine.createContract(actionId, def, 'test-site');
        }

        it('returns null for non-existent contract', async () => {
            const result = await engine.evaluateContract('nope', {}, 'test-site');
            expect(result).toBeNull();
        });

        it('returns null for already-evaluated contract', async () => {
            await seedActive('r1');
            // first evaluation
            await engine.evaluateContract('r1', { ctr: 0.05 }, 'test-site');
            // second should return null
            const result = await engine.evaluateContract('r1', { ctr: 0.06 }, 'test-site');
            expect(result).toBeNull();
        });

        it('classifies positive when target met (CTR)', async () => {
            await seedActive('r-pos', { kpi: 'ctr', targetDelta: 0.01, baselineMetrics: { ctr: 0.03 } });
            const result = await engine.evaluateContract('r-pos', { ctr: 0.05 }, 'test-site');
            expect(result.classification).toBe('positive');
            expect(result.actualDelta).toBeCloseTo(0.02);
        });

        it('classifies neutral when half-target met', async () => {
            await seedActive('r-neut', { kpi: 'ctr', targetDelta: 0.02, baselineMetrics: { ctr: 0.03 } });
            const result = await engine.evaluateContract('r-neut', { ctr: 0.04 }, 'test-site');
            expect(result.classification).toBe('neutral');
        });

        it('classifies negative when below half-target', async () => {
            await seedActive('r-neg', { kpi: 'ctr', targetDelta: 0.04, baselineMetrics: { ctr: 0.03 } });
            const result = await engine.evaluateContract('r-neg', { ctr: 0.031 }, 'test-site');
            expect(result.classification).toBe('negative');
        });

        it('handles impressions KPI (percentage delta)', async () => {
            const baseline = { impressions: 1000, ctr: 0.03, clicks: 30 };
            await seedActive('r-imp', { kpi: 'impressions', targetDelta: 0.10, baselineMetrics: baseline });
            const result = await engine.evaluateContract('r-imp', { impressions: 1150 }, 'test-site');
            expect(result.classification).toBe('positive');
            expect(result.actualDelta).toBeCloseTo(0.15);
        });

        it('handles clicks KPI (percentage delta)', async () => {
            const baseline = { clicks: 100, ctr: 0.05, impressions: 2000 };
            await seedActive('r-clk', { kpi: 'clicks', targetDelta: 0.20, baselineMetrics: baseline });
            const result = await engine.evaluateContract('r-clk', { clicks: 125 }, 'test-site');
            expect(result.classification).toBe('positive');
            expect(result.actualDelta).toBeCloseTo(0.25);
        });

        it('handles position KPI (lower is better)', async () => {
            const baseline = { position: 15, ctr: 0.02, impressions: 500, clicks: 10 };
            await seedActive('r-pos-kpi', { kpi: 'position', targetDelta: 3, baselineMetrics: baseline });
            // Moved from 15 to 10 → actualDelta = 15 - 10 = 5 (positive = moved up)
            const result = await engine.evaluateContract('r-pos-kpi', { position: 10 }, 'test-site');
            expect(result.classification).toBe('positive');
            expect(result.actualDelta).toBe(5);
        });

        it('updates contract status to evaluated', async () => {
            await seedActive('r-eval');
            await engine.evaluateContract('r-eval', { ctr: 0.05 }, 'test-site');
            const contract = await engine.getContract('r-eval', 'test-site');
            expect(contract.status).toBe('evaluated');
            expect(contract.outcome).toBeTruthy();
            expect(contract.outcome.classification).toBeTruthy();
        });

        it('includes confidence based on time elapsed', async () => {
            await seedActive('r-conf');
            const result = await engine.evaluateContract('r-conf', { ctr: 0.05 }, 'test-site');
            // Just created, so elapsed ≈ 0 → confidence near 0
            expect(result.confidence).toBeGreaterThanOrEqual(0);
            expect(result.confidence).toBeLessThanOrEqual(1);
        });

        it('updates outcome score for the category', async () => {
            await seedActive('r-score', { category: 'technical_seo' });
            await engine.evaluateContract('r-score', { ctr: 0.10 }, 'test-site');
            const scores = await engine.getOutcomeScores('test-site');
            expect(scores.technical_seo).toBeTruthy();
            expect(scores.technical_seo.totalEvaluations).toBe(1);
        });
    });

    // ── getContractsAwaitingEvaluation ───────────────────────────
    describe('getContractsAwaitingEvaluation', () => {
        it('returns contracts past their validation window', async () => {
            const c = await engine.createContract('due-1', validContractDef({ windowDays: 7 }), 'test');
            // Manually backdate validationDueAt to the past
            c.validationDueAt = new Date(Date.now() - 1000).toISOString();
            await env.KV_HISTORY.put('contract:test:due-1', JSON.stringify(c));

            const due = await engine.getContractsAwaitingEvaluation('test');
            expect(due).toHaveLength(1);
            expect(due[0].actionId).toBe('due-1');
        });

        it('excludes contracts not yet due', async () => {
            await engine.createContract('future-1', validContractDef({ windowDays: 28 }), 'test');
            const due = await engine.getContractsAwaitingEvaluation('test');
            expect(due).toHaveLength(0);
        });

        it('excludes already-evaluated contracts', async () => {
            const c = await engine.createContract('eval-1', validContractDef(), 'test');
            c.status = 'evaluated';
            c.validationDueAt = new Date(Date.now() - 1000).toISOString();
            await env.KV_HISTORY.put('contract:test:eval-1', JSON.stringify(c));

            const due = await engine.getContractsAwaitingEvaluation('test');
            expect(due).toHaveLength(0);
        });
    });

    // ── updateOutcomeScore ───────────────────────────────────────
    describe('updateOutcomeScore', () => {
        it('creates fresh score record on first call', async () => {
            await engine.updateOutcomeScore('seo', { classification: 'positive' }, 'test');
            const scores = await engine.getOutcomeScores('test');
            expect(scores.seo.totalEvaluations).toBe(1);
            expect(scores.seo.positiveCount).toBe(1);
            expect(scores.seo.averageSuccessRate).toBe(1); // 1 positive / 1 total
        });

        it('accumulates across multiple evaluations', async () => {
            await engine.updateOutcomeScore('seo', { classification: 'positive' }, 'test');
            await engine.updateOutcomeScore('seo', { classification: 'negative' }, 'test');
            await engine.updateOutcomeScore('seo', { classification: 'neutral' }, 'test');
            const scores = await engine.getOutcomeScores('test');
            expect(scores.seo.totalEvaluations).toBe(3);
            expect(scores.seo.positiveCount).toBe(1);
            expect(scores.seo.neutralCount).toBe(1);
            expect(scores.seo.negativeCount).toBe(1);
            // rate = (1 + 0.5*1) / 3 = 0.5
            expect(scores.seo.averageSuccessRate).toBeCloseTo(0.5);
        });
    });

    // ── getAllContracts ──────────────────────────────────────────
    describe('getAllContracts', () => {
        it('returns all contracts sorted by createdAt desc', async () => {
            await engine.createContract('a', validContractDef(), 'test');
            await engine.createContract('b', validContractDef(), 'test');
            const all = await engine.getAllContracts(null, 'test');
            expect(all).toHaveLength(2);
            // b created after a, should come first
            expect(new Date(all[0].createdAt) >= new Date(all[1].createdAt)).toBe(true);
        });

        it('filters by status', async () => {
            await engine.createContract('act', validContractDef(), 'test');
            const c2 = await engine.createContract('done', validContractDef(), 'test');
            c2.status = 'evaluated';
            await env.KV_HISTORY.put('contract:test:done', JSON.stringify(c2));

            const active = await engine.getAllContracts('active', 'test');
            expect(active).toHaveLength(1);
            expect(active[0].actionId).toBe('act');
        });
    });

    // ── Scoped key isolation ─────────────────────────────────────
    describe('scope isolation', () => {
        it('contracts from different scopes are isolated', async () => {
            await engine.createContract('shared-id', validContractDef(), 'site-a');
            await engine.createContract('shared-id', validContractDef(), 'site-b');

            const a = await engine.getContract('shared-id', 'site-a');
            const b = await engine.getContract('shared-id', 'site-b');
            expect(a).toBeTruthy();
            expect(b).toBeTruthy();
            expect(a.scope).toBe('site-a');
            expect(b.scope).toBe('site-b');
        });

        it('outcome scores from different scopes are isolated', async () => {
            await engine.updateOutcomeScore('seo', { classification: 'positive' }, 'site-a');
            await engine.updateOutcomeScore('seo', { classification: 'negative' }, 'site-b');

            const scoresA = await engine.getOutcomeScores('site-a');
            const scoresB = await engine.getOutcomeScores('site-b');
            expect(scoresA.seo.positiveCount).toBe(1);
            expect(scoresA.seo.negativeCount).toBe(0);
            expect(scoresB.seo.negativeCount).toBe(1);
            expect(scoresB.seo.positiveCount).toBe(0);
        });

        it('sanitizes scope to prevent key injection', async () => {
            await engine.createContract('r1', validContractDef(), 'site/../evil');
            const key = env.KV_HISTORY.put.mock.calls[0][0];
            expect(key).not.toContain('..');
            expect(key).not.toContain('/');
        });
    });
});
