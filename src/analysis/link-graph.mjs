/**
 * Internal Link Graph — Site architecture analysis from crawled page data.
 *
 * Assembles crawled pages into a directed link graph and computes:
 *   - Orphan pages (few/no inbound internal links)
 *   - Hub pages (many outbound links — navigation, pillar content)
 *   - Authority pages (many inbound links — link equity concentration)
 *   - Link suggestions (connect orphans to topically related hubs)
 *   - Architecture health metrics
 *
 * Data flow:
 *   contentAudit.pages[] → extractLinkTargets() → buildAdjacency() → analyze()
 *
 * Design decisions:
 *   - Only internal links (same hostname) are included.
 *   - Link targets are extracted by re-parsing the HTML href list from
 *     content-analyzer's raw html, or by annotating the crawl data.
 *   - We normalise URLs to pathname (strips protocol, host, query, hash).
 *   - GSC metrics are cross-referenced for orphan severity (orphan with
 *     traffic = critical, without = low).
 *
 * @module analysis/link-graph
 */

import {
    LINK_GRAPH_THRESHOLDS,
    LINK_GRAPH_SEVERITY,
    LINK_GRAPH_LIMITS,
} from '../config/analysis-constants.mjs';

/**
 * @typedef {Object} LinkGraphResult
 * @property {Object}   adjacency      - { pathname: { outlinks: Set<string>, inlinks: Set<string> } }
 * @property {Object[]} orphans        - Pages with ≤ ORPHAN_MAX_INLINKS inbound links
 * @property {Object[]} hubs           - Pages with ≥ HUB_MIN_OUTLINKS outbound links
 * @property {Object[]} authorities    - Pages with ≥ AUTHORITY_MIN_INLINKS inbound links
 * @property {Object[]} suggestions    - Suggested links to connect orphans
 * @property {Object}   metrics        - Overall architecture health numbers
 */

/**
 * Build and analyse the internal link graph from content audit and GSC data.
 *
 * @param {Object} contentAudit - Output of analyzePages() from content-analyzer
 * @param {Object} [consolidatedData] - Optional GSC data for severity enrichment
 * @returns {LinkGraphResult}
 */
export function buildLinkGraph(contentAudit, consolidatedData) {
    if (!contentAudit?.pages?.length) {
        return _emptyResult();
    }

    // ── Step 1: Extract link relationships from crawled pages ─────────
    const { adjacency, pageSet } = buildAdjacencyMap(contentAudit.pages);

    // ── Step 2: Identify structural roles ─────────────────────────────
    const orphans = findOrphans(adjacency, pageSet);
    const hubs = findHubs(adjacency);
    const authorities = findAuthorities(adjacency);

    // ── Step 3: Compute link equity concentration ─────────────────────
    const concentration = computeConcentration(adjacency, pageSet);

    // ── Step 4: Cross-reference GSC for severity + suggestions ────────
    const gscPageMetrics = buildGscPageLookup(consolidatedData);
    const enrichedOrphans = enrichOrphansWithGsc(orphans, gscPageMetrics);
    const suggestions = generateLinkSuggestions(enrichedOrphans, hubs, adjacency, gscPageMetrics);

    // ── Step 5: Build summary metrics ─────────────────────────────────
    const metrics = buildMetrics(adjacency, pageSet, orphans, hubs, authorities, concentration);

    return {
        adjacency: serializeAdjacency(adjacency),
        orphans: enrichedOrphans,
        hubs,
        authorities,
        suggestions,
        metrics,
    };
}

// ─── Step 1: Adjacency Map Construction ─────────────────────────────────────

/**
 * Build a directed adjacency map from content audit pages.
 * Each page's HTML link targets are classified as internal (same host) links
 * and normalised to pathname for deduplication.
 */
function buildAdjacencyMap(pages) {
    const adjacency = {}; // pathname → { outlinks: Set, inlinks: Set }
    const pageSet = new Set();

    // First pass: register all known pages
    for (const page of pages.slice(0, LINK_GRAPH_LIMITS.MAX_PAGES)) {
        const path = normalisePath(page.url || page.finalUrl);
        if (!path) { continue; }
        pageSet.add(path);
        if (!adjacency[path]) {
            adjacency[path] = { outlinks: new Set(), inlinks: new Set() };
        }
    }

    // Second pass: extract internal link targets
    for (const page of pages.slice(0, LINK_GRAPH_LIMITS.MAX_PAGES)) {
        const sourcePath = normalisePath(page.url || page.finalUrl);
        if (!sourcePath || !adjacency[sourcePath]) { continue; }

        const hostname = extractHostname(page.url || page.finalUrl);
        const internalTargets = extractInternalLinkTargets(page, hostname);

        for (const targetPath of internalTargets) {
            if (targetPath === sourcePath) { continue; } // skip self-links

            // Ensure target exists in adjacency (even if not in audit)
            if (!adjacency[targetPath]) {
                adjacency[targetPath] = { outlinks: new Set(), inlinks: new Set() };
            }

            adjacency[sourcePath].outlinks.add(targetPath);
            adjacency[targetPath].inlinks.add(sourcePath);
        }
    }

    return { adjacency, pageSet };
}

/**
 * Extract internal link targets from a page's content audit data.
 * Uses the raw link data if available, or falls back to href pattern.
 */
function extractInternalLinkTargets(page, _hostname) {
    const targets = new Set();
    const links = page.internalLinkUrls || page.elements?.internalLinkUrls || [];

    if (links.length > 0) {
        // Structured link data available
        for (const href of links) {
            const path = normalisePath(href);
            if (path) { targets.add(path); }
        }
    }
    // If no structured data, use the count as an indicator but we can't build graph
    // This means the caller should ensure content-analyzer provides link URLs

    return targets;
}

// ─── Step 2: Structural Role Detection ──────────────────────────────────────

/**
 * Find orphan pages: pages with very few (or zero) internal links pointing to them.
 * These pages are poorly connected in the site architecture.
 */
function findOrphans(adjacency, pageSet) {
    const orphans = [];

    for (const path of pageSet) {
        const node = adjacency[path];
        if (!node) { continue; }

        const inlinkCount = node.inlinks.size;
        if (inlinkCount <= LINK_GRAPH_THRESHOLDS.ORPHAN_MAX_INLINKS) {
            orphans.push({
                path,
                inlinks: inlinkCount,
                outlinks: node.outlinks.size,
            });
        }
    }

    return orphans
        .sort((a, b) => a.inlinks - b.inlinks)
        .slice(0, LINK_GRAPH_LIMITS.MAX_ORPHANS_REPORTED);
}

/**
 * Find hub pages: pages with many outbound internal links.
 * These are typically navigation pages, indexes, or pillar content.
 */
function findHubs(adjacency) {
    const hubs = [];

    for (const [path, node] of Object.entries(adjacency)) {
        const outlinkCount = node.outlinks.size;
        if (outlinkCount >= LINK_GRAPH_THRESHOLDS.HUB_MIN_OUTLINKS) {
            hubs.push({
                path,
                outlinks: outlinkCount,
                inlinks: node.inlinks.size,
            });
        }
    }

    return hubs
        .sort((a, b) => b.outlinks - a.outlinks)
        .slice(0, LINK_GRAPH_LIMITS.MAX_HUBS_REPORTED);
}

/**
 * Find authority pages: pages with many inbound internal links.
 * These concentrate link equity and are likely the site's most important pages.
 */
function findAuthorities(adjacency) {
    const authorities = [];

    for (const [path, node] of Object.entries(adjacency)) {
        const inlinkCount = node.inlinks.size;
        if (inlinkCount >= LINK_GRAPH_THRESHOLDS.AUTHORITY_MIN_INLINKS) {
            authorities.push({
                path,
                inlinks: inlinkCount,
                outlinks: node.outlinks.size,
            });
        }
    }

    return authorities
        .sort((a, b) => b.inlinks - a.inlinks)
        .slice(0, LINK_GRAPH_LIMITS.MAX_HUBS_REPORTED);
}

// ─── Step 3: Concentration Analysis ─────────────────────────────────────────

/**
 * Compute link equity concentration: how evenly distributed are internal links?
 * High concentration = fragile architecture (one page hogs all link equity).
 */
function computeConcentration(adjacency, pageSet) {
    const totalInternalLinks = Object.values(adjacency)
        .reduce((sum, node) => sum + node.outlinks.size, 0);

    if (totalInternalLinks === 0 || pageSet.size === 0) {
        return { topPageShare: 0, gini: 0, isConcentrated: false };
    }

    // Find the page with most inlinks
    let maxInlinks = 0;
    let maxInlinkPath = '';
    for (const [path, node] of Object.entries(adjacency)) {
        if (node.inlinks.size > maxInlinks) {
            maxInlinks = node.inlinks.size;
            maxInlinkPath = path;
        }
    }

    const topPageShare = maxInlinks / totalInternalLinks;
    const isConcentrated = topPageShare >= LINK_GRAPH_THRESHOLDS.CONCENTRATION_WARN;

    return {
        topPageShare: parseFloat(topPageShare.toFixed(3)),
        topPage: maxInlinkPath,
        totalInternalLinks,
        isConcentrated,
    };
}

// ─── Step 4: GSC Enrichment + Suggestions ───────────────────────────────────

function buildGscPageLookup(consolidatedData) {
    const lookup = {};
    const gsc = consolidatedData?.gsc;
    if (!gsc) { return lookup; }

    for (const row of (gsc.queryPageMap || [])) {
        const path = normalisePath(row.page);
        if (!path) { continue; }

        if (!lookup[path]) {
            lookup[path] = { clicks: 0, impressions: 0, queries: [] };
        }
        lookup[path].clicks += row.clicks || 0;
        lookup[path].impressions += row.impressions || 0;
        if (row.query) { lookup[path].queries.push(row.query); }
    }

    return lookup;
}

/**
 * Enrich orphan pages with GSC metrics and assign severity.
 */
function enrichOrphansWithGsc(orphans, gscPageMetrics) {
    return orphans.map(orphan => {
        const gsc = gscPageMetrics[orphan.path] || { clicks: 0, impressions: 0, queries: [] };
        const hasTraffic = gsc.impressions > 50 || gsc.clicks > 5;
        const severity = hasTraffic
            ? LINK_GRAPH_SEVERITY.ORPHAN_WITH_TRAFFIC
            : LINK_GRAPH_SEVERITY.ORPHAN_NO_TRAFFIC;

        return {
            ...orphan,
            severity,
            clicks: gsc.clicks,
            impressions: gsc.impressions,
            topQueries: gsc.queries.slice(0, 3),
        };
    });
}

/**
 * Generate link suggestions to connect orphan pages to relevant hub pages.
 * Matches orphan topics (from their GSC queries) to hub page paths.
 */
function generateLinkSuggestions(orphans, hubs, adjacency, gscPageMetrics) {
    const suggestions = [];
    if (hubs.length === 0) { return suggestions; }

    // Build hub query map for topical matching
    const hubQueryMap = {};
    for (const hub of hubs) {
        const gsc = gscPageMetrics[hub.path];
        hubQueryMap[hub.path] = gsc?.queries || [];
    }

    for (const orphan of orphans) {
        if (orphan.topQueries.length === 0) { continue; }

        // Find hubs that share query terms with this orphan
        let bestHub = null;
        let bestOverlap = 0;

        for (const hub of hubs) {
            // Don't suggest if already linked
            if (adjacency[hub.path]?.outlinks.has(orphan.path)) { continue; }

            const hubQueries = hubQueryMap[hub.path];
            const overlap = countQueryOverlap(orphan.topQueries, hubQueries);
            if (overlap > bestOverlap) {
                bestOverlap = overlap;
                bestHub = hub;
            }
        }

        // Fallback: suggest the hub with most outlinks (highest connectivity)
        if (!bestHub && hubs.length > 0) {
            bestHub = hubs.find(h => !adjacency[h.path]?.outlinks.has(orphan.path)) || null;
        }

        if (bestHub) {
            suggestions.push({
                from: bestHub.path,
                to: orphan.path,
                reason: bestOverlap > 0
                    ? `Shared topic: "${orphan.topQueries[0]}" — add contextual link`
                    : `Orphan page with ${orphan.impressions} impressions — add site navigation link`,
                orphanSeverity: orphan.severity,
                orphanImpressions: orphan.impressions,
            });
        }
    }

    return suggestions
        .sort((a, b) => b.orphanImpressions - a.orphanImpressions)
        .slice(0, LINK_GRAPH_LIMITS.MAX_SUGGESTIONS);
}

/**
 * Count shared query terms between two query lists (token-level overlap).
 */
function countQueryOverlap(queriesA, queriesB) {
    if (!queriesA?.length || !queriesB?.length) { return 0; }

    const tokensA = new Set(queriesA.flatMap(q => q.toLowerCase().split(/\s+/)));
    const tokensB = new Set(queriesB.flatMap(q => q.toLowerCase().split(/\s+/)));

    let overlap = 0;
    for (const token of tokensA) {
        if (token.length > 2 && tokensB.has(token)) { overlap++; }
    }
    return overlap;
}

// ─── Step 5: Metrics ────────────────────────────────────────────────────────

function buildMetrics(adjacency, pageSet, orphans, hubs, authorities, concentration) {
    const totalPages = pageSet.size;
    const totalLinks = Object.values(adjacency)
        .reduce((sum, node) => sum + node.outlinks.size, 0);

    const avgLinksPerPage = totalPages > 0
        ? parseFloat((totalLinks / totalPages).toFixed(1))
        : 0;

    return {
        totalPages,
        totalInternalLinks: totalLinks,
        avgLinksPerPage,
        orphanCount: orphans.length,
        hubCount: hubs.length,
        authorityCount: authorities.length,
        concentration,
        healthScore: computeHealthScore(totalPages, orphans.length, avgLinksPerPage, concentration),
    };
}

/**
 * Compute a 0-100 link architecture health score.
 * Penalises orphan ratio, low average links, and excessive concentration.
 */
function computeHealthScore(totalPages, orphanCount, avgLinksPerPage, concentration) {
    if (totalPages === 0) { return 0; }

    let score = 100;

    // Orphan penalty: -2 per orphan page (max -40)
    const orphanPenalty = Math.min(40, orphanCount * 2);
    score -= orphanPenalty;

    // Low link density penalty: ideal is ≥5 links per page
    if (avgLinksPerPage < 2) { score -= 20; }
    else if (avgLinksPerPage < 5) { score -= 10; }

    // Concentration penalty
    if (concentration.isConcentrated) { score -= 15; }

    return Math.max(0, Math.min(100, Math.round(score)));
}

// ─── Utilities ──────────────────────────────────────────────────────────────

function normalisePath(url) {
    if (!url) { return null; }
    try {
        const parsed = new URL(url, 'https://placeholder.local');
        // Strip query, hash, trailing slash for normalisation
        return parsed.pathname.replace(/\/+$/, '') || '/';
    } catch {
        // Relative URL — treat as path
        return url.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
    }
}

function extractHostname(url) {
    try { return new URL(url).hostname; }
    catch { return ''; }
}

/**
 * Serialise adjacency map for JSON output (Sets → Arrays).
 */
function serializeAdjacency(adjacency) {
    const result = {};
    for (const [path, node] of Object.entries(adjacency)) {
        result[path] = {
            outlinks: [...node.outlinks],
            inlinks: [...node.inlinks],
        };
    }
    return result;
}

function _emptyResult() {
    return {
        adjacency: {},
        orphans: [],
        hubs: [],
        authorities: [],
        suggestions: [],
        metrics: {
            totalPages: 0,
            totalInternalLinks: 0,
            avgLinksPerPage: 0,
            orphanCount: 0,
            hubCount: 0,
            authorityCount: 0,
            concentration: { topPageShare: 0, isConcentrated: false },
            healthScore: 0,
        },
    };
}
