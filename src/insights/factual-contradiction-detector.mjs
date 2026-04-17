/**
 * Factual Contradiction Detector
 *
 * Scans pages for structured data values that should be consistent site-wide
 * but appear with conflicting values across pages:
 *
 *   - foundingYear / foundedDate — same Organization with different years
 *   - employeeCount / numberOfEmployees — inconsistent headcount claims
 *   - priceRange — same product/service class with divergent price signals
 *   - streetAddress / addressLocality — same Organization at different addresses
 *   - softwareVersion — same product schema with different version values
 *   - legalName — same Organization entity with different legal names
 *
 * Why this matters:
 *   AI models and Knowledge Graph crawlers use structured data as ground truth.
 *   Contradictions reduce confidence in any single value and can suppress entity
 *   cards and citation panels.
 */

/**
 * Fields to compare for contradiction, keyed by schema type.
 * Each entry: { field: string, normalize: (v) => string }
 */
const CONTRADICTION_FIELDS = {
    Organization: [
        { field: 'foundingDate', normalize: (v) => String(v).slice(0, 4) }, // year only
        { field: 'legalName', normalize: (v) => v.trim().toLowerCase() },
        { field: 'numberOfEmployees', normalize: (v) => String(v) },
        { field: 'streetAddress', normalize: (v) => v.trim().toLowerCase().replace(/\s+/g, ' ') },
    ],
    LocalBusiness: [
        { field: 'priceRange', normalize: (v) => v.trim() },
        { field: 'streetAddress', normalize: (v) => v.trim().toLowerCase().replace(/\s+/g, ' ') },
        { field: 'telephone', normalize: (v) => v.replace(/\D/g, '') },
    ],
    SoftwareApplication: [
        { field: 'softwareVersion', normalize: (v) => v.trim() },
        { field: 'applicationCategory', normalize: (v) => v.trim().toLowerCase() },
    ],
    Product: [
        { field: 'sku', normalize: (v) => v.trim().toUpperCase() },
    ],
    Person: [
        { field: 'jobTitle', normalize: (v) => v.trim().toLowerCase() },
    ],
};

/**
 * Extract structured data fields from raw schema objects.
 * Operates on schemas stored by content-analyzer (which keeps full parsed object
 * in `rawParsed` if available, or falls back to extracting from `summary` string).
 * Also handles the `graphEntities` expansion from entity-authority work.
 */
function _extractSchemaFields(schemas) {
    const nodes = [];
    for (const s of schemas) {
        if (!s || typeof s !== 'object') continue;
        // Collect top-level fields that might carry contradiction-checkable values
        // We use the presence of known fields on the schema entry itself
        const node = { type: s.type, fields: {} };
        for (const typeDef of Object.values(CONTRADICTION_FIELDS).flat()) {
            if (s[typeDef.field] !== undefined) node.fields[typeDef.field] = s[typeDef.field];
        }
        if (Object.keys(node.fields).length) nodes.push(node);

        // Also check graphEntities
        if (Array.isArray(s.graphEntities)) {
            for (const g of s.graphEntities) {
                if (!g || typeof g !== 'object') continue;
                const gNode = { type: g.type, fields: {} };
                for (const typeDef of Object.values(CONTRADICTION_FIELDS).flat()) {
                    if (g[typeDef.field] !== undefined) gNode.fields[typeDef.field] = g[typeDef.field];
                }
                if (Object.keys(gNode.fields).length) nodes.push(gNode);
            }
        }
    }
    return nodes;
}

/**
 * @param {Object} consolidatedData
 * @param {Object} options
 * @param {Object} [options.contentAudit]
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectFactualContradictions(consolidatedData, options = {}) {
    const pages = options.contentAudit?.pages || consolidatedData?.contentAudit?.pages || [];
    if (!pages.length) return [];

    // Registry: { normType → { field → { normValue → [pageUrl, ...] } } }
    const registry = new Map();

    for (const page of pages) {
        const schemas = Array.isArray(page.elements?.schemas) ? page.elements.schemas : [];
        const nodes = _extractSchemaFields(schemas);

        for (const node of nodes) {
            const schemaType = node.type;
            const defs = CONTRADICTION_FIELDS[schemaType];
            if (!defs) continue;

            if (!registry.has(schemaType)) registry.set(schemaType, {});
            const typeMap = registry.get(schemaType);

            for (const { field, normalize } of defs) {
                const raw = node.fields[field];
                if (raw === undefined || raw === null || raw === '') continue;
                const normVal = normalize(String(raw));
                if (!typeMap[field]) typeMap[field] = {};
                if (!typeMap[field][normVal]) typeMap[field][normVal] = [];
                typeMap[field][normVal].push(page.url);
            }
        }
    }

    // Find contradictions: fields with 2+ distinct normalised values
    const contradictions = [];
    for (const [schemaType, fieldMap] of registry) {
        for (const [field, valueMap] of Object.entries(fieldMap)) {
            const entries = Object.entries(valueMap); // [[normVal, [urls]], ...]
            if (entries.length < 2) continue;
            contradictions.push({
                schemaType,
                field,
                variants: entries.map(([val, urls]) => ({ val, urls })),
                totalPages: entries.reduce((s, [, u]) => s + u.length, 0),
            });
        }
    }

    if (!contradictions.length) return [];

    // Group into one insight — list the most severe first (most variants)
    contradictions.sort((a, b) => b.variants.length - a.variants.length);
    const high = contradictions.filter((c) => c.variants.length >= 3).length;
    const severity = high > 0 ? 'high' : 'medium';

    return [
        {
            type: 'factual-contradiction',
            severity,
            title: `${contradictions.length} factual contradiction${contradictions.length > 1 ? 's' : ''} found in structured data`,
            description:
                `Conflicting values for ${contradictions.map((c) => `${c.schemaType}.${c.field}`).slice(0, 3).join(', ')} ` +
                `were found across pages. These contradictions reduce Knowledge Graph confidence and can suppress entity panels.`,
            suggestedAction:
                'Audit and standardise the listed structured data fields across all pages. ' +
                'Use a shared data source or CMS template so values stay consistent.',
            agentAction: 'audit_structured_data_consistency',
            projectedImpact: 0,
            data: {
                count: contradictions.length,
                examples: contradictions.slice(0, 5).map((c) => ({
                    schemaType: c.schemaType,
                    field: c.field,
                    variantCount: c.variants.length,
                    totalPages: c.totalPages,
                    variants: c.variants.map((v) => ({ value: v.val, pages: v.urls.slice(0, 2) })),
                })),
            },
            shareText: null,
        },
    ];
}
