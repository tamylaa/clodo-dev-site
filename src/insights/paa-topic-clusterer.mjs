/**
 * PAA Topic Clusterer — Groups question queries into semantic topic clusters
 * to identify content gaps and hub-page opportunities.
 *
 * Uses lightweight keyword-overlap clustering (no ML dependency):
 *   1. Extract stems/tokens from each question query
 *   2. Calculate Jaccard similarity between query token sets
 *   3. Agglomerative clustering with similarity threshold
 *   4. Rank clusters by total impressions
 *
 * @module insights/paa-topic-clusterer
 */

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
    'being',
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
    'shall',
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
    'through',
    'during',
    'before',
    'after',
    'above',
    'below',
    'between',
    'out',
    'off',
    'over',
    'under',
    'again',
    'further',
    'then',
    'once',
    'and',
    'but',
    'or',
    'nor',
    'not',
    'so',
    'very',
    'just',
    'about',
    'up',
    'down',
    'here',
    'there',
    'when',
    'where',
    'why',
    'how',
    'what',
    'which',
    'who',
    'whom',
    'this',
    'that',
    'these',
    'those',
    'i',
    'me',
    'my',
    'we',
    'our',
    'you',
    'your',
    'he',
    'him',
    'his',
    'she',
    'her',
    'it',
    'its',
    'they',
    'them',
    'their',
]);

const QUESTION_RE =
    /^(who|what|when|where|why|how|which|can|does|do|is|are|was|were|will|should|could|would)\b/i;

/** Similarity threshold for clustering (0-1, lower = more aggressive). */
const CLUSTER_SIMILARITY_THRESHOLD = 0.3;

/** Minimum cluster size to report. */
const MIN_CLUSTER_SIZE = 2;

/**
 * Cluster question queries into topic groups.
 *
 * @param {object} consolidatedData - Consolidated analytics data with GSC queries.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function clusterPAATopics(consolidatedData, _options = {}) {
    const insights = [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!queries.length) {
        return insights;
    }

    // Filter to question queries with minimum impressions
    const questionQueries = [];
    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const impressions = q.impressions || 0;

        if (impressions < 20 || !QUESTION_RE.test(query)) {
            continue;
        }

        questionQueries.push({
            query,
            impressions,
            clicks: q.clicks || 0,
            position: q.position || 100,
            tokens: tokenize(query),
        });
    }

    if (questionQueries.length < 3) {
        return insights;
    }

    // Agglomerative clustering
    const clusters = clusterQueries(questionQueries);

    // Filter small clusters and sort by total impressions
    const significantClusters = clusters
        .filter((c) => c.queries.length >= MIN_CLUSTER_SIZE)
        .map((c) => {
            const totalImpressions = c.queries.reduce((s, q) => s + q.impressions, 0);
            const totalClicks = c.queries.reduce((s, q) => s + q.clicks, 0);
            const avgPosition = c.queries.reduce((s, q) => s + q.position, 0) / c.queries.length;

            return {
                topic: deriveTopicLabel(c.queries),
                queryCount: c.queries.length,
                totalImpressions,
                totalClicks,
                avgPosition: Math.round(avgPosition * 10) / 10,
                queries: c.queries.map((q) => ({
                    query: q.query,
                    impressions: q.impressions,
                    position: Math.round(q.position * 10) / 10,
                })),
            };
        })
        .sort((a, b) => b.totalImpressions - a.totalImpressions);

    if (significantClusters.length === 0) {
        return insights;
    }

    // Content coverage analysis
    const hubOpportunities = significantClusters.filter(
        (c) => c.queryCount >= 3 && c.avgPosition > 5
    );

    insights.push({
        type: 'paa-topic-cluster',
        severity:
            hubOpportunities.length >= 3 ? 'high' : hubOpportunities.length > 0 ? 'medium' : 'low',
        title: `${significantClusters.length} question topic clusters identified (${hubOpportunities.length} hub opportunities)`,
        description:
            `${questionQueries.length} question queries group into ${significantClusters.length} topic clusters. ` +
            `${hubOpportunities.length} clusters have 3+ queries and rank outside top 5 — ideal hub page candidates.`,
        data: {
            totalQuestionQueries: questionQueries.length,
            totalClusters: significantClusters.length,
            hubOpportunities: hubOpportunities.length,
            topClusters: significantClusters.slice(0, 10).map((c) => ({
                topic: c.topic,
                queryCount: c.queryCount,
                totalImpressions: c.totalImpressions,
                avgPosition: c.avgPosition,
                sampleQueries: c.queries.slice(0, 3).map((q) => q.query),
            })),
        },
        suggestedAction:
            hubOpportunities.length > 0
                ? `Create hub/pillar pages for ${hubOpportunities.length} topic clusters. Each hub should comprehensively answer the cluster's questions with FAQ schema.`
                : 'Group related question queries into content clusters. Create supporting content that links back to main pages.',
        projectedImpact: hubOpportunities.reduce((s, c) => s + c.totalImpressions, 0),
        agentAction: 'create_topic_hubs',
    });

    return insights;
}

/**
 * Tokenize a query string into meaningful tokens.
 * @param {string} query
 * @returns {Set<string>}
 */
function tokenize(query) {
    return new Set(
        query
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, '')
            .split(/\s+/)
            .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
    );
}

/**
 * Compute Jaccard similarity between two token sets.
 * @param {Set<string>} a
 * @param {Set<string>} b
 * @returns {number}
 */
function jaccardSimilarity(a, b) {
    if (a.size === 0 && b.size === 0) {
        return 1;
    }
    let intersection = 0;
    for (const token of a) {
        if (b.has(token)) {
            intersection++;
        }
    }
    const union = a.size + b.size - intersection;
    return union > 0 ? intersection / union : 0;
}

/**
 * Agglomerative single-linkage clustering.
 * @param {Array<object>} queries - Query objects with .tokens Set.
 * @returns {Array<{ queries: Array<object> }>}
 */
function clusterQueries(queries) {
    // Initialize each query as its own cluster
    const clusters = queries.map((q) => ({ queries: [q] }));

    let merged = true;
    while (merged) {
        merged = false;
        let bestI = -1;
        let bestJ = -1;
        let bestSim = 0;

        for (let i = 0; i < clusters.length; i++) {
            for (let j = i + 1; j < clusters.length; j++) {
                const sim = clusterSimilarity(clusters[i], clusters[j]);
                if (sim > bestSim) {
                    bestSim = sim;
                    bestI = i;
                    bestJ = j;
                }
            }
        }

        if (bestSim >= CLUSTER_SIMILARITY_THRESHOLD && bestI >= 0) {
            // Merge j into i
            clusters[bestI].queries.push(...clusters[bestJ].queries);
            clusters.splice(bestJ, 1);
            merged = true;
        }
    }

    return clusters;
}

/**
 * Single-linkage similarity between two clusters.
 * @param {{ queries: Array<object> }} a
 * @param {{ queries: Array<object> }} b
 * @returns {number}
 */
function clusterSimilarity(a, b) {
    let maxSim = 0;
    for (const qa of a.queries) {
        for (const qb of b.queries) {
            const sim = jaccardSimilarity(qa.tokens, qb.tokens);
            if (sim > maxSim) {
                maxSim = sim;
            }
        }
    }
    return maxSim;
}

/**
 * Derive a topic label from a cluster of queries.
 * Uses the most common non-stop-word tokens.
 * @param {Array<object>} queries
 * @returns {string}
 */
function deriveTopicLabel(queries) {
    const tokenFreq = {};
    for (const q of queries) {
        for (const token of q.tokens) {
            tokenFreq[token] = (tokenFreq[token] || 0) + 1;
        }
    }

    const sorted = Object.entries(tokenFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([token]) => token);

    return sorted.join(' + ') || 'uncategorized';
}
