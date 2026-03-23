/**
 * Link Graph Detector — Converts link graph analysis into InsightResult[] for the insights engine.
 *
 * Wraps the link-graph.mjs analysis module and surfaces orphan pages,
 * concentration warnings, and link suggestions as actionable insights.
 *
 * Data source: options.contentAudit from content-analyzer
 * Secondary: consolidatedData.gsc for severity enrichment
 *
 * @module insights/link-graph-detector
 */

import { buildLinkGraph } from '../analysis/link-graph.mjs';

/**
 * Detect internal link graph issues and generate insights.
 *
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {Object} [options.contentAudit] - Content audit from content-analyzer
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectLinkGraphIssues(consolidatedData, options = {}) {
    const { contentAudit } = options;
    if (!contentAudit?.pages?.length) { return []; }

    const eligiblePages = contentAudit.pages.filter(_isConfidenceEligible);
    const excludedLowConfidence = contentAudit.pages.length - eligiblePages.length;
    if (eligiblePages.length < 2) {
        if (excludedLowConfidence > 0) {
            return [{
                type: 'link-graph',
                severity: 'info',
                title: 'Link-graph scan deferred due to low crawl confidence',
                description: `${excludedLowConfidence} page${excludedLowConfidence !== 1 ? 's were' : ' was'} excluded because extraction confidence is low. Orphan/equity findings are suppressed to avoid false positives.`,
                data: {
                    totalPages: contentAudit.pages.length,
                    eligiblePages: eligiblePages.length,
                    excludedLowConfidence,
                },
                suggestedAction: 'Re-run content crawl with better rendering coverage, then rerun link-graph analysis.',
                projectedImpact: 0,
            }];
        }
        return [];
    }

    const filteredAudit = { ...contentAudit, pages: eligiblePages };

    const graph = buildLinkGraph(filteredAudit, consolidatedData);
    if (!graph || graph.metrics.totalPages === 0) { return []; }

    /** @type {import('./insights-engine.mjs').InsightResult[]} */
    const insights = [];

    // ── Orphan page insights ──────────────────────────────────────────
    const significantOrphans = graph.orphans.filter(o => o.severity === 'high');
    if (significantOrphans.length > 0) {
        insights.push({
            type: 'link-graph',
            severity: 'high',
            title: `${significantOrphans.length} orphan page${significantOrphans.length > 1 ? 's' : ''} with search traffic`,
            description: `Found ${significantOrphans.length} page${significantOrphans.length > 1 ? 's' : ''} receiving search impressions but with very few internal links pointing to ${significantOrphans.length > 1 ? 'them' : 'it'}. These pages are at risk because search engines may deprioritise poorly-connected content.`,
            data: {
                orphanCount: significantOrphans.length,
                healthScore: graph.metrics.healthScore,
                orphans: significantOrphans.slice(0, 5).map(o => ({
                    path: o.path,
                    inlinks: o.inlinks,
                    impressions: o.impressions,
                    clicks: o.clicks,
                    topQueries: o.topQueries,
                })),
                suggestions: graph.suggestions.slice(0, 5),
            },
            suggestedAction: `Add internal links to ${significantOrphans.length > 1 ? 'these orphan pages' : 'this orphan page'} from related hub content. Top suggestion: link from ${graph.suggestions[0]?.from || 'a hub page'} to ${graph.suggestions[0]?.to || significantOrphans[0]?.path || 'the orphan'}.`,
            projectedImpact: significantOrphans.reduce((sum, o) => sum + Math.round((o.impressions || 0) * 0.02), 0),
        });
    }

    // All orphans summary (including low-severity)
    if (graph.orphans.length > significantOrphans.length) {
        const lowOrphans = graph.orphans.filter(o => o.severity === 'low');
        if (lowOrphans.length > 0) {
            insights.push({
                type: 'link-graph',
                severity: 'low',
                title: `${lowOrphans.length} additional disconnected page${lowOrphans.length > 1 ? 's' : ''}`,
                description: `${lowOrphans.length} page${lowOrphans.length > 1 ? 's have' : ' has'} minimal internal links but no significant search traffic yet. Connecting them could improve crawl discovery.`,
                data: {
                    orphanCount: lowOrphans.length,
                    orphans: lowOrphans.slice(0, 5).map(o => ({ path: o.path, inlinks: o.inlinks })),
                },
                suggestedAction: 'Add these pages to relevant navigation menus or link from related content.',
                projectedImpact: lowOrphans.length * 2,
            });
        }
    }

    // ── Concentration warning ───────────────────────────────────────────
    if (graph.metrics.concentration.isConcentrated) {
        const c = graph.metrics.concentration;
        insights.push({
            type: 'link-graph',
            severity: 'medium',
            title: `Link equity concentrated on ${c.topPage || 'one page'}`,
            description: `${Math.round(c.topPageShare * 100)}% of all internal links point to a single page. This fragile architecture means most pages receive minimal link equity.`,
            data: {
                topPage: c.topPage,
                topPageShare: c.topPageShare,
                totalInternalLinks: c.totalInternalLinks,
                healthScore: graph.metrics.healthScore,
            },
            suggestedAction: `Distribute internal links more evenly. Link from ${c.topPage || 'the hub page'} to more supporting pages, and add cross-links between related content.`,
            projectedImpact: Math.round(c.totalInternalLinks * 0.01),
        });
    }

    // ── Architecture health summary (always, if we have data) ─────────
    if (graph.metrics.totalPages >= 5) {
        const score = graph.metrics.healthScore;
        const severity = score < 40 ? 'medium' : score < 70 ? 'low' : 'info';
        insights.push({
            type: 'link-graph',
            severity,
            title: `Link architecture health: ${score}/100`,
            description: `Analyzed ${graph.metrics.totalPages} pages with ${graph.metrics.totalInternalLinks} internal links (avg ${graph.metrics.avgLinksPerPage}/page). ${graph.metrics.orphanCount} orphan${graph.metrics.orphanCount !== 1 ? 's' : ''}, ${graph.metrics.hubCount} hub${graph.metrics.hubCount !== 1 ? 's' : ''}, ${graph.metrics.authorityCount} authority page${graph.metrics.authorityCount !== 1 ? 's' : ''}.`,
            data: {
                ...graph.metrics,
                hubs: graph.hubs.slice(0, 3).map(h => ({ path: h.path, outlinks: h.outlinks })),
                authorities: graph.authorities.slice(0, 3).map(a => ({ path: a.path, inlinks: a.inlinks })),
            },
            suggestedAction: score < 70
                ? 'Improve site architecture by connecting orphan pages and distributing links more evenly.'
                : 'Link architecture is healthy. Continue maintaining cross-links as new content is published.',
            projectedImpact: 0,
        });
    }

    if (excludedLowConfidence > 0) {
        insights.push({
            type: 'link-graph',
            severity: 'info',
            title: `${excludedLowConfidence} low-confidence page${excludedLowConfidence !== 1 ? 's' : ''} excluded from link graph`,
            description: `Link architecture metrics were computed on ${eligiblePages.length} high-confidence pages to reduce false positives from JS-only shells or partial HTML.`,
            data: {
                eligiblePages: eligiblePages.length,
                excludedLowConfidence,
                totalPages: contentAudit.pages.length,
            },
            suggestedAction: 'Improve crawl render coverage so all pages can be included in architecture analysis.',
            projectedImpact: 0,
        });
    }

    return insights;
}

/**
 * Accept medium/high confidence pages; missing confidence defaults to true
 * for backward compatibility with older content-audit snapshots.
 * @param {Object} page
 * @returns {boolean}
 */
function _isConfidenceEligible(page) {
    const confidence = page?.extractionConfidence || page?.elements?.extractionConfidence;
    return !confidence || confidence === 'high' || confidence === 'medium';
}
