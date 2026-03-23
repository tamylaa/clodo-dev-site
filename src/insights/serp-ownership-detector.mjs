/**
 * SERP Ownership Detector
 *
 * Phase 3 (SERP ownership depth): computes a position-weighted ownership score,
 * identifies near-win position-zero opportunities, and flags missing answer
 * surfaces against observed query demand.
 */

import { CTR_BENCHMARKS } from '../config/insight-constants.mjs';
import {
    SERP_OWNERSHIP_THRESHOLDS,
    SERP_OWNERSHIP_SEVERITY,
    SERP_OWNERSHIP_LIMITS,
} from '../config/analysis-constants.mjs';

const QUESTION_QUERY_RE = /^(what|how|why|when|where|who|can|does|is|should|will)\b/i;
const HOWTO_QUERY_RE = /^(how to|how do|how can|step by step|guide to)\b/i;
const COMMERCIAL_QUERY_RE = /\b(best|top|review|reviews|vs|compare|pricing|price|cost|buy)\b/i;
const VIDEO_QUERY_RE = /\b(video|demo|tutorial|walkthrough)\b/i;

/**
 * @param {Object} consolidatedData
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectSerpOwnershipDepth(consolidatedData, options = {}) {
    const queries = consolidatedData?.gsc?.queries || consolidatedData?.queries || [];
    const searchAppearances = consolidatedData?.searchAppearances || [];

    const trackedQueries = queries.filter(q =>
        (q?.impressions || 0) >= SERP_OWNERSHIP_THRESHOLDS.MIN_QUERY_IMPRESSIONS
        && Number.isFinite(q?.position)
    );

    if (trackedQueries.length < SERP_OWNERSHIP_THRESHOLDS.MIN_TRACKED_QUERIES) {
        return [];
    }

    const insights = [];
    const ownership = _computeOwnershipScore(trackedQueries);

    if (ownership.score < SERP_OWNERSHIP_THRESHOLDS.TARGET_OWNERSHIP_SCORE) {
        const severity = ownership.score < SERP_OWNERSHIP_THRESHOLDS.LOW_OWNERSHIP_SCORE
            ? SERP_OWNERSHIP_SEVERITY.HIGH
            : SERP_OWNERSHIP_SEVERITY.MEDIUM;

        const projectedImpact = Math.max(
            0,
            Math.round(
                ownership.totalImpressions
                * (SERP_OWNERSHIP_THRESHOLDS.TARGET_OWNERSHIP_SCORE - ownership.score)
                * 0.08
            )
        );

        insights.push({
            type: 'search-appearance',
            severity,
            title: `SERP ownership score is ${Math.round(ownership.score * 100)}% across tracked queries`,
            description: `Your current rankings capture a limited share of available click opportunity across ${ownership.trackedCount} priority queries (${ownership.totalImpressions.toLocaleString()} impressions). Strengthening top-of-page coverage can unlock faster growth than expanding keyword count alone.`,
            data: {
                ownershipScore: ownership.score,
                trackedQueryCount: ownership.trackedCount,
                trackedImpressions: ownership.totalImpressions,
                averagePosition: ownership.avgPosition,
                weakOwnershipQueries: ownership.weakSamples,
            },
            suggestedAction: 'Prioritize queries with high impressions and positions 2-8. Tighten intent match, improve snippet clarity, and add answer-first sections to push more terms into top-3 visibility.',
            projectedImpact,
            agentAction: 'improve_serp_ownership',
        });
    }

    const positionZero = _buildPositionZeroInsight(
        trackedQueries,
        options?.ownershipTrendline?.rollups?.weekly?.groups?.pz ?? null
    );
    if (positionZero) {
        insights.push(positionZero);
    }

    const answerSurface = _buildAnswerSurfaceInsight(trackedQueries, searchAppearances);
    if (answerSurface) {
        insights.push(answerSurface);
    }

    return insights;
}

function _computeOwnershipScore(queries) {
    const p1Ctr = CTR_BENCHMARKS[1] || 0.28;
    let weightedOwned = 0;
    let totalImpressions = 0;
    let weightedPosition = 0;

    const weakSamples = queries
        .map(q => {
            const impressions = q.impressions || 0;
            const ratio = Math.min(1, _ctrForPosition(q.position) / p1Ctr);
            const opportunityGap = impressions * (1 - ratio);
            return {
                query: q.query,
                position: q.position,
                impressions,
                ownershipRatio: ratio,
                opportunityGap,
            };
        })
        .sort((a, b) => b.opportunityGap - a.opportunityGap)
        .slice(0, SERP_OWNERSHIP_LIMITS.MAX_QUERY_SAMPLES);

    for (const q of queries) {
        const impressions = q.impressions || 0;
        const ratio = Math.min(1, _ctrForPosition(q.position) / p1Ctr);
        weightedOwned += impressions * ratio;
        totalImpressions += impressions;
        weightedPosition += (q.position || 0) * impressions;
    }

    const score = totalImpressions > 0 ? weightedOwned / totalImpressions : 0;
    const avgPosition = totalImpressions > 0 ? weightedPosition / totalImpressions : 0;

    return {
        score,
        trackedCount: queries.length,
        totalImpressions,
        avgPosition: Number(avgPosition.toFixed(1)),
        weakSamples,
    };
}

function _buildPositionZeroInsight(queries, priorPzRollup = null) {
    const candidates = queries
        .filter(q => QUESTION_QUERY_RE.test(q.query || ''))
        .filter(q => q.position > 1 && q.position <= SERP_OWNERSHIP_THRESHOLDS.POSITION_ZERO_MAX_POSITION)
        .sort((a, b) => (b.impressions || 0) - (a.impressions || 0));

    const totalImpressions = candidates.reduce((sum, q) => sum + (q.impressions || 0), 0);
    if (candidates.length < 2 || totalImpressions < SERP_OWNERSHIP_THRESHOLDS.QUESTION_QUERY_MIN_IMPRESSIONS) {
        return null;
    }

    // Compute current position-zero capture share (queries at position ≤ 1)
    const allQuestionQueries = queries.filter(q => QUESTION_QUERY_RE.test(q.query || ''));
    const pzOwned = allQuestionQueries.filter(q => Number(q.position || 0) <= 1).length;
    const pzShare = allQuestionQueries.length > 0 ? pzOwned / allQuestionQueries.length : 0;

    // Compute trend vs prior weekly rollup
    let positionZeroTrend = 'stable';
    let positionZeroShareDelta = 0;
    if (priorPzRollup && typeof priorPzRollup.share === 'number') {
        positionZeroShareDelta = Number((pzShare - priorPzRollup.share).toFixed(4));
        if (positionZeroShareDelta >= 0.02) { positionZeroTrend = 'won'; }
        else if (positionZeroShareDelta <= -0.02) { positionZeroTrend = 'lost'; }
    }

    const trendSuffix = positionZeroTrend === 'won'
        ? ` (↑ +${Math.round(positionZeroShareDelta * 100)}% vs last week)`
        : positionZeroTrend === 'lost'
            ? ` (↓ −${Math.round(Math.abs(positionZeroShareDelta) * 100)}% vs last week)`
            : '';

    return {
        type: 'search-appearance',
        severity: totalImpressions >= 1000 ? SERP_OWNERSHIP_SEVERITY.HIGH : SERP_OWNERSHIP_SEVERITY.MEDIUM,
        title: `${candidates.length} position-zero opportunities are within reach${trendSuffix}`,
        description: `Question-led queries already rank on page one, but likely miss direct-answer ownership. Capturing featured answers here can improve visibility and CTR without waiting for large ranking jumps.`,
        data: {
            candidateCount: candidates.length,
            candidateImpressions: totalImpressions,
            candidates: candidates
                .slice(0, SERP_OWNERSHIP_LIMITS.MAX_QUERY_SAMPLES)
                .map(q => ({ query: q.query, position: q.position, impressions: q.impressions || 0 })),
            positionZeroTrend,
            positionZeroShareDelta,
            pzShare: Number(pzShare.toFixed(4)),
            pzOwned,
            pzEligible: allQuestionQueries.length,
        },
        suggestedAction: 'For top candidate queries, place a concise answer block above the fold, add structured headings, and mirror the snippet format users currently see (paragraph, list, or table).',
        projectedImpact: Math.round(totalImpressions * 0.05),
        agentAction: 'optimize_position_zero_candidates',
    };
}

function _buildAnswerSurfaceInsight(queries, searchAppearances) {
    const appearanceTypes = new Set(
        searchAppearances
            .map(sa => (sa?.searchAppearance || sa?.type || '').toUpperCase())
            .filter(Boolean)
    );

    const latentDemand = {
        FAQ: _sumImpressions(queries, q => QUESTION_QUERY_RE.test(q.query || '')),
        HOWTO: _sumImpressions(queries, q => HOWTO_QUERY_RE.test(q.query || '')),
        REVIEW_SNIPPET: _sumImpressions(queries, q => COMMERCIAL_QUERY_RE.test(q.query || '')),
        VIDEO: _sumImpressions(queries, q => VIDEO_QUERY_RE.test(q.query || '')),
    };

    const missing = Object.entries(latentDemand)
        .filter(([, impressions]) => impressions >= SERP_OWNERSHIP_THRESHOLDS.FEATURE_GAP_MIN_IMPRESSIONS)
        .filter(([surface]) => !_hasSurface(appearanceTypes, surface))
        .sort((a, b) => b[1] - a[1])
        .slice(0, SERP_OWNERSHIP_LIMITS.MAX_MISSING_SURFACES)
        .map(([surface, impressions]) => ({ surface, impressions }));

    if (missing.length === 0) {
        return null;
    }

    const totalGapImpressions = missing.reduce((sum, item) => sum + item.impressions, 0);

    return {
        type: 'search-appearance',
        severity: totalGapImpressions >= 2000 ? SERP_OWNERSHIP_SEVERITY.HIGH : SERP_OWNERSHIP_SEVERITY.MEDIUM,
        title: `${missing.length} answer-surface formats are missing from your current footprint`,
        description: `Your query mix indicates strong demand for richer SERP formats, but current search appearance coverage does not show ownership for ${missing.map(m => m.surface).join(', ')}.`,
        data: {
            missingSurfaces: missing,
            currentSurfaceTypes: [...appearanceTypes],
            latentDemand,
            totalGapImpressions,
        },
        suggestedAction: 'Deploy schema and answer-oriented content templates by query intent: FAQ blocks for question terms, step formats for how-to terms, and review/product markup for commercial comparison terms.',
        projectedImpact: Math.round(totalGapImpressions * 0.04),
        agentAction: 'expand_answer_surface_coverage',
    };
}

function _sumImpressions(queries, predicate) {
    return queries.reduce((sum, q) => sum + (predicate(q) ? (q.impressions || 0) : 0), 0);
}

function _hasSurface(types, surface) {
    switch (surface) {
        case 'FAQ':
            return types.has('FAQ_PAGE') || types.has('FAQ_RICH_RESULT') || types.has('FAQ');
        case 'HOWTO':
            return types.has('HOWTO') || types.has('HOW_TO') || types.has('HOWTO_RICH_RESULT');
        case 'REVIEW_SNIPPET':
            return types.has('REVIEW_SNIPPET') || types.has('PRODUCT_RESULTS') || types.has('PRODUCT');
        case 'VIDEO':
            return types.has('VIDEO') || types.has('VIDEO_RICH_RESULT');
        default:
            return false;
    }
}

function _ctrForPosition(position) {
    const pos = Math.max(1, Math.round(position || 0));
    if (CTR_BENCHMARKS[pos] != null) {
        return CTR_BENCHMARKS[pos];
    }
    if (pos <= 10) {
        return CTR_BENCHMARKS[10] || 0.02;
    }
    if (pos <= 20) {
        return CTR_BENCHMARKS[15] || 0.005;
    }
    return CTR_BENCHMARKS[20] || 0.002;
}
