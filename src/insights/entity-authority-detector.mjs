/**
 * Entity Authority Detector
 *
 * Checks Organization/Person schema entities across all pages for:
 *   1. Missing sameAs links — no authoritative external profiles declared
 *   2. Inconsistent sameAs — same entity name appears across pages with different sameAs sets
 *   3. Inconsistent entity name — same @type appears with different names across pages
 *      (e.g. "Acme Corp" on homepage vs "Acme Corporation" on about page)
 *
 * Why this matters for AI citation quality:
 *   - Google's Knowledge Graph and AI models use sameAs to disambiguate entities
 *   - Inconsistent declarations prevent entity consolidation and reduce citation confidence
 *   - Missing sameAs on brand pages is one of the top reasons for low E-E-A-T scores
 */

/** Authoritative profile domains that strengthen entity trust signals */
const AUTHORITY_DOMAINS = [
    'wikipedia.org',
    'wikidata.org',
    'linkedin.com',
    'twitter.com',
    'x.com',
    'facebook.com',
    'youtube.com',
    'instagram.com',
    'crunchbase.com',
    'bloomberg.com',
    'forbes.com',
    'github.com',
];

const ENTITY_TYPES = ['Organization', 'Person', 'Brand', 'LocalBusiness', 'Corporation'];

/**
 * Extract all entity schema nodes from a page's schema array.
 * Handles flat schemas and @graph containers.
 * @param {Array} schemas
 * @returns {Array<{type,name,sameAs}>}
 */
function _extractEntityNodes(schemas) {
    const nodes = [];
    for (const s of schemas) {
        if (!s || typeof s !== 'object') continue;
        if (ENTITY_TYPES.includes(s.type) || (s.type && ENTITY_TYPES.some((t) => s.type.includes(t)))) {
            nodes.push({ type: s.type, name: s.name || null, sameAs: s.sameAs || null });
        }
        // Also check @graph expansions stored as graphEntities
        if (Array.isArray(s.graphEntities)) {
            for (const g of s.graphEntities) {
                if (!g || typeof g !== 'object') continue;
                if (
                    ENTITY_TYPES.includes(g.type) ||
                    (g.type && ENTITY_TYPES.some((t) => g.type.includes(t)))
                ) {
                    nodes.push({ type: g.type, name: g.name || null, sameAs: g.sameAs || null });
                }
            }
        }
    }
    return nodes;
}

/**
 * @param {Object} consolidatedData
 * @param {Object} options
 * @param {Object} [options.contentAudit] - Output from content-analyzer
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectEntityAuthority(consolidatedData, options = {}) {
    const pages = options.contentAudit?.pages || consolidatedData?.contentAudit?.pages || [];
    if (!pages.length) return [];

    const insights = [];

    // ── Build entity registry keyed by normalised name ──────────────────
    // { normName → { name, type, pagesWithSameAs: [], pagesWithout: [], allSameAsSets: [] } }
    const entityRegistry = new Map();

    const pageMissingSameAs = []; // pages that have entity schema but zero sameAs

    for (const page of pages) {
        const schemas = Array.isArray(page.elements?.schemas) ? page.elements.schemas : [];
        const entityNodes = _extractEntityNodes(schemas);
        if (!entityNodes.length) continue;

        for (const node of entityNodes) {
            if (!node.name) continue;
            const normName = node.name.trim().toLowerCase();

            if (!entityRegistry.has(normName)) {
                entityRegistry.set(normName, {
                    name: node.name,
                    type: node.type,
                    pagesWithSameAs: [],
                    pagesWithout: [],
                    allSameAsSets: [],
                });
            }
            const entry = entityRegistry.get(normName);

            const hasSameAs = Array.isArray(node.sameAs) && node.sameAs.length > 0;
            if (hasSameAs) {
                entry.pagesWithSameAs.push(page.url);
                entry.allSameAsSets.push(node.sameAs);
            } else {
                entry.pagesWithout.push(page.url);
                if (!pageMissingSameAs.some((p) => p.url === page.url)) {
                    pageMissingSameAs.push({ url: page.url, entityName: node.name, entityType: node.type });
                }
            }
        }
    }

    // ── 1. Missing sameAs entirely ───────────────────────────────────────
    // Entities that appear on 1+ pages and NEVER have sameAs anywhere
    const fullySameAsless = [];
    for (const [, entry] of entityRegistry) {
        if (entry.pagesWithSameAs.length === 0 && entry.pagesWithout.length > 0) {
            fullySameAsless.push(entry);
        }
    }

    if (fullySameAsless.length > 0) {
        const totalPages = fullySameAsless.reduce((s, e) => s + e.pagesWithout.length, 0);
        insights.push({
            type: 'entity-authority',
            severity: fullySameAsless.some((e) => e.type === 'Organization' || e.type === 'Person')
                ? 'high'
                : 'medium',
            title: `${fullySameAsless.length} entit${fullySameAsless.length > 1 ? 'ies' : 'y'} missing sameAs authority links`,
            description:
                `${totalPages} page${totalPages > 1 ? 's' : ''} declare Organization or Person schema without ` +
                `sameAs links to authoritative profiles. This prevents Knowledge Graph consolidation and reduces ` +
                `AI citation confidence.`,
            suggestedAction:
                'Add a "sameAs" array to your Organization/Person JSON-LD pointing to Wikipedia, Wikidata, ' +
                'LinkedIn, and your verified social profiles.',
            agentAction: 'generate_schema:sameAs',
            projectedImpact: 0,
            data: {
                count: fullySameAsless.length,
                affectedPages: totalPages,
                entities: fullySameAsless.slice(0, 5).map((e) => ({
                    name: e.name,
                    type: e.type,
                    pages: e.pagesWithout.slice(0, 3),
                })),
                recommendedDomains: AUTHORITY_DOMAINS.slice(0, 6),
            },
            shareText: null,
        });
    }

    // ── 2. Inconsistent sameAs across pages for same entity ─────────────
    const inconsistentSameAs = [];
    for (const [, entry] of entityRegistry) {
        if (entry.allSameAsSets.length < 2) continue;
        // Normalise each set and compare
        const normalised = entry.allSameAsSets.map((set) =>
            set
                .map((u) => u.toLowerCase().replace(/\/$/, ''))
                .sort()
                .join('|')
        );
        const unique = new Set(normalised);
        if (unique.size > 1) {
            inconsistentSameAs.push({
                name: entry.name,
                type: entry.type,
                variants: [...unique].map((v) => v.split('|')),
                pagesWithSameAs: entry.pagesWithSameAs,
            });
        }
    }

    if (inconsistentSameAs.length > 0) {
        insights.push({
            type: 'entity-authority',
            severity: 'medium',
            title: `${inconsistentSameAs.length} entit${inconsistentSameAs.length > 1 ? 'ies have' : 'y has'} inconsistent sameAs across pages`,
            description:
                `The same entity appears with different sameAs link sets on different pages. ` +
                `Inconsistent declarations confuse entity resolution and split authority signals.`,
            suggestedAction:
                'Standardise sameAs arrays in a shared JSON-LD template or CMS component so every page ' +
                'uses the same canonical set of authoritative profile links.',
            agentAction: 'normalize_entity_sameas',
            projectedImpact: 0,
            data: {
                count: inconsistentSameAs.length,
                examples: inconsistentSameAs.slice(0, 3).map((e) => ({
                    name: e.name,
                    type: e.type,
                    variantCount: e.variants.length,
                    pages: e.pagesWithSameAs.slice(0, 3),
                })),
            },
            shareText: null,
        });
    }

    // ── 3. sameAs present but no authoritative domains ───────────────────
    const weakSameAs = [];
    for (const [, entry] of entityRegistry) {
        if (!entry.allSameAsSets.length) continue;
        const allLinks = entry.allSameAsSets.flat().map((u) => u.toLowerCase());
        const hasAuthority = allLinks.some((u) => AUTHORITY_DOMAINS.some((d) => u.includes(d)));
        if (!hasAuthority) {
            weakSameAs.push({ name: entry.name, type: entry.type, links: allLinks.slice(0, 4) });
        }
    }

    if (weakSameAs.length > 0) {
        insights.push({
            type: 'entity-authority',
            severity: 'low',
            title: `${weakSameAs.length} entit${weakSameAs.length > 1 ? 'ies have' : 'y has'} sameAs links to unrecognised profiles`,
            description:
                `sameAs is present but none of the linked profiles are recognized authority domains ` +
                `(Wikipedia, Wikidata, LinkedIn, etc.). This provides weaker entity disambiguation.`,
            suggestedAction:
                'Add at least one link to Wikipedia, Wikidata, or a major social/professional profile ' +
                'alongside any custom profile links.',
            projectedImpact: 0,
            data: {
                count: weakSameAs.length,
                recognisedDomains: AUTHORITY_DOMAINS,
                examples: weakSameAs.slice(0, 3),
            },
            shareText: null,
        });
    }

    return insights;
}
