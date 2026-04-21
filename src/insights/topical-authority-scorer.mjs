/**
 * Topical Authority Depth Scorer — Evaluates how comprehensively a site
 * covers its key topics based on GSC query clusters and content analysis.
 *
 * Measures:
 *   - Topic coverage breadth (unique topic clusters)
 *   - Depth per topic (number of ranking queries per cluster)
 *   - Internal linking density within topic clusters
 *   - Content gap identification per topic
 *
 * @module insights/topical-authority-scorer
 */

import { TOPICAL_AUTHORITY_THRESHOLDS } from '../config/analysis-constants.mjs';

const STOP_WORDS = new Set([
    'a',
    'an',
    'the',
    'is',
    'are',
    'was',
    'were',
    'be',
    'been',
    'have',
    'has',
    'had',
    'do',
    'does',
    'did',
    'will',
    'would',
    'could',
    'should',
    'may',
    'might',
    'can',
    'to',
    'of',
    'in',
    'for',
    'on',
    'with',
    'at',
    'by',
    'from',
    'as',
    'into',
    'and',
    'but',
    'or',
    'not',
    'so',
    'very',
    'just',
    'about',
    'how',
    'what',
    'when',
    'where',
    'why',
    'which',
    'who',
    'this',
    'that',
    'these',
    'those',
    'your',
    'our',
    'my',
    'their',
    'its',
    'i',
    'me',
    'we',
    'you',
    'he',
    'she',
    'it',
    'they',
    'them',
]);

/**
 * Score topical authority depth.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function scoreTopicalAuthority(consolidatedData, _options = {}) {
    const insights = [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (queries.length < TOPICAL_AUTHORITY_THRESHOLDS.MIN_QUERIES) {
        return insights;
    }

    // Extract topic tokens from queries
    const topicFreq = {};
    const topicQueries = {};

    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const impressions = q.impressions || 0;

        if (impressions < 10) {
            continue;
        }

        const tokens = tokenize(query);
        for (const token of tokens) {
            topicFreq[token] = (topicFreq[token] || 0) + impressions;
            if (!topicQueries[token]) {
                topicQueries[token] = [];
            }
            topicQueries[token].push({
                query,
                impressions,
                position: q.position || 100,
            });
        }
    }

    // Identify top topics by total impressions
    const topTopics = Object.entries(topicFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, TOPICAL_AUTHORITY_THRESHOLDS.MAX_TOPICS)
        .map(([topic, totalImpressions]) => {
            const relatedQueries = topicQueries[topic] || [];
            const uniqueQueries = [...new Set(relatedQueries.map((q) => q.query))];
            const avgPosition =
                relatedQueries.reduce((s, q) => s + q.position, 0) / relatedQueries.length;

            // Depth score: queries-per-topic normalized
            const depthScore = Math.min(
                1.0,
                uniqueQueries.length / TOPICAL_AUTHORITY_THRESHOLDS.STRONG_TOPIC_QUERIES
            );

            // Authority score: based on average position
            const authorityScore = avgPosition <= 3 ? 1.0 : avgPosition <= 10 ? 0.6 : 0.3;

            return {
                topic,
                totalImpressions,
                uniqueQueryCount: uniqueQueries.length,
                avgPosition: Math.round(avgPosition * 10) / 10,
                depthScore: Math.round(depthScore * 100) / 100,
                authorityScore: Math.round(authorityScore * 100) / 100,
                compositeScore: Math.round(((depthScore + authorityScore) / 2) * 100) / 100,
                sampleQueries: relatedQueries.slice(0, 5).map((q) => q.query),
            };
        });

    if (topTopics.length === 0) {
        return insights;
    }

    // Compute overall topical authority score
    const avgComposite = topTopics.reduce((s, t) => s + t.compositeScore, 0) / topTopics.length;

    const weakTopics = topTopics.filter((t) => t.compositeScore < 0.5);
    const strongTopics = topTopics.filter((t) => t.compositeScore >= 0.7);

    const severity = avgComposite < 0.35 ? 'high' : avgComposite < 0.55 ? 'medium' : 'low';

    insights.push({
        type: 'topical-authority',
        severity,
        title: `Topical authority: ${Math.round(avgComposite * 100)}% across ${topTopics.length} topics`,
        description:
            `${strongTopics.length} topics show strong authority, ` +
            `${weakTopics.length} need deeper coverage. ` +
            `Average composite score: ${Math.round(avgComposite * 100)}%.`,
        data: {
            totalTopics: topTopics.length,
            avgCompositeScore: Math.round(avgComposite * 100) / 100,
            strongTopicCount: strongTopics.length,
            weakTopicCount: weakTopics.length,
            topics: topTopics.slice(0, 15).map((t) => ({
                topic: t.topic,
                totalImpressions: t.totalImpressions,
                uniqueQueryCount: t.uniqueQueryCount,
                avgPosition: t.avgPosition,
                compositeScore: t.compositeScore,
                sampleQueries: t.sampleQueries,
            })),
            weakTopics: weakTopics.slice(0, 5).map((t) => ({
                topic: t.topic,
                compositeScore: t.compositeScore,
                uniqueQueryCount: t.uniqueQueryCount,
            })),
        },
        suggestedAction:
            weakTopics.length > 0
                ? `Create comprehensive content for ${weakTopics.length} weak topics: ${weakTopics
                    .slice(0, 3)
                    .map((t) => t.topic)
                    .join(', ')}. ` + 'Build pillar pages with supporting articles to establish authority.'
                : 'Continue strengthening existing topics. Add supporting content and internal links.',
        projectedImpact: weakTopics.reduce((s, t) => s + t.totalImpressions, 0),
        agentAction: 'improve_topical_authority',
    });

    return insights;
}

function tokenize(query) {
    return query
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}
