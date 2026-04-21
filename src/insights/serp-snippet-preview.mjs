/**
 * SERP Snippet Preview Renderer — Generates structured SERP preview data
 * for each analyzed page, enabling client-side visual preview rendering.
 *
 * Produces:
 *   - Title truncation analysis (max ~60 chars)
 *   - Meta description truncation (max ~155 chars)
 *   - Rich snippet eligibility (FAQ, HowTo, Review, etc.)
 *   - Breadcrumb display structure
 *   - Date display eligibility
 *
 * @module insights/serp-snippet-preview
 */

const TITLE_MAX_DISPLAY = 60;
const DESCRIPTION_MAX_DISPLAY = 155;

/**
 * Generate SERP preview data and identify truncation issues.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function generateSERPPreviews(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    const previews = [];
    let truncatedTitles = 0;
    let truncatedDescriptions = 0;
    let missingTitles = 0;
    let missingDescriptions = 0;

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const title = elms.title || '';
        const description = elms.metaDescription || '';
        const schemas = elms.structuredDataTypes || [];

        // Title analysis
        const titleTruncated = title.length > TITLE_MAX_DISPLAY;
        if (!title) {
            missingTitles++;
        } else if (titleTruncated) {
            truncatedTitles++;
        }

        // Description analysis
        const descTruncated = description.length > DESCRIPTION_MAX_DISPLAY;
        if (!description) {
            missingDescriptions++;
        } else if (descTruncated) {
            truncatedDescriptions++;
        }

        // Rich snippet eligibility
        const richSnippets = [];
        if (schemas.includes('FAQPage') || elms.hasFAQSchema) {
            richSnippets.push('FAQ');
        }
        if (schemas.includes('HowTo')) {
            richSnippets.push('HowTo');
        }
        if (schemas.includes('Review') || schemas.includes('AggregateRating')) {
            richSnippets.push('Review');
        }
        if (schemas.includes('Product')) {
            richSnippets.push('Product');
        }
        if (schemas.includes('Recipe')) {
            richSnippets.push('Recipe');
        }
        if (schemas.includes('Event')) {
            richSnippets.push('Event');
        }
        if (schemas.includes('VideoObject')) {
            richSnippets.push('Video');
        }

        // Breadcrumb
        const hasBreadcrumb = schemas.includes('BreadcrumbList') || elms.hasBreadcrumbSchema || false;

        // Date display
        const hasDate = elms.hasDateMarkup || false;

        previews.push({
            url,
            title: {
                text: title,
                length: title.length,
                truncated: titleTruncated,
                displayText: titleTruncated ? title.slice(0, TITLE_MAX_DISPLAY - 3) + '...' : title,
            },
            description: {
                text: description,
                length: description.length,
                truncated: descTruncated,
                displayText: descTruncated
                    ? description.slice(0, DESCRIPTION_MAX_DISPLAY - 3) + '...'
                    : description,
            },
            richSnippets,
            hasBreadcrumb,
            hasDate,
        });
    }

    const totalIssues = truncatedTitles + truncatedDescriptions + missingTitles + missingDescriptions;

    if (totalIssues === 0) {
        return insights;
    }

    const severity =
        missingTitles + missingDescriptions > 0
            ? 'high'
            : totalIssues > pages.length * 0.5
                ? 'medium'
                : 'low';

    const issueDetails = [];
    if (missingTitles > 0) {
        issueDetails.push(`${missingTitles} missing titles`);
    }
    if (missingDescriptions > 0) {
        issueDetails.push(`${missingDescriptions} missing descriptions`);
    }
    if (truncatedTitles > 0) {
        issueDetails.push(`${truncatedTitles} truncated titles`);
    }
    if (truncatedDescriptions > 0) {
        issueDetails.push(`${truncatedDescriptions} truncated descriptions`);
    }

    insights.push({
        type: 'serp-preview',
        severity,
        title: `SERP snippet issues: ${issueDetails.join(', ')}`,
        description:
            `${totalIssues} SERP display issues across ${pages.length} pages. ` +
            `Titles should be ≤${TITLE_MAX_DISPLAY} chars, descriptions ≤${DESCRIPTION_MAX_DISPLAY} chars.`,
        data: {
            totalPages: pages.length,
            missingTitles,
            missingDescriptions,
            truncatedTitles,
            truncatedDescriptions,
            previews: previews
                .filter(
                    (p) =>
                        p.title.truncated || p.description.truncated || !p.title.text || !p.description.text
                )
                .slice(0, 10)
                .map((p) => ({
                    url: p.url,
                    titleLength: p.title.length,
                    descLength: p.description.length,
                    titleTruncated: p.title.truncated,
                    descTruncated: p.description.truncated,
                    richSnippets: p.richSnippets,
                })),
        },
        suggestedAction:
            missingTitles > 0
                ? `Add title tags to ${missingTitles} pages. Keep titles under ${TITLE_MAX_DISPLAY} characters.`
                : truncatedTitles > 0
                    ? `Shorten ${truncatedTitles} page titles to ≤${TITLE_MAX_DISPLAY} characters to prevent SERP truncation.`
                    : `Optimize ${truncatedDescriptions} meta descriptions to ≤${DESCRIPTION_MAX_DISPLAY} characters.`,
        projectedImpact: totalIssues,
        agentAction: 'fix_serp_snippets',
    });

    return insights;
}
