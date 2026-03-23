/**
 * Disappearing Pages Detector
 *
 * Identifies pages that are silently dropping out of Google's index by
 * comparing current indexing results with historical page presence in GSC data.
 *
 * Algorithm:
 *   1. Build a "known pages" set from pageDateSeries (pages with recent impressions)
 *   2. Cross-reference with URL Inspection results (indexingState !== 'INDEXED')
 *   3. Detect pages that HAD traffic but now show zero impressions in trailing 7 days
 *   4. Flag pages where indexing state changed from INDEXED to NOT_INDEXED
 *   5. Severity based on historical traffic volume lost
 *
 * Data sources:
 *   - consolidatedData.pageDateSeries (page × date from gsc-fetcher)
 *   - options.indexingResults (URL Inspection API data)
 *
 * Inspired by Jarno Bobbink's "GSC Wizard" indexing monitor concept:
 *   pages that "quietly disappear" from the index without any manual action.
 */

/** Minimum impressions in baseline to qualify as "was indexed" */
const MIN_BASELINE_IMPRESSIONS = 20;

/** Days of zero impressions before flagging as "disappeared" */
const ZERO_DAYS_THRESHOLD = 7;

/** Minimum historical daily avg impressions to be worth flagging */
const MIN_DAILY_AVG_IMPRESSIONS = 2;

/** Maximum pages to report individually (avoid noise) */
const MAX_INDIVIDUAL_PAGES = 10;

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {Object} [options.indexingResults] - URL Inspection data { results: [...] }
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectDisappearingPages(consolidatedData, options = {}) {
    const pageDateSeries = consolidatedData?.gsc?.pageDateSeries || consolidatedData?.pageDateSeries || [];
    if (pageDateSeries.length === 0) { return []; }

    const indexingResults = options.indexingResults?.results || [];
    const indexingMap = new Map();
    for (const r of indexingResults) {
        if (r.url) {
            indexingMap.set(r.url, r);
        }
    }

    // ── Group date-series by page ─────────────────────────────────────
    const byPage = _groupBy(pageDateSeries, 'page');

    /** @type {Array<{ page: string, priorAvgImpressions: number, priorAvgClicks: number, zeroDays: number, indexingState: string|null, estimatedMonthlyLoss: number }>} */
    const disappearingPages = [];

    for (const [page, entries] of Object.entries(byPage)) {
        const sorted = entries.sort((a, b) => a.date.localeCompare(b.date));
        if (sorted.length < 14) { continue; } // Need at least 2 weeks of data

        // Split into trailing 7d vs prior 28d
        const recentDays = sorted.slice(-ZERO_DAYS_THRESHOLD);
        const priorDays = sorted.slice(-35, -ZERO_DAYS_THRESHOLD);
        if (priorDays.length < 7) { continue; }

        const recentTotalImpressions = recentDays.reduce((s, d) => s + (d.impressions || 0), 0);
        const priorAvgImpressions = _avg(priorDays, 'impressions');
        const priorAvgClicks = _avg(priorDays, 'clicks');

        // Skip pages with negligible baseline traffic
        if (priorAvgImpressions < MIN_DAILY_AVG_IMPRESSIONS) { continue; }
        if (priorAvgImpressions * priorDays.length < MIN_BASELINE_IMPRESSIONS) { continue; }

        // Core detection: page had traffic but now has ZERO impressions for 7+ days
        if (recentTotalImpressions > 0) { continue; }

        // Optional: cross-reference with URL Inspection data
        const indexingInfo = indexingMap.get(page);
        const indexingState = indexingInfo?.indexingState || null;

        // If we have indexing data and page IS indexed, skip (GSC lag, not deindexed)
        if (indexingState === 'INDEXED') { continue; }

        const estimatedMonthlyLoss = Math.max(0, Math.round(priorAvgClicks * 30));

        disappearingPages.push({
            page,
            priorAvgImpressions: Math.round(priorAvgImpressions * 10) / 10,
            priorAvgClicks: Math.round(priorAvgClicks * 10) / 10,
            zeroDays: recentDays.length,
            indexingState,
            estimatedMonthlyLoss,
        });
    }

    // Sort by monthly loss (highest value first)
    disappearingPages.sort((a, b) => b.estimatedMonthlyLoss - a.estimatedMonthlyLoss);

    /** @type {import('./insights-engine.mjs').InsightResult[]} */
    const insights = [];

    // Generate per-page insights (top N)
    for (const dp of disappearingPages.slice(0, MAX_INDIVIDUAL_PAGES)) {
        const severity = dp.estimatedMonthlyLoss >= 100 ? 'high'
            : dp.estimatedMonthlyLoss >= 30 ? 'medium'
                : 'low';

        const indexNote = dp.indexingState
            ? ` URL Inspection shows: ${dp.indexingState}.`
            : '';

        const causeHint = dp.indexingState === 'DISCOVERED_CURRENTLY_NOT_INDEXED'
            ? 'Google knows the page but chose not to index it — check crawl budget and content quality.'
            : dp.indexingState === 'CRAWLED_CURRENTLY_NOT_INDEXED'
                ? 'Google crawled the page but dropped it from the index — likely a quality signal.'
                : dp.indexingState === 'URL_IS_UNKNOWN_TO_GOOGLE'
                    ? 'Google no longer recognizes this URL — check for accidental noindex, robots.txt blocks, or redirect chains.'
                    : 'The page had consistent traffic but dropped to zero impressions. Check for noindex tags, redirects, or manual actions.';

        insights.push({
            type: 'disappearing-pages',
            severity,
            title: `${_shortPath(dp.page)} disappeared from search`,
            description: `This page averaged ${dp.priorAvgImpressions} impressions/day but has had zero impressions for ${dp.zeroDays}+ days, with an estimated loss of ${dp.estimatedMonthlyLoss} clicks/month.${indexNote}`,
            data: {
                page: dp.page,
                priorAvgImpressions: dp.priorAvgImpressions,
                priorAvgClicks: dp.priorAvgClicks,
                zeroDays: dp.zeroDays,
                indexingState: dp.indexingState,
                estimatedMonthlyLoss: dp.estimatedMonthlyLoss,
                pagesDisappearing: disappearingPages.length,
            },
            suggestedAction: causeHint,
            projectedImpact: dp.estimatedMonthlyLoss,
            agentAction: `inspect_url:${dp.page}`,
        });
    }

    // Summary insight when multiple pages are disappearing
    if (disappearingPages.length > 2) {
        const totalLoss = disappearingPages.reduce((s, p) => s + p.estimatedMonthlyLoss, 0);
        insights.unshift({
            type: 'disappearing-pages',
            severity: disappearingPages.some(p => p.estimatedMonthlyLoss >= 100) ? 'high' : 'medium',
            title: `${disappearingPages.length} pages silently disappeared from search`,
            description: `${disappearingPages.length} pages that previously had traffic now show zero impressions for ${ZERO_DAYS_THRESHOLD}+ days. Estimated total loss: ${totalLoss} clicks/month.`,
            data: {
                pagesDisappearing: disappearingPages.length,
                totalMonthlyLoss: totalLoss,
                topPages: disappearingPages.slice(0, 5).map(p => ({
                    page: p.page,
                    loss: p.estimatedMonthlyLoss,
                    indexingState: p.indexingState,
                })),
            },
            suggestedAction: `Investigate the ${disappearingPages.length} disappeared pages. Start with the highest-traffic pages: check for noindex tags, robots.txt blocks, redirect chains, or manual actions in Google Search Console.`,
            projectedImpact: totalLoss,
        });
    }

    return insights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

function _groupBy(arr, key) {
    const result = {};
    for (const item of arr) {
        const k = item[key];
        if (!result[k]) { result[k] = []; }
        result[k].push(item);
    }
    return result;
}

function _avg(arr, key) {
    if (arr.length === 0) { return 0; }
    return arr.reduce((s, item) => s + (item[key] || 0), 0) / arr.length;
}

function _shortPath(url) {
    try {
        return new URL(url).pathname;
    } catch {
        return url.length > 60 ? url.slice(0, 57) + '...' : url;
    }
}
