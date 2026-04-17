/**
 * Auto-Fix Generator
 *
 * Produces ready-to-use JSON-LD patches and content briefs for insights
 * that carry a `agentAction` field. The generator operates purely on the
 * insight payload — no external I/O.
 *
 * Supported agentAction values:
 *   generate_schema:Organization   — full Organization JSON-LD template
 *   generate_schema:sameAs         — sameAs patch for existing Organization/Person
 *   generate_schema:FAQPage        — FAQPage JSON-LD from questions list
 *   normalize_entity_sameas        — canonical sameAs merged from all page variants
 *   audit_structured_data_consistency — per-field contradiction report
 *   run_pagespeed_fix_sprint       — prioritised fix checklist from CWV data
 *   generate_vernacular_content_brief — content brief outline for vernacular gap
 *
 * Output shape:
 *   { action, schemaType?, jsonLd?, checklist?, brief?, warning? }
 */

/** Well-known authority profile URL templates */
const AUTHORITY_TEMPLATES = {
    wikipedia: 'https://en.wikipedia.org/wiki/{slug}',
    wikidata: 'https://www.wikidata.org/wiki/{qid}',
    linkedin: 'https://www.linkedin.com/company/{slug}',
    twitter: 'https://twitter.com/{handle}',
    github: 'https://github.com/{slug}',
};

/**
 * Generate an Organization JSON-LD template seeded with available data.
 * @param {Object} params
 * @param {string} params.name
 * @param {string} [params.url]
 * @param {string[]} [params.sameAs]
 * @param {string} [params.description]
 * @param {string} [params.logoUrl]
 * @returns {Object} JSON-LD object (not stringified)
 */
function _buildOrganizationSchema({ name, url, sameAs = [], description, logoUrl }) {
    const schema = {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: name || '<!-- INSERT ORGANISATION NAME -->',
        url: url || '<!-- INSERT SITE URL -->',
    };
    if (description) schema.description = description;
    if (logoUrl) {
        schema.logo = { '@type': 'ImageObject', url: logoUrl };
    }
    schema.sameAs =
        sameAs.length > 0
            ? sameAs
            : [
                '<!-- https://en.wikipedia.org/wiki/YOUR_ORG -->',
                '<!-- https://www.wikidata.org/wiki/QXXXXXXX -->',
                '<!-- https://www.linkedin.com/company/YOUR_ORG -->',
            ];
    return schema;
}

/**
 * Merge sameAs arrays from multiple page variants into a single canonical set.
 * Deduplicates by normalised URL (case-insensitive, trailing slash stripped).
 * @param {string[][]} sameAsSets
 * @returns {string[]}
 */
function _mergeSameAs(sameAsSets) {
    const seen = new Map();
    for (const set of sameAsSets) {
        for (const url of set) {
            const norm = url.toLowerCase().replace(/\/$/, '');
            if (!seen.has(norm)) seen.set(norm, url);
        }
    }
    return [...seen.values()];
}

/**
 * Generate a FAQPage JSON-LD block from a list of Q&A pairs.
 * @param {Array<{question:string, answer:string}>} faqs
 * @returns {Object}
 */
function _buildFAQSchema(faqs) {
    return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({
            '@type': 'Question',
            name: f.question,
            acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
    };
}

/**
 * Generate a pagespeed fix sprint checklist from CWV root-cause insight data.
 * @param {Object} insightData - insight.data from cwv-root-cause insight
 * @returns {Array<{priority, task, estimatedSavingsMs, fix}>}
 */
function _buildPagespeedChecklist(insightData) {
    const causes = insightData?.topCauses || [];
    return causes.map((c, i) => ({
        priority: i + 1,
        rootCause: c.rootCause,
        fix: c.fix,
        estimatedSavingsMs: c.estimatedSavingsMs || 0,
        affectedPages: (c.pages || []).slice(0, 3),
    }));
}

/**
 * Generate a vernacular content brief outline from insight data.
 * @param {Object} insightData - insight.data from vernacular-intent-gap insight
 * @returns {Object}
 */
function _buildVernacularBrief(insightData) {
    const topQueries = [
        ...(insightData?.topVernacular || []),
        ...(insightData?.topTransliterated || []),
    ].slice(0, 10);

    return {
        totalImpressions: insightData?.totalImpressions || 0,
        recommendedPages: topQueries.map((q) => ({
            targetQuery: q.query,
            impressions: q.impressions,
            suggestedSlug: `/${q.query
                .toLowerCase()
                .replace(/[^\w\s-]/g, '')
                .trim()
                .replace(/\s+/g, '-')
                .slice(0, 60)}`,
            sections: ['Introduction', 'Key points', 'FAQ', 'CTA'],
        })),
        hreflangNote:
            'If serving distinct language variants, add <link rel="alternate" hreflang="LANG" href="URL"> ' +
            'in <head> and ensure XML sitemap includes all language variants.',
    };
}

/**
 * Generate fix output for a single actionable insight.
 *
 * @param {import('../insights/insights-engine.mjs').InsightResult} insight
 * @param {Object} [context] - Optional context: { siteUrl, orgName, logoUrl }
 * @returns {{ action: string, jsonLd?: Object, checklist?: Array, brief?: Object, warning?: string } | null}
 */
export function generateAutoFix(insight, context = {}) {
    const { agentAction, data } = insight;
    if (!agentAction) return null;

    const orgName = context.orgName || data?.entities?.[0]?.name || null;
    const siteUrl = context.siteUrl || null;

    // ── generate_schema:Organization ──────────────────────────────────
    if (agentAction === 'generate_schema:Organization') {
        return {
            action: agentAction,
            schemaType: 'Organization',
            jsonLd: _buildOrganizationSchema({
                name: orgName,
                url: siteUrl,
                logoUrl: context.logoUrl || null,
            }),
        };
    }

    // ── generate_schema:sameAs ─────────────────────────────────────────
    if (agentAction === 'generate_schema:sameAs') {
        return {
            action: agentAction,
            schemaType: 'Organization',
            patch: {
                field: 'sameAs',
                value: [
                    '<!-- https://en.wikipedia.org/wiki/YOUR_ORG -->',
                    '<!-- https://www.wikidata.org/wiki/QXXXXXXX -->',
                    '<!-- https://www.linkedin.com/company/YOUR_ORG -->',
                    '<!-- https://twitter.com/YOUR_HANDLE -->',
                ],
                instruction:
                    'Add this sameAs array to every Organization/Person schema block on your site. ' +
                    'Replace placeholder URLs with your actual verified profile URLs.',
            },
            authorityTemplates: AUTHORITY_TEMPLATES,
        };
    }

    // ── normalize_entity_sameas ────────────────────────────────────────
    if (agentAction === 'normalize_entity_sameas') {
        const examples = data?.examples || [];
        const mergedVariants = [];
        for (const ex of examples) {
            // We don't have the raw sameAs sets here, but we can signal the merge action
            mergedVariants.push({
                entityName: ex.name,
                entityType: ex.type,
                note: `Found ${ex.variantCount} different sameAs variants across ${ex.pages?.length || '?'} pages — standardise to one canonical set.`,
            });
        }
        return {
            action: agentAction,
            instruction:
                'Ensure every page that declares this entity uses the same sameAs array. ' +
                'Define a single canonical list in your CMS or a shared JSON-LD include file.',
            entities: mergedVariants,
        };
    }

    // ── generate_schema:FAQPage ────────────────────────────────────────
    if (agentAction === 'generate_schema:FAQPage') {
        const faqs = data?.questions || [
            { question: '<!-- INSERT QUESTION 1 -->', answer: '<!-- INSERT ANSWER 1 -->' },
            { question: '<!-- INSERT QUESTION 2 -->', answer: '<!-- INSERT ANSWER 2 -->' },
        ];
        return {
            action: agentAction,
            schemaType: 'FAQPage',
            jsonLd: _buildFAQSchema(faqs),
        };
    }

    // ── audit_structured_data_consistency ────────────────────────────
    if (agentAction === 'audit_structured_data_consistency') {
        return {
            action: agentAction,
            contradictions: (data?.examples || []).map((ex) => ({
                schemaType: ex.schemaType,
                field: ex.field,
                variants: ex.variants,
                recommendation: `Standardise "${ex.field}" to a single value across all ${ex.schemaType} schema blocks.`,
            })),
        };
    }

    // ── run_pagespeed_fix_sprint ───────────────────────────────────────
    if (agentAction === 'run_pagespeed_fix_sprint') {
        return {
            action: agentAction,
            checklist: _buildPagespeedChecklist(data),
        };
    }

    // ── generate_vernacular_content_brief ─────────────────────────────
    if (agentAction === 'generate_vernacular_content_brief') {
        return {
            action: agentAction,
            brief: _buildVernacularBrief(data),
        };
    }

    // Unknown agentAction — pass through for future handlers
    return { action: agentAction, warning: 'No auto-fix generator registered for this action.' };
}

/**
 * Generate fixes for all actionable insights in an engine output.
 * @param {import('../insights/insights-engine.mjs').InsightResult[]} agentActionable
 * @param {Object} [context]
 * @returns {Array<{ insight: InsightResult, fix: Object }>}
 */
export function generateAllAutoFixes(agentActionable, context = {}) {
    const results = [];
    for (const insight of agentActionable) {
        const fix = generateAutoFix(insight, context);
        if (fix) results.push({ insightType: insight.type, agentAction: insight.agentAction, fix });
    }
    return results;
}
