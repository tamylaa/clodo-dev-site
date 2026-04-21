/**
 * PAA (People Also Ask) Extraction Tracker — Identifies PAA opportunities
 * from GSC question-query demand patterns.
 *
 * Until a live PAA API is wired up, this module infers PAA opportunities
 * heuristically from question-shaped queries in GSC data, ranking position,
 * and answer-surface classification.
 *
 * @module insights/paa-extraction-tracker
 */

import { SERP_OWNERSHIP_THRESHOLDS } from '../config/analysis-constants.mjs';

const QUESTION_RE =
    /^(who|what|when|where|why|how|which|can|does|do|is|are|was|were|will|should|could|would)\b/i;

/**
 * Track PAA opportunities from GSC query data.
 *
 * @param {object} consolidatedData - Consolidated analytics data with GSC queries.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function trackPAAOpportunities(consolidatedData, _options = {}) {
    const insights = [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!queries.length) {
        return insights;
    }

    // Find question-shaped queries (PAA candidates)
    const questionQueries = [];
    let totalQuestionImpressions = 0;
    let totalQuestionClicks = 0;

    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const impressions = q.impressions || 0;
        const position = q.position || 100;

        if (impressions < SERP_OWNERSHIP_THRESHOLDS.MIN_QUERY_IMPRESSIONS) {
            continue;
        }

        if (!QUESTION_RE.test(query)) {
            continue;
        }

        questionQueries.push({
            query,
            impressions,
            clicks: q.clicks || 0,
            position,
            isTopRanking: position <= 5,
            isStrikingDistance: position > 5 && position <= 15,
        });

        totalQuestionImpressions += impressions;
        totalQuestionClicks += q.clicks || 0;
    }

    if (questionQueries.length < 3) {
        return insights;
    }

    // Sort by impressions descending
    questionQueries.sort((a, b) => b.impressions - a.impressions);

    // Segment by position
    const topRanking = questionQueries.filter((q) => q.isTopRanking);
    const strikingDistance = questionQueries.filter((q) => q.isStrikingDistance);
    const remaining = questionQueries.filter((q) => !q.isTopRanking && !q.isStrikingDistance);

    // Severity based on striking distance opportunities
    const severity =
        strikingDistance.length >= 10 ? 'high' : strikingDistance.length >= 5 ? 'medium' : 'low';

    insights.push({
        type: 'paa-opportunity',
        severity,
        title: `PAA opportunities: ${questionQueries.length} question queries, ${strikingDistance.length} in striking distance`,
        description:
            `${questionQueries.length} question-shaped queries detected with ${totalQuestionImpressions.toLocaleString()} total impressions. ` +
            `${topRanking.length} rank in top 5 (likely PAA-eligible), ` +
            `${strikingDistance.length} are in striking distance (positions 6-15) — prime targets for PAA optimization.`,
        data: {
            totalQuestionQueries: questionQueries.length,
            totalQuestionImpressions,
            totalQuestionClicks,
            topRankingCount: topRanking.length,
            strikingDistanceCount: strikingDistance.length,
            remainingCount: remaining.length,
            topQuestions: questionQueries.slice(0, 15).map((q) => ({
                query: q.query,
                impressions: q.impressions,
                position: Math.round(q.position * 10) / 10,
                segment: q.isTopRanking ? 'top5' : q.isStrikingDistance ? 'striking' : 'tail',
            })),
            strikingDistanceQueries: strikingDistance.slice(0, 10).map((q) => ({
                query: q.query,
                impressions: q.impressions,
                position: Math.round(q.position * 10) / 10,
            })),
        },
        suggestedAction:
            strikingDistance.length > 0
                ? `Optimize ${strikingDistance.length} striking-distance question queries with concise, direct answers (40-60 words). Add FAQ schema and ensure content directly answers the question in the first paragraph.`
                : 'Continue monitoring question queries. Add FAQ schema to pages targeting question-intent keywords.',
        projectedImpact: strikingDistance.reduce((s, q) => s + q.impressions, 0),
        agentAction: 'optimize_paa_content',
    });

    return insights;
}
