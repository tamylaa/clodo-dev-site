/**
 * Conversational Query Optimizer — Analyzes GSC queries for conversational
 * and natural language patterns, scoring content readiness for voice/AI surfaces.
 *
 * Detects:
 *   - Question queries (who, what, where, when, why, how)
 *   - Long-tail natural language queries
 *   - Intent-driven patterns
 *   - Content gap between query intent and page structure
 *
 * @module insights/conversational-query-optimizer
 */

const QUESTION_RE = /^(who|what|where|when|why|how|can|does|is|are|should|would|will|do)\b/i;
const LONG_TAIL_MIN_WORDS = 5;

/**
 * Optimize for conversational queries.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function optimizeConversationalQueries(consolidatedData, _options = {}) {
    const insights = [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (queries.length < 10) {
        return insights;
    }

    // Classify queries
    const conversational = [];
    const standard = [];

    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const words = query.split(/\s+/).length;
        const isQuestion = QUESTION_RE.test(query);
        const isLongTail = words >= LONG_TAIL_MIN_WORDS;
        const position = q.position || 100;
        const impressions = q.impressions || 0;

        if (impressions < 5) {
            continue;
        }

        const entry = {
            query,
            impressions,
            clicks: q.clicks || 0,
            position: Math.round(position * 10) / 10,
            words,
            isQuestion,
            isLongTail,
        };

        if (isQuestion || isLongTail) {
            conversational.push(entry);
        } else {
            standard.push(entry);
        }
    }

    if (conversational.length === 0) {
        return insights;
    }

    const convPct = conversational.length / (conversational.length + standard.length);

    // Segment conversational queries by opportunity
    const wellRanking = conversational.filter((q) => q.position <= 5);
    const strikingDistance = conversational.filter((q) => q.position > 5 && q.position <= 15);
    const lowRanking = conversational.filter((q) => q.position > 15);

    const avgConvPosition =
        conversational.reduce((s, q) => s + q.position, 0) / conversational.length;
    const avgStdPosition =
        standard.length > 0 ? standard.reduce((s, q) => s + q.position, 0) / standard.length : 0;

    // Group questions by type
    const questionTypes = {};
    for (const q of conversational.filter((q) => q.isQuestion)) {
        const firstWord = (q.query || '').split(/\s+/)[0].toLowerCase();
        questionTypes[firstWord] = (questionTypes[firstWord] || 0) + 1;
    }

    const severity =
        strikingDistance.length > 10 ? 'high' : strikingDistance.length > 3 ? 'medium' : 'low';

    insights.push({
        type: 'conversational-query',
        severity,
        title: `${conversational.length} conversational queries (${strikingDistance.length} in striking distance)`,
        description:
            `${Math.round(convPct * 100)}% of queries are conversational/long-tail. ` +
            `${wellRanking.length} rank well (≤5), ${strikingDistance.length} are in striking distance (5-15), ` +
            `${lowRanking.length} need work. Avg conversational position: ${Math.round(avgConvPosition * 10) / 10}.`,
        data: {
            totalConversational: conversational.length,
            totalStandard: standard.length,
            conversationalPct: Math.round(convPct * 100),
            avgConversationalPosition: Math.round(avgConvPosition * 10) / 10,
            avgStandardPosition: Math.round(avgStdPosition * 10) / 10,
            wellRankingCount: wellRanking.length,
            strikingDistanceCount: strikingDistance.length,
            lowRankingCount: lowRanking.length,
            questionTypes: Object.entries(questionTypes)
                .sort((a, b) => b[1] - a[1])
                .map(([type, count]) => ({ type, count })),
            strikingDistanceQueries: strikingDistance
                .sort((a, b) => b.impressions - a.impressions)
                .slice(0, 10)
                .map((q) => ({
                    query: q.query,
                    position: q.position,
                    impressions: q.impressions,
                })),
            topConversational: conversational
                .sort((a, b) => b.impressions - a.impressions)
                .slice(0, 5)
                .map((q) => ({
                    query: q.query,
                    position: q.position,
                    impressions: q.impressions,
                })),
        },
        suggestedAction:
            `Optimize ${strikingDistance.length} striking-distance conversational queries. ` +
            'Add FAQ sections, direct question-answer formatting, and speakable markup for voice/AI surfaces.',
        projectedImpact: strikingDistance.reduce((s, q) => s + q.impressions, 0),
        agentAction: 'optimize_conversational',
    });

    return insights;
}
