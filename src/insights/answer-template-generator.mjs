/**
 * Answer Template Generator — Produces structured answer templates
 * for pages targeting question queries and featured snippets.
 *
 * Generates templates of the form:
 *   - Definition answer: "[X] is [concise definition]."
 *   - How-to answer: "To [do X], follow these steps: 1. ... 2. ... 3. ..."
 *   - List answer: "The [top N] [things] are: ..."
 *   - Comparison answer: "[X] vs [Y]: [key difference]."
 *
 * @module insights/answer-template-generator
 */

const QUESTION_PATTERNS = [
    { type: 'definition', re: /^what (?:is|are) /i, template: 'definition' },
    { type: 'how-to', re: /^how (?:to|do|can|does)/i, template: 'how-to' },
    { type: 'reason', re: /^why /i, template: 'reason' },
    { type: 'time', re: /^when /i, template: 'time' },
    { type: 'location', re: /^where /i, template: 'location' },
    { type: 'person', re: /^who /i, template: 'person' },
    { type: 'comparison', re: /\bvs\.?\b|\bversus\b|\bcompare/i, template: 'comparison' },
    { type: 'list', re: /\b(best|top|list of|types of)\b/i, template: 'list' },
    {
        type: 'boolean',
        re: /^(can|does|do|is|are|was|were|will|should|could|would) /i,
        template: 'boolean',
    },
];

/**
 * Generate answer templates for question queries.
 *
 * @param {object} consolidatedData - Consolidated analytics data with GSC queries.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects with template recommendations.
 */
export function generateAnswerTemplates(consolidatedData, _options = {}) {
    const insights = [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!queries.length) {
        return insights;
    }

    const templates = [];
    const typeCounts = {};

    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const impressions = q.impressions || 0;
        const position = q.position || 100;

        if (impressions < 30 || position > 20) {
            continue;
        }

        // Classify query type
        const classification = classifyQuery(query);
        if (!classification) {
            continue;
        }

        typeCounts[classification.type] = (typeCounts[classification.type] || 0) + 1;

        templates.push({
            query,
            impressions,
            position: Math.round(position * 10) / 10,
            type: classification.type,
            templateFormat: classification.template,
            suggestedStructure: generateTemplateStructure(classification.type, query),
        });
    }

    if (templates.length < 3) {
        return insights;
    }

    // Sort by impressions descending
    templates.sort((a, b) => b.impressions - a.impressions);

    insights.push({
        type: 'answer-template',
        severity: 'medium',
        title: `Answer templates available for ${templates.length} question queries`,
        description:
            `${templates.length} question queries can benefit from structured answer templates. ` +
            `Types: ${Object.entries(typeCounts)
                .map(([k, v]) => `${k} (${v})`)
                .join(', ')}.`,
        data: {
            totalTemplates: templates.length,
            typeCounts,
            templates: templates.slice(0, 15).map((t) => ({
                query: t.query,
                impressions: t.impressions,
                position: t.position,
                type: t.type,
                suggestedStructure: t.suggestedStructure,
            })),
        },
        suggestedAction:
            'Apply the recommended answer structures to target pages. Start with highest-impression question queries.',
        projectedImpact: templates.reduce((s, t) => s + t.impressions, 0),
        agentAction: 'apply_answer_templates',
    });

    return insights;
}

/**
 * Classify a query into a question type.
 * @param {string} query
 * @returns {{ type: string, template: string } | null}
 */
function classifyQuery(query) {
    for (const pattern of QUESTION_PATTERNS) {
        if (pattern.re.test(query)) {
            return { type: pattern.type, template: pattern.template };
        }
    }
    return null;
}

/**
 * Generate a template structure recommendation for a query type.
 * @param {string} type - Question type.
 * @param {string} query - Original query.
 * @returns {string}
 */
function generateTemplateStructure(type, _query) {
    switch (type) {
        case 'definition':
            return `<p>[Subject] is [concise 1-2 sentence definition].</p><p>[Expanded explanation in 2-3 sentences].</p>`;
        case 'how-to':
            return `<p>To [accomplish goal], follow these steps:</p><ol><li>Step 1</li><li>Step 2</li><li>Step 3</li></ol>`;
        case 'reason':
            return `<p>[Subject] [happens/exists] because [primary reason].</p><ul><li>Reason 1</li><li>Reason 2</li><li>Reason 3</li></ul>`;
        case 'time':
            return `<p>[Event/Thing] [occurs/is available] [specific timeframe].</p><p>[Additional context].</p>`;
        case 'location':
            return `<p>[Subject] is located at/in [specific location].</p><p>[Directions or access details].</p>`;
        case 'person':
            return `<p>[Person/Entity] is [brief description]. [Key credential or role].</p>`;
        case 'comparison':
            return `<table><tr><th>Feature</th><th>Option A</th><th>Option B</th></tr><tr><td>Key Difference</td><td>...</td><td>...</td></tr></table>`;
        case 'list':
            return `<p>The top [items] are:</p><ol><li>[Item 1] — [brief description]</li><li>[Item 2] — [brief description]</li></ol>`;
        case 'boolean':
            return `<p>Yes/No, [direct answer]. [1-2 sentence explanation].</p>`;
        default:
            return `<p>[Direct answer in 40-60 words].</p>`;
    }
}
