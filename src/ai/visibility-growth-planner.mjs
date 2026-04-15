/**
 * Visibility Growth Planner — Generated Plans, Three Paths, 14-Day Window
 *
 * The planner does NOT ask users to define a target. Instead, it reads live
 * consolidated data and generates exactly ONE growth plan with THREE distinct
 * achievable paths the user can pursue over the next 14 days.
 *
 * The three paths are ranked by effort/speed tradeoff:
 *   Path A – "Quick Wins"    : CTR optimisation on existing page-1 impressions
 *   Path B – "Rank Climbers" : Push striking-distance queries to page 1
 *   Path C – "Reach Expander": Fill high-impression page-2 gaps with thin content refresh
 *
 * Each path carries:
 *   - A headline action (what to do)
 *   - Projected 14-day impression / click uplift (conservative)
 *   - Confidence level (high / medium / low) based on data quality
 *   - Specific signal rows that drive the estimate
 *
 * A site-wide 14-day projection is always generated independently of which
 * path the user picks — it is the baseline trajectory extrapolated from
 * fitGrowthRate() applied to 14 days.
 *
 * Data model:
 *   KV_HISTORY `growth-plan:{scope}`     — Latest generated plan (TTL 90 days)
 *   KV_HISTORY `growth-history:{scope}`  — Rolling snapshots of past plans (up to 26 weeks)
 */

import { TTL } from '../config/ttl.mjs';

// ── CTR Curve (industry average by position 1–10) ─────────────────────────
// Position 1 = 31.7%, 2 = 24.6%, … 2024 industry benchmarks.
// Positions > 10 (page 2+) default to 2.0%.
const CTR_CURVE = [
    null,  // index 0 unused
    0.317, // position 1
    0.246, // position 2
    0.187, // position 3
    0.137, // position 4
    0.097, // position 5
    0.074, // position 6
    0.059, // position 7
    0.047, // position 8
    0.038, // position 9
    0.032, // position 10
];

function estimatedCTRForPosition(pos) {
    const idx = Math.round(pos);
    if (idx >= 1 && idx <= 10) return CTR_CURVE[idx];
    return 0.02; // page 2+
}

// ── Confidence labels ─────────────────────────────────────────────────────
function confidenceLabel(weeksSampled, signalCount) {
    if (weeksSampled >= 8 && signalCount >= 10) return 'high';
    if (weeksSampled >= 4 && signalCount >= 5) return 'medium';
    return 'low';
}

// ── Topic extractor (lightweight) ─────────────────────────────────────────
function _coarseTopic(query) {
    const stopWords = new Set([
        'a', 'an', 'the', 'to', 'for', 'of', 'in', 'on', 'at', 'by', 'or', 'and',
        'how', 'what', 'why', 'when', 'where', 'best', 'top', 'vs', 'with', 'is',
    ]);
    const words = String(query || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !stopWords.has(w));
    return words.slice(0, 2).join(' ') || String(query).slice(0, 20);
}

// ── Topic breakdown helper ─────────────────────────────────────────────────
function _buildTopicBreakdown(signals, scoreFor) {
    const topicMap = {};
    for (const q of signals) {
        const topic = _coarseTopic(q.query);
        if (!topicMap[topic]) topicMap[topic] = { score: 0, queryCount: 0, impressions: 0 };
        topicMap[topic].score += scoreFor(q);
        topicMap[topic].queryCount++;
        topicMap[topic].impressions += q.impressions || 0;
    }
    return Object.entries(topicMap)
        .map(([topic, d]) => ({ topic, queryCount: d.queryCount, impressions: d.impressions, score: Math.round(d.score) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
}

// ── Growth rate fitting ────────────────────────────────────────────────────
/**
 * Fit a weekly growth rate from an array of daily GSC totals.
 *
 * @param {Array<{date:string, impressions:number, clicks:number}>} dailyTotals
 * @returns {{ weeklyGrowthRate:number, dailyImpressions:number, dailyClicks:number, weeksSampled:number }}
 */
export function fitGrowthRate(dailyTotals) {
    if (!Array.isArray(dailyTotals) || dailyTotals.length < 14) {
        return { weeklyGrowthRate: 0, dailyImpressions: 0, dailyClicks: 0, weeksSampled: 0 };
    }

    const sorted = [...dailyTotals].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const days = sorted.slice(-84); // up to 12 weeks

    const mid = Math.floor(days.length / 2);
    const firstHalf = days.slice(0, mid);
    const secondHalf = days.slice(mid);

    const avgFirstImp = firstHalf.reduce((s, d) => s + (d.impressions || 0), 0) / firstHalf.length;
    const avgSecondImp = secondHalf.reduce((s, d) => s + (d.impressions || 0), 0) / secondHalf.length;

    const weeksElapsed = (days.length / 2) / 7;
    const totalImpGrowth = avgFirstImp > 0 ? (avgSecondImp - avgFirstImp) / avgFirstImp : 0;
    const rawWeeklyRate = weeksElapsed > 0 ? totalImpGrowth / weeksElapsed : 0;

    // Cap at +/-30%/week to prevent extreme extrapolation on short datasets
    const weeklyGrowthRate = Math.max(-0.30, Math.min(0.30, rawWeeklyRate));

    // Baseline = mean of the most recent 14 days
    const recent = days.slice(-14);
    const dailyImpressions = recent.reduce((s, d) => s + (d.impressions || 0), 0) / recent.length;
    const dailyClicks = recent.reduce((s, d) => s + (d.clicks || 0), 0) / recent.length;

    return {
        weeklyGrowthRate,
        dailyImpressions: parseFloat(dailyImpressions.toFixed(2)),
        dailyClicks: parseFloat(dailyClicks.toFixed(2)),
        weeksSampled: Math.floor(days.length / 7),
    };
}

// ── Site-wide 14-day baseline projection ──────────────────────────────────
/**
 * Project 14-day impression + click totals based on current trajectory.
 * No action assumed — pure trendline extrapolation.
 *
 * @param {{ weeklyGrowthRate:number, dailyImpressions:number, dailyClicks:number }} rateData
 * @returns {{ impressions:number, clicks:number, dailyImpressionsRate:number, growthPct:number }}
 */
export function project14DayBaseline(rateData) {
    const { weeklyGrowthRate, dailyImpressions, dailyClicks } = rateData;
    const twoWeekGrowthFactor = Math.pow(1 + weeklyGrowthRate, 2);
    const projectedDailyImpressions = dailyImpressions * twoWeekGrowthFactor;
    const projectedDailyClicks = dailyClicks * twoWeekGrowthFactor;

    return {
        impressions: Math.round(projectedDailyImpressions * 14),
        clicks: Math.round(projectedDailyClicks * 14),
        dailyImpressionsRate: parseFloat(projectedDailyImpressions.toFixed(1)),
        growthPct: parseFloat((weeklyGrowthRate * 2 * 100).toFixed(1)),
    };
}

// ── Path A: Quick Wins ─────────────────────────────────────────────────────
/**
 * Page-1 queries where actual CTR is well below curve expectation.
 * Snippet / title fixes can close this gap within 14 days.
 *
 * @param {object} consolidatedData
 * @param {number} weeksSampled
 * @returns {object}
 */
export function buildPathA_QuickWins(consolidatedData, weeksSampled) {
    const queries = consolidatedData?.gsc?.queries || [];
    const GSC_COVERAGE_DAYS = 28;
    const REALISATION_RATE = 0.40;
    const WINDOW_DAYS = 14;

    const signals = queries
        .filter((q) => {
            const pos = q.position || 0;
            if (pos < 1 || pos > 10) return false;
            if ((q.impressions || 0) < 30) return false;
            return (q.ctr || 0) < estimatedCTRForPosition(pos) * 0.60;
        })
        .sort((a, b) => {
            const gapA = (estimatedCTRForPosition(a.position) - (a.ctr || 0)) * a.impressions;
            const gapB = (estimatedCTRForPosition(b.position) - (b.ctr || 0)) * b.impressions;
            return gapB - gapA;
        })
        .slice(0, 15);

    let impressionUplift = 0;
    let clickUplift = 0;
    for (const q of signals) {
        const expectedCTR = estimatedCTRForPosition(q.position);
        const ctrGap = expectedCTR - (q.ctr || 0);
        const dailyImpressions = (q.impressions || 0) / GSC_COVERAGE_DAYS;
        clickUplift += ctrGap * dailyImpressions * WINDOW_DAYS * REALISATION_RATE;
        impressionUplift += dailyImpressions * WINDOW_DAYS * 0.05;
    }

    const topicBreakdown = _buildTopicBreakdown(signals, (q) => {
        const expected = estimatedCTRForPosition(q.position);
        return (expected - (q.ctr || 0)) * (q.impressions || 0);
    });

    return {
        id: 'quick-wins',
        label: 'Quick Wins',
        headline: 'Fix snippet & title CTR gaps on existing page-1 rankings',
        description: 'These queries already rank on page 1 but earn far fewer clicks than their position warrants. Rewriting title tags and meta descriptions is a 1-2 day task that can show measurable results within 14 days.',
        effort: 'low',
        timeToImpact: '3-7 days',
        signalCount: signals.length,
        confidence: confidenceLabel(weeksSampled, signals.length),
        projectedUplift: {
            impressions: Math.round(impressionUplift),
            clicks: Math.round(clickUplift),
        },
        topSignals: signals.slice(0, 8).map((q) => ({
            query: q.query,
            position: parseFloat(q.position.toFixed(1)),
            impressions: q.impressions,
            actualCTR: parseFloat(((q.ctr || 0) * 100).toFixed(2)),
            expectedCTR: parseFloat((estimatedCTRForPosition(q.position) * 100).toFixed(2)),
            estimatedClickUplift: Math.round(
                (estimatedCTRForPosition(q.position) - (q.ctr || 0)) *
                ((q.impressions || 0) / GSC_COVERAGE_DAYS) *
                WINDOW_DAYS *
                REALISATION_RATE
            ),
        })),
        topicBreakdown,
    };
}

// ── Path B: Rank Climbers ──────────────────────────────────────────────────
/**
 * Queries ranked 4-15 with meaningful impressions.
 * Strengthening the matching pages can nudge rankings within 14 days.
 *
 * @param {object} consolidatedData
 * @param {number} weeksSampled
 * @returns {object}
 */
export function buildPathB_RankClimbers(consolidatedData, weeksSampled) {
    const queries = consolidatedData?.gsc?.queries || [];
    const GSC_COVERAGE_DAYS = 28;
    const REALISATION_RATE = 0.25;
    const WINDOW_DAYS = 14;

    const signals = queries
        .filter((q) => {
            const pos = q.position || 0;
            return pos >= 4 && pos <= 15 && (q.impressions || 0) >= 50;
        })
        .sort((a, b) => {
            const scoreA = (a.impressions || 0) / Math.pow(a.position, 1.5);
            const scoreB = (b.impressions || 0) / Math.pow(b.position, 1.5);
            return scoreB - scoreA;
        })
        .slice(0, 20);

    let impressionUplift = 0;
    let clickUplift = 0;
    for (const q of signals) {
        const targetPos = Math.max(1, Math.round(q.position) - 2);
        const currentCTR = estimatedCTRForPosition(q.position);
        const targetCTR = estimatedCTRForPosition(targetPos);
        const dailyImpressions = (q.impressions || 0) / GSC_COVERAGE_DAYS;
        clickUplift += (targetCTR - currentCTR) * dailyImpressions * WINDOW_DAYS * REALISATION_RATE;
        impressionUplift += dailyImpressions * WINDOW_DAYS * 0.10;
    }

    const topicBreakdown = _buildTopicBreakdown(signals, (q) => {
        const targetPos = Math.max(1, Math.round(q.position) - 2);
        return (estimatedCTRForPosition(targetPos) - estimatedCTRForPosition(q.position)) * (q.impressions || 0);
    });

    return {
        id: 'rank-climbers',
        label: 'Rank Climbers',
        headline: 'Strengthen existing content targeting near-page-1 queries',
        description: 'These queries are close to page 1 and already driving real impressions. Refreshing the matching pages with additional depth, internal links, and structured data can nudge rankings within 14 days for pages with existing authority.',
        effort: 'medium',
        timeToImpact: '7-14 days',
        signalCount: signals.length,
        confidence: confidenceLabel(weeksSampled, signals.length),
        projectedUplift: {
            impressions: Math.round(impressionUplift),
            clicks: Math.round(clickUplift),
        },
        topSignals: signals.slice(0, 8).map((q) => ({
            query: q.query,
            currentPosition: parseFloat(q.position.toFixed(1)),
            targetPosition: Math.max(1, Math.round(q.position) - 2),
            impressions: q.impressions,
            estimatedClickUplift: Math.round(
                (estimatedCTRForPosition(Math.max(1, Math.round(q.position) - 2)) -
                    estimatedCTRForPosition(q.position)) *
                ((q.impressions || 0) / GSC_COVERAGE_DAYS) *
                WINDOW_DAYS *
                REALISATION_RATE
            ),
        })),
        topicBreakdown,
    };
}

// ── Path C: Reach Expander ─────────────────────────────────────────────────
/**
 * Page-2+ queries with meaningful impressions indicate the site shows up for
 * a topic intent but lacks a dedicated well-optimised page.
 * Refreshing thin pages (pos 11-20) can rank faster; new pages start the clock.
 *
 * @param {object} consolidatedData
 * @param {number} weeksSampled
 * @returns {object}
 */
export function buildPathC_ReachExpander(consolidatedData, weeksSampled) {
    const queries = consolidatedData?.gsc?.queries || [];
    const pages = consolidatedData?.gsc?.pages || [];

    const GSC_COVERAGE_DAYS = 28;
    const avgDailyImpPerPage =
        pages.length > 0
            ? pages.reduce((s, p) => s + (p.impressions || 0), 0) / pages.length / GSC_COVERAGE_DAYS
            : 0;

    const refreshCandidates = queries
        .filter((q) => q.position >= 11 && q.position <= 20 && (q.impressions || 0) >= 80)
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 15);

    const newPageCandidates = queries
        .filter((q) => q.position > 20 && (q.impressions || 0) >= 150)
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 10);

    const REFRESH_REALISATION = 0.30;
    const NEW_PAGE_REALISATION = 0.08;
    const WINDOW_DAYS = 14;

    let impressionUplift = 0;
    let clickUplift = 0;
    for (const q of refreshCandidates) {
        const dailyImpressions = (q.impressions || 0) / GSC_COVERAGE_DAYS;
        clickUplift += estimatedCTRForPosition(5) * dailyImpressions * WINDOW_DAYS * REFRESH_REALISATION;
        impressionUplift += dailyImpressions * WINDOW_DAYS * REFRESH_REALISATION * 1.5;
    }
    for (const q of newPageCandidates) {
        impressionUplift += avgDailyImpPerPage * WINDOW_DAYS * NEW_PAGE_REALISATION;
        clickUplift += avgDailyImpPerPage * WINDOW_DAYS * NEW_PAGE_REALISATION * estimatedCTRForPosition(8);
    }

    // Build gap topic clusters for display
    const allGapQueries = [...refreshCandidates, ...newPageCandidates];
    const topicClusters = {};
    for (const q of allGapQueries) {
        const topic = _coarseTopic(q.query);
        if (!topicClusters[topic]) topicClusters[topic] = { queries: [], totalImpressions: 0 };
        topicClusters[topic].queries.push(q);
        topicClusters[topic].totalImpressions += q.impressions || 0;
    }

    const topGapTopics = Object.entries(topicClusters)
        .sort(([, a], [, b]) => b.totalImpressions - a.totalImpressions)
        .slice(0, 8)
        .map(([topic, d]) => ({
            topic,
            queryCount: d.queries.length,
            totalImpressions: d.totalImpressions,
            topQuery: d.queries[0]?.query || '',
            avgPosition: parseFloat(
                (d.queries.reduce((s, q) => s + (q.position || 0), 0) / d.queries.length).toFixed(1)
            ),
            type: d.queries[0]?.position <= 20 ? 'refresh' : 'new-page',
        }));

    return {
        id: 'reach-expander',
        label: 'Reach Expander',
        headline: 'Refresh thin pages and cover high-impression page-2 topic gaps',
        description: 'These queries show you have topical presence but no strong dedicated page. Refreshing existing thin pages (positions 11-20) can show results within 14 days. New pages for deeper page-2+ gaps start the ranking clock now.',
        effort: 'high',
        timeToImpact: '10-14 days (refresh) / 30+ days (new pages)',
        signalCount: refreshCandidates.length + newPageCandidates.length,
        refreshCount: refreshCandidates.length,
        newPageCount: newPageCandidates.length,
        confidence: confidenceLabel(weeksSampled, allGapQueries.length),
        projectedUplift: {
            impressions: Math.round(impressionUplift),
            clicks: Math.round(clickUplift),
        },
        topSignals: refreshCandidates.slice(0, 6).map((q) => ({
            query: q.query,
            position: parseFloat(q.position.toFixed(1)),
            impressions: q.impressions,
            type: 'refresh',
        })),
        topGapTopics,
    };
}

// ── Main Plan Generator ────────────────────────────────────────────────────
/**
 * Generate a complete growth plan from consolidated data.
 * Pure function — reads data, produces structured output, no KV writes.
 *
 * @param {object} consolidatedData — Full consolidated data from consolidator
 * @returns {object} GrowthPlan
 */
export function generateGrowthPlan(consolidatedData) {
    const dailyTotals = consolidatedData?.gsc?.dailyTotals || [];
    const rateData = fitGrowthRate(dailyTotals);
    const baseline = project14DayBaseline(rateData);

    const paths = [
        buildPathA_QuickWins(consolidatedData, rateData.weeksSampled),
        buildPathB_RankClimbers(consolidatedData, rateData.weeksSampled),
        buildPathC_ReachExpander(consolidatedData, rateData.weeksSampled),
    ];

    // Combined best-case: 80% realisation factor to discount overlap
    const combinedImpressions = Math.round(
        baseline.impressions + paths.reduce((s, p) => s + p.projectedUplift.impressions, 0) * 0.80
    );
    const combinedClicks = Math.round(
        baseline.clicks + paths.reduce((s, p) => s + p.projectedUplift.clicks, 0) * 0.80
    );

    const hasEnoughData = rateData.weeksSampled >= 4;

    return {
        generatedAt: new Date().toISOString(),
        windowDays: 14,
        dataQuality: {
            weeksSampled: rateData.weeksSampled,
            hasEnoughData,
            warning: hasEnoughData ? null : 'Fewer than 4 weeks of GSC data — projections are estimates only.',
        },
        current: {
            dailyImpressions: rateData.dailyImpressions,
            dailyClicks: rateData.dailyClicks,
            weeklyGrowthRatePct: parseFloat((rateData.weeklyGrowthRate * 100).toFixed(2)),
        },
        baseline14Day: {
            impressions: baseline.impressions,
            clicks: baseline.clicks,
            growthPct: baseline.growthPct,
            label: 'Status-quo trajectory (no action)',
        },
        paths,
        combinedBestCase: {
            impressions: combinedImpressions,
            clicks: combinedClicks,
            note: 'All three paths executed concurrently (80% realisation factor applied for overlap)',
        },
    };
}

// ── VisibilityGrowthPlanner class ──────────────────────────────────────────
export class VisibilityGrowthPlanner {
    constructor(env) {
        this.env = env;
    }

    /**
     * Generate and persist a fresh growth plan for the given scope.
     *
     * @param {string} scope
     * @param {object} consolidatedData
     * @returns {Promise<object>} the generated plan
     */
    async generateAndSave(scope, consolidatedData) {
        const plan = generateGrowthPlan(consolidatedData);
        plan.scope = scope;

        await this.env.KV_HISTORY.put(`growth-plan:${scope}`, JSON.stringify(plan), {
            expirationTtl: TTL.PROGRESS_HISTORY,
        });

        let history = await this.env.KV_HISTORY.get(`growth-history:${scope}`, 'json');
        if (!history) history = { scope, snapshots: [] };

        history.snapshots = [
            ...(history.snapshots || []),
            {
                date: plan.generatedAt.split('T')[0],
                dailyImpressions: plan.current.dailyImpressions,
                dailyClicks: plan.current.dailyClicks,
                weeklyGrowthRatePct: plan.current.weeklyGrowthRatePct,
                baseline14DayImpressions: plan.baseline14Day.impressions,
                baseline14DayClicks: plan.baseline14Day.clicks,
            },
        ].slice(-26);

        history.lastUpdatedAt = plan.generatedAt;
        await this.env.KV_HISTORY.put(`growth-history:${scope}`, JSON.stringify(history), {
            expirationTtl: TTL.PROGRESS_HISTORY,
        });

        return plan;
    }

    /** Get the latest saved growth plan. Returns null if none generated yet. */
    async getLatestPlan(scope) {
        return this.env.KV_HISTORY.get(`growth-plan:${scope}`, 'json');
    }

    /** Get the rolling plan history (weekly snapshots of trajectory). */
    async getHistory(scope) {
        return this.env.KV_HISTORY.get(`growth-history:${scope}`, 'json');
    }

    /** Get the full growth view: latest plan + history. */
    async getGrowthView(scope) {
        const [plan, history] = await Promise.all([
            this.getLatestPlan(scope),
            this.getHistory(scope),
        ]);
        return { plan, history };
    }

    // ── Legacy shims ─────────────────────────────────────────────────────────
    /** @deprecated Use generateAndSave() */
    async recordProgress(scope, consolidatedData) {
        return this.generateAndSave(scope, consolidatedData);
    }

    /** @deprecated Use getGrowthView() */
    async getGrowthPlan(scope) {
        return this.getGrowthView(scope);
    }
}

/** Factory */
export function createVisibilityGrowthPlanner(env) {
    return new VisibilityGrowthPlanner(env);
}
