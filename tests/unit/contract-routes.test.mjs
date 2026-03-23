import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Dashboard Actions — Contract Route Tests
 *
 * Covers:
 *   - POST /dashboard/actions/contract/:id — create contract
 *   - POST /dashboard/actions/contract/evaluate/:id — evaluate contract
 *   - GET  /dashboard/actions/contract/:id — get contract
 *   - GET  /dashboard/actions/contracts — list all + outcome scores
 *   - Route precedence (evaluate before generic contract)
 *   - Payload validation (400s for bad input)
 *   - Scope derivation from X-Contract-Scope header / hostname
 *   - Inline contract attachment on start route
 */

// ── Helpers (same pattern as dashboard-actions.test.mjs) ──────

function makeKV(store = new Map()) {
    return {
        get: vi.fn(async (key, type) => {
            const val = store.get(key);
            if (val === undefined) return null;
            if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
            return val;
        }),
        put: vi.fn(async (key, value, _opts) => {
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

function makeEnv(historyData = {}, analyticsData = {}) {
    return {
        KV_HISTORY: makeKV(new Map(Object.entries(historyData))),
        KV_ANALYTICS: makeKV(new Map(Object.entries(analyticsData))),
        KV_NOTIFICATIONS: makeKV(),
        SITE_URL: 'https://example.com',
    };
}

function makeRequest(path, { method = 'POST', body, headers = {} } = {}) {
    const url = `http://localhost${path}`;
    const h = new Headers(headers);
    if (body && !h.has('Content-Type')) { h.set('Content-Type', 'application/json'); }
    const init = { method, headers: h };
    if (body) { init.body = typeof body === 'string' ? body : JSON.stringify(body); }
    return new Request(url, init);
}

function seedRec(env, recId = 'rec-1', overrides = {}) {
    const batch = {
        id: 'batch-1',
        status: 'active',
        recommendations: [{
            id: recId,
            status: 'generated',
            title: 'Test Rec',
            category: 'content_optimization',
            description: 'Test',
            generatedAt: '2026-01-10T08:00:00Z',
            ...overrides,
        }],
    };
    env.KV_HISTORY.__store.set('recommendations:batch-1', JSON.stringify(batch));
    return batch;
}

function validPayload(overrides = {}) {
    return {
        hypothesis: 'If I improve the meta title, CTR should increase',
        kpi: 'ctr',
        targetDelta: 0.01,
        windowDays: 14,
        baselineMetrics: { ctr: 0.035, impressions: 500, clicks: 18 },
        category: 'content_optimization',
        ...overrides,
    };
}

// ── Module setup ──────────────────────────────────────────────

let handleDashboardActions;

beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
        captureGranularBaseline: vi.fn(async () => true),
        getRecommendationImpact: vi.fn(async () => ({ recId: 'rec-1', measurements: [] })),
        getEffectivenessSummary: vi.fn(async () => ({
            overall: { successRate: 0.65, totalMeasured: 10 }, byCategory: {}, recentWins: [], recentFailures: [],
        })),
    }));

    vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
        computeQualityScores: vi.fn(async () => ({ overall: 0.72, byCategory: {} })),
        loadLearningMemory: vi.fn(async () => null),
    }));

    vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
        createAnalyticsOrchestrator: vi.fn(() => ({
            executeWorkflow: vi.fn(async () => ({})),
            runContentRewrites: vi.fn(async () => null),
        })),
        AnalyticsOrchestrator: { appendHistory: vi.fn(async () => { }) },
    }));

    vi.doMock('../../src/ai/config-manager.mjs', () => ({
        createAnalyticsConfigManager: vi.fn(() => ({
            getSiteConfig: vi.fn(async () => ({ siteUrl: 'https://example.com', contacts: [] })),
        })),
    }));

    vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({
        analyzePages: vi.fn(async () => ({
            successfulPages: 0, failedPages: 0, summary: {}, pages: [], analyzedAt: new Date().toISOString(),
        })),
    }));

    vi.doMock('../../src/notifications/index.js', () => ({
        parseContactsFromEnv: vi.fn(() => []),
    }));

    vi.doMock('../../src/extractors/pagespeed.mjs', () => ({
        runPageSpeedAudit: vi.fn(async (urls) => ({
            successfulPages: urls.length, failedPages: 0, summary: {}, pages: [], auditedAt: new Date().toISOString(),
        })),
    }));

    vi.doMock('../../src/ai/keyword-intent.mjs', () => ({
        classifyAllQueries: vi.fn(() => ({ totalClassified: 0, distribution: {}, highValueQueries: [] })),
    }));

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => {
        class Mock {
            constructor() {
                this.isAvailable = vi.fn(async () => true);
                this.getCapabilities = vi.fn(async () => ({ capabilities: [], providers: {} }));
                this.classifyIntents = vi.fn(async () => ({ intents: [] }));
                this.diagnoseAnomalies = vi.fn(async () => ({ diagnoses: [] }));
                this.clusterKeywords = vi.fn(async () => ({ clusters: [] }));
                this.converse = vi.fn(async () => ({ response: '' }));
                this.rewriteContent = vi.fn(async () => ({ rewrites: [] }));
                this.refineRecommendations = vi.fn(async () => ({ refined: [] }));
                this.generateForecast = vi.fn(async () => ({ forecast: [] }));
            }
        }
        return { AiEngineClient: Mock };
    });

    vi.doMock('../../src/workers/ai-engine-test.mjs', () => ({
        handleAIEngineTest: vi.fn(async () =>
            new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } }),
        ),
    }));

    const mod = await import('../../src/workers/dashboard-actions.mjs');
    handleDashboardActions = mod.handleDashboardActions;
});

afterEach(() => {
    vi.restoreAllMocks();
});

// ═══════════════════════════════════════════════════════════════
// POST /dashboard/actions/contract/:id — Create contract
// ═══════════════════════════════════════════════════════════════

describe('POST /dashboard/actions/contract/:id — Create', () => {
    it('creates a contract with valid payload', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/rec-42', { body: validPayload() });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.success).toBe(true);
        expect(data.contract).toBeTruthy();
        expect(data.contract.actionId).toBe('rec-42');
        expect(data.contract.kpi).toBe('ctr');
        expect(data.contract.status).toBe('active');
    });

    it('returns 400 for missing hypothesis', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/rec-1', {
            body: validPayload({ hypothesis: '' }),
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/hypothesis/i);
    });

    it('returns 400 for invalid KPI', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/rec-1', {
            body: validPayload({ kpi: 'pageviews' }),
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/kpi/i);
    });

    it('returns 400 for invalid window', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/rec-1', {
            body: validPayload({ windowDays: 30 }),
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/windowDays/i);
    });

    it('returns 400 for missing baseline metric', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/rec-1', {
            body: validPayload({ kpi: 'clicks', baselineMetrics: {} }),
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/baselineMetrics/i);
    });

    it('returns 400 for missing action ID', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/', { body: validPayload() });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/Missing action ID/i);
    });
});

// ═══════════════════════════════════════════════════════════════
// POST /dashboard/actions/contract/evaluate/:id
// ═══════════════════════════════════════════════════════════════

describe('POST /dashboard/actions/contract/evaluate/:id', () => {
    it('evaluates an active contract', async () => {
        const env = makeEnv();
        // Seed an active contract directly in KV
        const contract = {
            id: 'contract-rec-ev',
            actionId: 'rec-ev',
            scope: 'localhost',
            hypothesis: 'Improve CTR by fixing title',
            kpi: 'ctr',
            targetDelta: 0.01,
            windowDays: 14,
            baselineMetrics: { ctr: 0.03, impressions: 500, clicks: 15 },
            category: 'content_optimization',
            createdAt: new Date(Date.now() - 86400000 * 7).toISOString(),
            validationDueAt: new Date(Date.now() - 1000).toISOString(),
            status: 'active',
            outcome: null,
        };
        env.KV_HISTORY.__store.set('contract:localhost:rec-ev', JSON.stringify(contract));

        const req = makeRequest('/dashboard/actions/contract/evaluate/rec-ev', {
            body: { currentMetrics: { ctr: 0.05, impressions: 600, clicks: 30 } },
        });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.success).toBe(true);
        expect(data.outcome).toBeTruthy();
        expect(data.outcome.classification).toBe('positive');
    });

    it('returns 404 for non-existent contract', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/evaluate/nope', {
            body: { currentMetrics: { ctr: 0.05 } },
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(404);
    });

    it('returns 400 for missing currentMetrics', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/evaluate/rec-1', {
            body: {},
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/currentMetrics/i);
    });

    it('returns 400 for missing action ID', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/evaluate/', {
            body: { currentMetrics: {} },
        });
        const res = await handleDashboardActions(req, env, {});
        expect(res.status).toBe(400);
    });
});

// ═══════════════════════════════════════════════════════════════
// Route Precedence — evaluate must not be shadowed by generic
// ═══════════════════════════════════════════════════════════════

describe('Route precedence', () => {
    it('evaluate route is matched before generic contract route', async () => {
        const env = makeEnv();
        // Seed a contract so the evaluate path can find it
        const contract = {
            id: 'contract-prec-1',
            actionId: 'prec-1',
            scope: 'localhost',
            hypothesis: 'Route precedence test hypothesis',
            kpi: 'clicks',
            targetDelta: 0.1,
            windowDays: 7,
            baselineMetrics: { clicks: 100, ctr: 0.05, impressions: 2000 },
            category: 'technical_seo',
            createdAt: new Date(Date.now() - 86400000 * 8).toISOString(),
            validationDueAt: new Date(Date.now() - 1000).toISOString(),
            status: 'active',
            outcome: null,
        };
        env.KV_HISTORY.__store.set('contract:localhost:prec-1', JSON.stringify(contract));

        // POST to /contract/evaluate/prec-1 must NOT be treated as
        // POST /contract/:id with id="evaluate/prec-1"
        const req = makeRequest('/dashboard/actions/contract/evaluate/prec-1', {
            body: { currentMetrics: { clicks: 130 } },
        });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.success).toBe(true);
        expect(data.outcome).toBeTruthy();
        expect(data.outcome.classification).toBeTruthy();
    });
});

// ═══════════════════════════════════════════════════════════════
// GET /dashboard/actions/contract/:id — Get contract
// ═══════════════════════════════════════════════════════════════

describe('GET /dashboard/actions/contract/:id', () => {
    it('returns contract when it exists', async () => {
        const env = makeEnv();
        const contract = { id: 'contract-g1', actionId: 'g1', status: 'active', kpi: 'ctr' };
        env.KV_HISTORY.__store.set('contract:localhost:g1', JSON.stringify(contract));

        const req = makeRequest('/dashboard/actions/contract/g1', { method: 'GET' });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.contract).toBeTruthy();
        expect(data.contract.actionId).toBe('g1');
    });

    it('returns null contract for non-existent ID', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/nope', { method: 'GET' });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.contract).toBeNull();
    });
});

// ═══════════════════════════════════════════════════════════════
// GET /dashboard/actions/contracts — List contracts
// ═══════════════════════════════════════════════════════════════

describe('GET /dashboard/actions/contracts', () => {
    it('returns empty list when no contracts exist', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contracts', { method: 'GET' });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.contracts).toEqual([]);
        expect(data.outcomeScores).toEqual({});
    });

    it('returns contracts and outcome scores', async () => {
        const env = makeEnv();
        const c = { id: 'contract-l1', actionId: 'l1', status: 'active', scope: 'localhost', createdAt: new Date().toISOString() };
        env.KV_HISTORY.__store.set('contract:localhost:l1', JSON.stringify(c));
        const score = { category: 'seo', totalEvaluations: 3, positiveCount: 2, averageSuccessRate: 0.8 };
        env.KV_HISTORY.__store.set('outcome-score:localhost:seo', JSON.stringify(score));

        const req = makeRequest('/dashboard/actions/contracts', { method: 'GET' });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(res.status).toBe(200);
        expect(data.contracts).toHaveLength(1);
        expect(data.outcomeScores.seo).toBeTruthy();
        expect(data.outcomeScores.seo.totalEvaluations).toBe(3);
    });
});

// ═══════════════════════════════════════════════════════════════
// Scope derivation
// ═══════════════════════════════════════════════════════════════

describe('Scope derivation', () => {
    it('uses X-Contract-Scope header when provided', async () => {
        const env = makeEnv();
        const payload = validPayload();
        const req = makeRequest('/dashboard/actions/contract/scoped-1', {
            body: payload,
            headers: { 'X-Contract-Scope': 'my-tenant' },
        });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.contract.scope).toBe('my-tenant');
    });

    it('falls back to hostname when no header', async () => {
        const env = makeEnv();
        const req = makeRequest('/dashboard/actions/contract/scope-2', { body: validPayload() });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(data.success).toBe(true);
        // localhost is the hostname from makeRequest
        expect(data.contract.scope).toBe('localhost');
    });
});

// ═══════════════════════════════════════════════════════════════
// Inline contract on start route
// ═══════════════════════════════════════════════════════════════

describe('Inline contract on start route', () => {
    it('attaches contract when body.contract is provided on start', async () => {
        const env = makeEnv();
        seedRec(env, 'rec-inline');
        const req = makeRequest('/dashboard/actions/start/rec-inline', {
            body: {
                type: 'cockpit',
                title: 'Test',
                contract: validPayload(),
            },
        });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.contractAttached).toBe(true);
        expect(data.contract).toBeTruthy();
    });

    it('starts action without contract when body.contract is absent', async () => {
        const env = makeEnv();
        seedRec(env, 'rec-nocontract');
        const req = makeRequest('/dashboard/actions/start/rec-nocontract', {
            body: { type: 'cockpit', title: 'Test' },
        });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.contractAttached).toBe(false);
    });

    it('starts action even when contract validation fails', async () => {
        const env = makeEnv();
        seedRec(env, 'rec-badcontract');
        const req = makeRequest('/dashboard/actions/start/rec-badcontract', {
            body: {
                type: 'cockpit',
                title: 'Test',
                contract: { hypothesis: 'x' }, // too short
            },
        });
        const res = await handleDashboardActions(req, env, {});
        const data = await res.json();
        // Start should still succeed even if contract attachment fails
        expect(data.success).toBe(true);
        expect(data.contractAttached).toBe(false);
    });
});
