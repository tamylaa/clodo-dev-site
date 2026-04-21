/**
 * Local SEO Detector — Identifies local search intent queries and flags
 * local SEO opportunities based on GSC query patterns.
 *
 * Detects:
 *   - "near me" / "nearby" / geo-modifier queries in GSC data
 *   - City/region name signals in high-impression queries
 *   - Google Business Profile opportunity flags
 *   - Local pack opportunity scoring
 *
 * @module insights/local-seo-detector
 */

import {
    LOCAL_SEO_THRESHOLDS,
    LOCAL_SEO_SEVERITY,
    LOCAL_INTENT_RE,
    CITY_SIGNAL_RE,
    GBP_SIGNAL_RE,
} from '../config/analysis-constants.mjs';

/**
 * Detect local SEO opportunities from consolidated analytics data.
 *
 * @param {object} consolidatedData - Consolidated analytics data with GSC queries.
 * @param {object} [options] - Additional options (contentAudit, etc.).
 * @returns {Array<object>} Array of insight objects.
 */
export function detectLocalSEOOpportunities(consolidatedData, _options = {}) {
    const insights = [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!queries.length) {
        return insights;
    }

    // Classify queries by local intent
    const localQueries = [];
    const gbpQueries = [];
    let totalLocalImpressions = 0;
    let totalLocalClicks = 0;

    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const impressions = q.impressions || 0;
        const clicks = q.clicks || 0;
        const position = q.position || 100;

        if (impressions < LOCAL_SEO_THRESHOLDS.MIN_IMPRESSIONS) {
            continue;
        }

        const isLocalIntent = LOCAL_INTENT_RE.test(query);
        const isCitySignal = CITY_SIGNAL_RE.test(query);
        const isGBPSignal = GBP_SIGNAL_RE.test(query);

        if (isLocalIntent || isCitySignal) {
            localQueries.push({ query, impressions, clicks, position, isGBPSignal });
            totalLocalImpressions += impressions;
            totalLocalClicks += clicks;
        }

        if (isGBPSignal) {
            gbpQueries.push({ query, impressions, clicks, position });
        }
    }

    if (localQueries.length < LOCAL_SEO_THRESHOLDS.MIN_LOCAL_QUERIES && gbpQueries.length < 2) {
        return insights;
    }

    // Sort by impressions descending
    localQueries.sort((a, b) => b.impressions - a.impressions);

    // Determine owned vs unowned local queries
    const ownedLocal = localQueries.filter((q) => q.position <= LOCAL_SEO_THRESHOLDS.OWNED_POSITION);
    const unownedLocal = localQueries.filter((q) => q.position > LOCAL_SEO_THRESHOLDS.OWNED_POSITION);

    // Compute severity based on count of unowned local queries
    const severity =
        unownedLocal.length >= LOCAL_SEO_SEVERITY.HIGH_LOCAL_QUERY_COUNT
            ? 'high'
            : unownedLocal.length >= LOCAL_SEO_SEVERITY.MEDIUM_LOCAL_QUERY_COUNT
                ? 'medium'
                : 'low';

    // Main local SEO opportunity insight (only if enough local queries)
    const localOwnershipPct = localQueries.length > 0 ? ownedLocal.length / localQueries.length : 0;
    const unownedImpressions = unownedLocal.reduce((sum, q) => sum + q.impressions, 0);

    if (localQueries.length >= LOCAL_SEO_THRESHOLDS.MIN_LOCAL_QUERIES) {
        insights.push({
            type: 'local-seo',
            severity,
            title: `Local search demand detected: ${localQueries.length} queries with ${totalLocalImpressions.toLocaleString()} impressions`,
            description:
                `Your site receives ${localQueries.length} local-intent queries ` +
                `(${totalLocalImpressions.toLocaleString()} impressions). ` +
                `You own ${ownedLocal.length} of these (top ${LOCAL_SEO_THRESHOLDS.OWNED_POSITION}), ` +
                `leaving ${unownedLocal.length} uncaptured queries with ${unownedImpressions.toLocaleString()} impressions.`,
            data: {
                totalLocalQueries: localQueries.length,
                ownedCount: ownedLocal.length,
                unownedCount: unownedLocal.length,
                totalLocalImpressions,
                totalLocalClicks,
                localOwnershipPct: Math.round(localOwnershipPct * 100) / 100,
                topLocal: localQueries.slice(0, 10).map((q) => ({
                    query: q.query,
                    impressions: q.impressions,
                    position: Math.round(q.position * 10) / 10,
                    owned: q.position <= LOCAL_SEO_THRESHOLDS.OWNED_POSITION,
                })),
                topUnowned: unownedLocal.slice(0, 5).map((q) => ({
                    query: q.query,
                    impressions: q.impressions,
                    position: Math.round(q.position * 10) / 10,
                })),
            },
            suggestedAction:
                unownedLocal.length > 0
                    ? 'Add location-specific landing pages or optimize existing pages with local schema (LocalBusiness), NAP data, and geo-targeted content.'
                    : 'Maintain local SEO presence. Consider adding LocalBusiness schema if not present.',
            projectedImpact: Math.round(unownedImpressions * 0.05),
            agentAction: 'optimize_local_seo',
        });
    }

    // GBP opportunity insight (if directions/hours/reviews queries exist)
    if (gbpQueries.length >= 2) {
        const gbpImpressions = gbpQueries.reduce((sum, q) => sum + q.impressions, 0);
        insights.push({
            type: 'local-seo',
            severity: 'medium',
            title: `Google Business Profile signals: ${gbpQueries.length} queries indicate GBP demand`,
            description:
                `${gbpQueries.length} queries reference directions, hours, reviews, or maps — ` +
                `signals that users expect a Google Business Profile. ` +
                `Ensuring your GBP is verified, complete, and optimized can capture these ${gbpImpressions.toLocaleString()} impressions.`,
            data: {
                gbpQueryCount: gbpQueries.length,
                totalGBPImpressions: gbpImpressions,
                topGBPQueries: gbpQueries.slice(0, 5).map((q) => ({
                    query: q.query,
                    impressions: q.impressions,
                })),
            },
            suggestedAction:
                'Verify and optimize your Google Business Profile. Add hours, photos, and respond to reviews.',
            projectedImpact: Math.round(gbpImpressions * 0.03),
            agentAction: 'optimize_gbp',
        });
    }

    return insights;
}
