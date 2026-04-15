/**
 * Sitemap Health Detector
 *
 * Flags XMLsitemap entries that resolve to 3xx redirects instead of a final
 * 200 URL. This is a leading cause of "site appears technically invisible"
 * for new or recently migrated sites — Google wastes crawl budget following
 * chains and may treat the sitemap as unreliable.
 *
 * Requires: options.sitemapHealth  (produced by _fetchSitemapHealth() in
 * the scheduled handler before the insights engine is called).
 * Shape: { siteUrl, totalParsed, checked: [{loc, status, redirectTo}], error? }
 */

import {
    SITEMAP_HEALTH_THRESHOLDS,
    SITEMAP_HEALTH_SEVERITY,
    SITEMAP_HEALTH_LIMITS,
} from '../config/analysis-constants.mjs';

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.sitemapHealth] - Pre-fetched sitemap spot-check data
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectSitemapHealth(consolidatedData, options = {}) {
    const health = options.sitemapHealth;

    // Sitemap was not fetched at all (no siteUrl configured, no fetch attempted)
    if (!health) {
        return [];
    }

    // Sitemap returned an error (404, non-XML, timeout)
    if (health.error) {
        return [
            {
                type: 'sitemap-health',
                severity: SITEMAP_HEALTH_SEVERITY.SITEMAP_MISSING,
                title: 'XML sitemap is missing or unreachable',
                description: `Could not fetch ${health.siteUrl ?? ''}/sitemap.xml: ${health.error}. Google cannot discover URLs through your sitemap, forcing it to rely solely on inbound links for crawl discovery.`,
                data: {
                    siteUrl: health.siteUrl,
                    error: health.error,
                    totalParsed: 0,
                    checked: 0,
                    redirectingCount: 0,
                    redirectingEntries: [],
                },
                suggestedAction:
                    'Ensure /sitemap.xml is publicly accessible, returns HTTP 200, and contains your canonical page URLs. Verify the Sitemap: directive in robots.txt points to the correct absolute URL.',
                projectedImpact: 0,
            },
        ];
    }

    const checked = Array.isArray(health.checked) ? health.checked : [];
    if (checked.length === 0) {
        return [];
    }

    const redirecting = checked.filter((e) => e.status >= 300 && e.status < 400);
    const errors = checked.filter((e) => e.status >= 400 || e.status === 0);
    const redirectRatio = redirecting.length / checked.length;

    const insights = [];

    // ── Redirecting entries insight ──────────────────────────────────────────
    if (redirecting.length > 0) {
        let severity;
        if (redirectRatio >= 0.9) {
            severity = SITEMAP_HEALTH_SEVERITY.ALL_REDIRECT;
        } else if (redirectRatio >= SITEMAP_HEALTH_THRESHOLDS.REDIRECT_RATIO_WARN * 2) {
            severity = SITEMAP_HEALTH_SEVERITY.MOSTLY_REDIRECT;
        } else if (redirectRatio >= SITEMAP_HEALTH_THRESHOLDS.REDIRECT_RATIO_WARN) {
            severity = SITEMAP_HEALTH_SEVERITY.SOME_REDIRECT;
        } else {
            return [];
        }

        const exampleRedirects = redirecting.slice(0, SITEMAP_HEALTH_LIMITS.MAX_REDIRECT_EXAMPLES);

        insights.push({
            type: 'sitemap-health',
            severity,
            title: `${redirecting.length} of ${checked.length} sampled sitemap URLs redirect instead of resolving directly`,
            description:
                `Your XML sitemap contains URLs that return ${redirecting[0]?.status ?? '3xx'} redirects. ` +
                `Google treats sitemap <loc> entries as canonical hints — when those URLs redirect, ` +
                `Google must follow the chain, which wastes crawl budget and signals weak canonical hygiene. ` +
                `This is a common cause of low indexation on recently migrated or locale-structured sites.`,
            data: {
                siteUrl: health.siteUrl,
                totalParsed: health.totalParsed || 0,
                checked: checked.length,
                redirectingCount: redirecting.length,
                errorCount: errors.length,
                redirectRatio: Number(redirectRatio.toFixed(2)),
                redirectingEntries: exampleRedirects.map((e) => ({
                    loc: e.loc,
                    status: e.status,
                    redirectTo: e.redirectTo || null,
                })),
            },
            suggestedAction:
                'Update your sitemap generator to output the final destination URL for every page (the URL after all redirects). ' +
                'For locale-structured sites, each <loc> must be the canonical locale URL (e.g. /en/blog/ not /blog). ' +
                'After fixing, resubmit the sitemap in Google Search Console.',
            projectedImpact: 0,
        });
    }

    // ── Error entries insight (4xx / unreachable) ────────────────────────────
    if (errors.length > 0) {
        insights.push({
            type: 'sitemap-health',
            severity: 'high',
            title: `${errors.length} sitemap URL${errors.length !== 1 ? 's' : ''} return errors (4xx / unreachable)`,
            description:
                `${errors.length} URLs listed in your sitemap return errors. Google will mark these as "404 / Crawled — currently not indexed" and stop trying to index them.`,
            data: {
                siteUrl: health.siteUrl,
                errorCount: errors.length,
                errorEntries: errors.slice(0, SITEMAP_HEALTH_LIMITS.MAX_REDIRECT_EXAMPLES).map((e) => ({
                    loc: e.loc,
                    status: e.status,
                })),
            },
            suggestedAction:
                'Remove 404 or unreachable URLs from your sitemap immediately. Only include URLs that return HTTP 200.',
            projectedImpact: 0,
        });
    }

    return insights;
}
