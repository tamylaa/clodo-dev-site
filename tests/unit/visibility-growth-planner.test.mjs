import { describe, it, expect, beforeEach } from 'vitest';
import { createMockKV } from '../helpers/mock-kv.js';
import {
    createVisibilityGrowthPlanner,
    deriveAnswerSurfaceSignals,
    enrichPathsWithAnswerSurfaceSignals,
    fitGrowthRate,
    project14DayBaseline,
    buildPathA_QuickWins,
    buildPathB_RankClimbers,
    buildPathC_ReachExpander,
    generateGrowthPlan,
} from '../../src/ai/visibility-growth-planner.mjs';

// ── Test helpers ──────────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
    return { KV_HISTORY: createMockKV(), ...overrides };
}

function makeDailyTotals(weeks = 8, baseImpressions = 1000, weeklyGrowth = 0.05) {
    const totals = [];
    const start = new Date('2026-01-01');
    for (let i = 0; i < weeks * 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const weekNum = Math.floor(i / 7);
        totals.push({
            date: d.toISOString().split('T')[0],
            impressions: Math.round(baseImpressions * Math.pow(1 + weeklyGrowth, weekNum)),
            clicks: Math.round(baseImpressions * Math.pow(1 + weeklyGrowth, weekNum) * 0.05),
        });
    }
    return totals;
}

function makeConsolidated({ dailyTotals, queries, pages } = {}) {
    return {
        gsc: {
            dailyTotals: dailyTotals ?? makeDailyTotals(),
            queries: queries ?? [
                { query: 'seo tools review', clicks: 10, impressions: 1000, ctr: 0.01, position: 3.0 },
                { query: 'keyword research guide', clicks: 20, impressions: 800, ctr: 0.025, position: 8.1 },
                { query: 'content optimization tips', clicks: 3, impressions: 500, ctr: 0.006, position: 7.5 },
                { query: 'best analytics platform', clicks: 5, impressions: 600, ctr: 0.008, position: 13.0 },
                { query: 'seo audit checklist', clicks: 1, impressions: 400, ctr: 0.003, position: 22.0 },
            ],
            pages: pages ?? [
                { page: '/blog/seo-tools', clicks: 80, impressions: 1200 },
                { page: '/blog/keyword-research', clicks: 30, impressions: 900 },
                { page: '/blog/analytics', clicks: 10, impressions: 400 },
            ],
        },
        summary: { totalClicks: 124, totalImpressions: 3300, avgCTR: 0.033, avgPosition: 10.7 },
    };
}

function makeOwnershipTrendline(overrides = {}) {
    return {
        rollups: {
            weekly: {
                groups: {
                    geo: { share: 0.42, delta: -0.04, samples: 120, confidenceHint: 'high' },
                    aeo: { share: 0.36, delta: -0.05, samples: 95, confidenceHint: 'high' },
                    aio: { share: 0.31, delta: -0.03, samples: 84, confidenceHint: 'medium' },
                    pz: { share: 0.11, delta: -0.02, samples: 52, confidenceHint: 'medium' },
                },
            },
            monthly: {
                groups: {
                    geo: { share: 0.47, delta: 0, samples: 310, confidenceHint: 'high' },
                    aeo: { share: 0.43, delta: 0, samples: 260, confidenceHint: 'high' },
                    aio: { share: 0.35, delta: 0, samples: 240, confidenceHint: 'medium' },
                    pz: { share: 0.14, delta: 0, samples: 180, confidenceHint: 'medium' },
                },
            },
        },
        ...overrides,
    };
}

// ── fitGrowthRate ─────────────────────────────────────────────────────────────

describe('fitGrowthRate()', () => {
    it('returns zero baseline when fewer than 14 days provided', () => {
        const result = fitGrowthRate([{ date: '2026-01-01', impressions: 100, clicks: 5 }]);
        expect(result.weeklyGrowthRate).toBe(0);
        expect(result.dailyImpressions).toBe(0);
        expect(result.weeksSampled).toBe(0);
    });

    it('detects positive growth trend', () => {
        const result = fitGrowthRate(makeDailyTotals(8, 1000, 0.05));
        expect(result.weeklyGrowthRate).toBeGreaterThan(0);
        expect(result.weeksSampled).toBeGreaterThanOrEqual(7);
    });

    it('detects flat/zero growth trend', () => {
        const result = fitGrowthRate(makeDailyTotals(8, 1000, 0));
        expect(Math.abs(result.weeklyGrowthRate)).toBeLessThanOrEqual(0.02);
    });

    it('caps extreme growth rates at ±30%/week', () => {
        const result = fitGrowthRate(makeDailyTotals(4, 100, 5.0));
        expect(result.weeklyGrowthRate).toBeLessThanOrEqual(0.30);
    });

    it('returns daily baseline from the most recent 14 days', () => {
        const result = fitGrowthRate(makeDailyTotals(8, 1000, 0));
        expect(result.dailyImpressions).toBeCloseTo(1000, -1);
    });

    it('handles unsorted daily totals consistently', () => {
        const sorted = makeDailyTotals(6, 500, 0.03);
        const r1 = fitGrowthRate(sorted);
        const r2 = fitGrowthRate([...sorted].reverse());
        expect(r1.weeklyGrowthRate).toBeCloseTo(r2.weeklyGrowthRate, 5);
    });
});

// ── project14DayBaseline ──────────────────────────────────────────────────────

describe('project14DayBaseline()', () => {
    it('projects positive impressions for a growing site', () => {
        const result = project14DayBaseline({ weeklyGrowthRate: 0.05, dailyImpressions: 1000, dailyClicks: 50 });
        expect(result.impressions).toBeGreaterThan(14000);
        expect(result.clicks).toBeGreaterThan(700);
    });

    it('returns 14 * daily for a zero-growth site', () => {
        const result = project14DayBaseline({ weeklyGrowthRate: 0, dailyImpressions: 500, dailyClicks: 25 });
        expect(result.impressions).toBe(7000);
        expect(result.clicks).toBe(350);
    });

    it('reflects decline for negative growth', () => {
        const result = project14DayBaseline({ weeklyGrowthRate: -0.10, dailyImpressions: 1000, dailyClicks: 50 });
        expect(result.impressions).toBeLessThan(14000);
        expect(result.growthPct).toBeLessThan(0);
    });
});

// ── buildPathA_QuickWins ──────────────────────────────────────────────────────

describe('buildPathA_QuickWins()', () => {
    it('returns id quick-wins', () => {
        expect(buildPathA_QuickWins(makeConsolidated(), 8).id).toBe('quick-wins');
    });

    it('identifies page-1 queries with CTR below 60% of expected', () => {
        const path = buildPathA_QuickWins(makeConsolidated(), 8);
        expect(path.signalCount).toBeGreaterThanOrEqual(1);
    });

    it('computes positive click uplift when signals exist', () => {
        expect(buildPathA_QuickWins(makeConsolidated(), 8).projectedUplift.clicks).toBeGreaterThan(0);
    });

    it('returns zero uplift when no page-1 CTR gaps exist', () => {
        const c = makeConsolidated({
            queries: [{ query: 'fine query', clicks: 0, impressions: 5, ctr: 0.30, position: 1.0 }],
        });
        const path = buildPathA_QuickWins(c, 4);
        expect(path.projectedUplift.clicks).toBe(0);
    });

    it('handles missing gsc data gracefully', () => {
        const path = buildPathA_QuickWins({}, 4);
        expect(path.signalCount).toBe(0);
        expect(path.projectedUplift.clicks).toBe(0);
    });

    it('topSignals contain expected fields', () => {
        const path = buildPathA_QuickWins(makeConsolidated(), 8);
        if (path.topSignals.length > 0) {
            const s = path.topSignals[0];
            expect(s).toHaveProperty('query');
            expect(s).toHaveProperty('position');
            expect(s).toHaveProperty('actualCTR');
            expect(s).toHaveProperty('expectedCTR');
            expect(s).toHaveProperty('estimatedClickUplift');
        }
    });
});

// ── buildPathB_RankClimbers ───────────────────────────────────────────────────

describe('buildPathB_RankClimbers()', () => {
    it('returns id rank-climbers', () => {
        expect(buildPathB_RankClimbers(makeConsolidated(), 8).id).toBe('rank-climbers');
    });

    it('identifies pos 4-15 queries with impressions >= 50', () => {
        const path = buildPathB_RankClimbers(makeConsolidated(), 8);
        expect(path.signalCount).toBeGreaterThanOrEqual(2);
    });

    it('computes positive click uplift', () => {
        expect(buildPathB_RankClimbers(makeConsolidated(), 8).projectedUplift.clicks).toBeGreaterThan(0);
    });

    it('returns zero signals when no qualifying queries', () => {
        const c = makeConsolidated({
            queries: [{ query: 'tiny', clicks: 0, impressions: 10, ctr: 0.01, position: 5 }],
        });
        const path = buildPathB_RankClimbers(c, 4);
        expect(path.signalCount).toBe(0);
        expect(path.projectedUplift.clicks).toBe(0);
    });

    it('topSignals include currentPosition and targetPosition', () => {
        const path = buildPathB_RankClimbers(makeConsolidated(), 8);
        if (path.topSignals.length > 0) {
            const s = path.topSignals[0];
            expect(s).toHaveProperty('currentPosition');
            expect(s).toHaveProperty('targetPosition');
            expect(s.targetPosition).toBeLessThan(s.currentPosition);
        }
    });
});

// ── buildPathC_ReachExpander ──────────────────────────────────────────────────

describe('buildPathC_ReachExpander()', () => {
    it('returns id reach-expander', () => {
        expect(buildPathC_ReachExpander(makeConsolidated(), 8).id).toBe('reach-expander');
    });

    it('identifies page-2 refresh candidates (pos 11-20, impressions >= 80)', () => {
        const path = buildPathC_ReachExpander(makeConsolidated(), 8);
        expect(path.refreshCount).toBeGreaterThanOrEqual(1);
    });

    it('computes positive impression uplift when pages exist', () => {
        expect(buildPathC_ReachExpander(makeConsolidated(), 8).projectedUplift.impressions).toBeGreaterThan(0);
    });

    it('handles empty data gracefully', () => {
        const path = buildPathC_ReachExpander({}, 4);
        expect(path.signalCount).toBe(0);
        expect(path.projectedUplift.clicks).toBe(0);
    });

    it('topGapTopics have expected fields', () => {
        const path = buildPathC_ReachExpander(makeConsolidated(), 8);
        if (path.topGapTopics.length > 0) {
            const t = path.topGapTopics[0];
            expect(t).toHaveProperty('topic');
            expect(t).toHaveProperty('queryCount');
            expect(t).toHaveProperty('totalImpressions');
            expect(t).toHaveProperty('type');
        }
    });
});

// ── Phase 2 signal derivation + blending ─────────────────────────────────────

describe('deriveAnswerSurfaceSignals()', () => {
    it('returns deterministic blended signals from ownership trendline + SERP insights', async () => {
        const signals = await deriveAnswerSurfaceSignals(makeConsolidated(), {
            ownershipTrendline: makeOwnershipTrendline(),
        });

        expect(signals.ownershipTrendlineAvailable).toBe(true);
        expect(signals.deteriorationDetected).toBe(true);
        expect(signals.surfaceMomentum.length).toBeGreaterThan(0);
        expect(signals).toHaveProperty('answerabilityScore');
        expect(signals).toHaveProperty('trustEvidenceScore');
    });

    it('returns neutral defaults when no trendline exists', async () => {
        const signals = await deriveAnswerSurfaceSignals(makeConsolidated(), {});
        expect(signals).toHaveProperty('answerabilityScore');
        expect(signals).toHaveProperty('trustEvidenceScore');
    });
});

describe('enrichPathsWithAnswerSurfaceSignals()', () => {
    it('adds answerability, trustEvidence, and pathScore fields per path', () => {
        const basePaths = [
            buildPathA_QuickWins(makeConsolidated(), 8),
            buildPathB_RankClimbers(makeConsolidated(), 8),
            buildPathC_ReachExpander(makeConsolidated(), 8),
        ];

        const { paths, suggestedPath } = enrichPathsWithAnswerSurfaceSignals(basePaths, {
            answerabilityScore: 60,
            trustEvidenceScore: 55,
            momentumDeltaPct: -3,
            deteriorationPressurePct: 6,
            positionZeroOpportunityCount: 4,
            missingSurfaceCount: 2,
            ownershipScore: 0.48,
            deteriorationDetected: true,
            ownershipTrendlineAvailable: true,
        });

        expect(paths).toHaveLength(3);
        expect(paths[0]).toHaveProperty('answerability');
        expect(paths[0]).toHaveProperty('trustEvidence');
        expect(paths[0]).toHaveProperty('pathScore');
        expect(paths[0]).toHaveProperty('phase2Scoring');
        expect(suggestedPath).toHaveProperty('id');
    });
});

// ── generateGrowthPlan ────────────────────────────────────────────────────────

describe('generateGrowthPlan()', () => {
    it('returns a structurally valid plan', () => {
        const plan = generateGrowthPlan(makeConsolidated());
        expect(plan.windowDays).toBe(14);
        expect(plan.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(plan.dataQuality).toHaveProperty('weeksSampled');
        expect(plan.current).toHaveProperty('dailyImpressions');
        expect(plan.baseline14Day).toHaveProperty('impressions');
        expect(plan.paths).toHaveLength(3);
        expect(plan.combinedBestCase).toHaveProperty('impressions');
    });

    it('paths have correct IDs in order', () => {
        const plan = generateGrowthPlan(makeConsolidated());
        expect(plan.paths[0].id).toBe('quick-wins');
        expect(plan.paths[1].id).toBe('rank-climbers');
        expect(plan.paths[2].id).toBe('reach-expander');
    });

    it('combined best-case >= baseline', () => {
        const plan = generateGrowthPlan(makeConsolidated());
        expect(plan.combinedBestCase.impressions).toBeGreaterThanOrEqual(plan.baseline14Day.impressions);
        expect(plan.combinedBestCase.clicks).toBeGreaterThanOrEqual(plan.baseline14Day.clicks);
    });

    it('flags insufficient data warning when < 4 weeks', () => {
        const plan = generateGrowthPlan(makeConsolidated({ dailyTotals: makeDailyTotals(2) }));
        expect(plan.dataQuality.hasEnoughData).toBe(false);
        expect(plan.dataQuality.warning).toBeTruthy();
    });

    it('handles empty consolidated data returning zero-state plan', () => {
        const plan = generateGrowthPlan({});
        expect(plan.current.dailyImpressions).toBe(0);
        expect(plan.baseline14Day.impressions).toBe(0);
    });

    it('includes phase 2 fields on each path when answer surface signals are provided', () => {
        const plan = generateGrowthPlan(makeConsolidated(), {
            answerSurfaceSignals: {
                answerabilityScore: 64,
                trustEvidenceScore: 58,
                momentumDeltaPct: -2,
                deteriorationPressurePct: 5,
                positionZeroOpportunityCount: 3,
                missingSurfaceCount: 1,
                ownershipScore: 0.52,
                deteriorationDetected: true,
                ownershipTrendlineAvailable: true,
                surfaceMomentum: [],
                serpSignalCount: 2,
                deteriorationSeverity: 'medium',
            },
        });

        expect(plan).toHaveProperty('answerSurfaceSignals');
        expect(plan).toHaveProperty('suggestedPath');
        for (const p of plan.paths) {
            expect(typeof p.answerability).toBe('number');
            expect(typeof p.trustEvidence).toBe('number');
            expect(typeof p.pathScore).toBe('number');
        }
    });
});

// ── VisibilityGrowthPlanner — generateAndSave / getLatestPlan ─────────────────

describe('VisibilityGrowthPlanner.generateAndSave()', () => {
    let env, planner;

    beforeEach(() => {
        env = makeEnv();
        planner = createVisibilityGrowthPlanner(env);
    });

    it('saves and retrieves a plan', async () => {
        const saved = await planner.generateAndSave('site-a', makeConsolidated());
        expect(saved.scope).toBe('site-a');
        expect(saved.paths).toHaveLength(3);
        const retrieved = await planner.getLatestPlan('site-a');
        expect(retrieved.scope).toBe('site-a');
        expect(retrieved.paths).toHaveLength(3);
    });

    it('returns null from getLatestPlan before any plan is generated', async () => {
        expect(await planner.getLatestPlan('unknown-scope')).toBeNull();
    });

    it('accumulates history snapshots up to 26', async () => {
        for (let i = 0; i < 30; i++) await planner.generateAndSave('site-a', makeConsolidated());
        const history = await planner.getHistory('site-a');
        expect(history.snapshots.length).toBe(26);
    });

    it('history snapshots contain required fields', async () => {
        await planner.generateAndSave('site-a', makeConsolidated());
        const history = await planner.getHistory('site-a');
        const snap = history.snapshots[0];
        expect(snap).toHaveProperty('date');
        expect(snap).toHaveProperty('dailyImpressions');
        expect(snap).toHaveProperty('dailyClicks');
        expect(snap).toHaveProperty('baseline14DayImpressions');
    });

    it('returns aiRefinement metadata when optional post-pass is enabled but AI engine is unavailable', async () => {
        const saved = await planner.generateAndSave('site-a', makeConsolidated(), {
            aiRefinement: { enabled: true },
        });
        expect(saved.aiRefinement).toEqual(
            expect.objectContaining({
                enabled: true,
                applied: false,
                reason: 'ai-engine-unavailable',
            })
        );
    });
});

// ── VisibilityGrowthPlanner.getGrowthView ─────────────────────────────────────

describe('VisibilityGrowthPlanner.getGrowthView()', () => {
    it('returns null plan and null history when nothing exists', async () => {
        const view = await createVisibilityGrowthPlanner(makeEnv()).getGrowthView('blank-scope');
        expect(view.plan).toBeNull();
        expect(view.history).toBeNull();
    });

    it('returns plan and history after generateAndSave', async () => {
        const env = makeEnv();
        const planner = createVisibilityGrowthPlanner(env);
        await planner.generateAndSave('site-b', makeConsolidated());
        const view = await planner.getGrowthView('site-b');
        expect(view.plan).not.toBeNull();
        expect(view.history).not.toBeNull();
        expect(view.plan.paths).toHaveLength(3);
        expect(view.history.snapshots).toHaveLength(1);
    });
});

// ── Legacy shim compatibility ─────────────────────────────────────────────────

describe('Legacy shims: recordProgress / getGrowthPlan', () => {
    it('recordProgress delegates to generateAndSave', async () => {
        const planner = createVisibilityGrowthPlanner(makeEnv());
        const result = await planner.recordProgress('site-c', makeConsolidated());
        expect(result).not.toBeNull();
        expect(result.paths).toHaveLength(3);
    });

    it('getGrowthPlan delegates to getGrowthView', async () => {
        const env = makeEnv();
        const planner = createVisibilityGrowthPlanner(env);
        await planner.generateAndSave('site-c', makeConsolidated());
        const view = await planner.getGrowthPlan('site-c');
        expect(view.plan).not.toBeNull();
    });
});
