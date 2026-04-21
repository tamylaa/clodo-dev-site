/**
 * Content Freshness Scorer — Evaluates content freshness across pages
 * using dateModified, datePublished, and Last-Modified HTTP header.
 *
 * Scores:
 *   - Fresh: modified within 90 days
 *   - Stale: 90-180 days
 *   - Very stale: 180-365 days
 *   - Outdated: >365 days
 *
 * @module insights/content-freshness-scorer
 */

import { CONTENT_FRESHNESS_THRESHOLDS } from '../config/analysis-constants.mjs';

/**
 * Score content freshness across analyzed pages.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function scoreContentFreshness(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    const now = Date.now();
    const categories = { fresh: [], stale: [], veryStale: [], outdated: [], unknown: [] };

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;

        // Best available date (prefer dateModified > lastModifiedHeader > datePublished)
        const bestDate =
            elms.lastModifiedBest || elms.dateModified || elms.lastModifiedHeader || elms.datePublished;

        if (!bestDate) {
            categories.unknown.push(url);
            continue;
        }

        const dateMs = new Date(bestDate).getTime();
        if (isNaN(dateMs)) {
            categories.unknown.push(url);
            continue;
        }

        const ageDays = Math.floor((now - dateMs) / (1000 * 60 * 60 * 24));

        const entry = {
            url,
            ageDays,
            lastModified: bestDate,
            source: elms.dateModified
                ? 'dateModified'
                : elms.lastModifiedHeader
                    ? 'lastModifiedHeader'
                    : 'datePublished',
        };

        if (ageDays <= CONTENT_FRESHNESS_THRESHOLDS.FRESH_DAYS) {
            categories.fresh.push(entry);
        } else if (ageDays <= CONTENT_FRESHNESS_THRESHOLDS.STALE_DAYS) {
            categories.stale.push(entry);
        } else if (ageDays <= CONTENT_FRESHNESS_THRESHOLDS.VERY_STALE_DAYS) {
            categories.veryStale.push(entry);
        } else {
            categories.outdated.push(entry);
        }
    }

    const totalScored = pages.length - categories.unknown.length;
    const staleCount =
        categories.stale.length + categories.veryStale.length + categories.outdated.length;

    if (totalScored === 0) {
        return insights;
    }

    const freshPct = categories.fresh.length / totalScored;

    // Only emit if there's a freshness problem
    if (staleCount === 0 && categories.unknown.length < pages.length * 0.3) {
        return insights;
    }

    const severity =
        categories.outdated.length > totalScored * 0.3
            ? 'high'
            : staleCount > totalScored * 0.5
                ? 'medium'
                : 'low';

    insights.push({
        type: 'content-freshness',
        severity,
        title: `Content freshness: ${Math.round(freshPct * 100)}% fresh, ${staleCount} pages need updating`,
        description:
            `${categories.fresh.length} pages are fresh (≤${CONTENT_FRESHNESS_THRESHOLDS.FRESH_DAYS}d), ` +
            `${categories.stale.length} stale, ${categories.veryStale.length} very stale, ` +
            `${categories.outdated.length} outdated (>${CONTENT_FRESHNESS_THRESHOLDS.VERY_STALE_DAYS}d). ` +
            `${categories.unknown.length} pages have no date signals.`,
        data: {
            totalPages: pages.length,
            totalScored,
            fresh: categories.fresh.length,
            stale: categories.stale.length,
            veryStale: categories.veryStale.length,
            outdated: categories.outdated.length,
            unknown: categories.unknown.length,
            freshPct: Math.round(freshPct * 100) / 100,
            oldestPages: [...categories.outdated, ...categories.veryStale]
                .sort((a, b) => b.ageDays - a.ageDays)
                .slice(0, 10)
                .map((p) => ({
                    url: p.url,
                    ageDays: p.ageDays,
                    lastModified: p.lastModified,
                })),
            unknownUrls: categories.unknown.slice(0, 5),
        },
        suggestedAction:
            categories.outdated.length > 0
                ? `Prioritize updating ${categories.outdated.length} outdated pages (>1 year old). Add dateModified markup to track freshness.`
                : `Update ${staleCount} stale pages. Ensure dateModified is set after content updates.`,
        projectedImpact: staleCount,
        agentAction: 'refresh_stale_content',
    });

    // Unknown date pages
    if (categories.unknown.length > pages.length * 0.3) {
        insights.push({
            type: 'content-freshness',
            severity: 'medium',
            title: `${categories.unknown.length} pages missing date signals`,
            description:
                `${categories.unknown.length} of ${pages.length} pages have no dateModified, datePublished, or Last-Modified signals. ` +
                `Content freshness cannot be evaluated for these pages.`,
            data: {
                unknownCount: categories.unknown.length,
                sampleUrls: categories.unknown.slice(0, 10),
            },
            suggestedAction:
                'Add dateModified and datePublished structured data (schema.org) to all content pages.',
            projectedImpact: categories.unknown.length,
            agentAction: 'add_date_markup',
        });
    }

    return insights;
}
