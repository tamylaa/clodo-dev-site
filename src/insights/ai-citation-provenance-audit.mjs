/**
 * AI Citation Provenance Audit — Analyzes structured data and content signals
 * to determine how well content is attributed for AI citation.
 *
 * Evaluates:
 *   - Author attribution (schema.org Person/Organization)
 *   - Canonical URL consistency
 *   - Citation-ready structured data (Article, WebPage, etc.)
 *   - Source attribution signals for AI systems
 *   - dateModified/datePublished for recency signals
 *
 * @module insights/ai-citation-provenance-audit
 */

/**
 * Audit content for AI citation provenance signals.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function auditAICitationProvenance(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    let totalScored = 0;
    const pageScores = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const wordCount = elms.wordCount || 0;

        // Only evaluate substantial content pages
        if (wordCount < 100) {
            continue;
        }
        totalScored++;

        const signals = {
            hasAuthor: Boolean(elms.authorName || elms.hasAuthorMarkup),
            hasDateModified: Boolean(elms.dateModified || elms.lastModifiedBest),
            hasDatePublished: Boolean(elms.datePublished),
            hasCanonical: Boolean(elms.canonicalUrl),
            hasArticleSchema: (elms.structuredDataTypes || []).some(
                (t) => t === 'Article' || t === 'NewsArticle' || t === 'BlogPosting' || t === 'WebPage'
            ),
            hasOrganization: (elms.structuredDataTypes || []).some(
                (t) => t === 'Organization' || t === 'Person'
            ),
            hasSameAs: elms.hasSameAs || false,
        };

        const signalCount = Object.values(signals).filter(Boolean).length;
        const totalSignals = Object.keys(signals).length;
        const provenanceScore = Math.round((signalCount / totalSignals) * 100) / 100;

        pageScores.push({
            url,
            provenanceScore,
            signals,
            signalCount,
            totalSignals,
        });
    }

    if (totalScored === 0) {
        return insights;
    }

    pageScores.sort((a, b) => a.provenanceScore - b.provenanceScore);

    const avgScore = pageScores.reduce((s, p) => s + p.provenanceScore, 0) / pageScores.length;
    const poorPages = pageScores.filter((p) => p.provenanceScore < 0.5);
    const goodPages = pageScores.filter((p) => p.provenanceScore >= 0.75);

    // Identify most common missing signals
    const missingSignalCounts = {};
    for (const p of pageScores) {
        for (const [key, value] of Object.entries(p.signals)) {
            if (!value) {
                missingSignalCounts[key] = (missingSignalCounts[key] || 0) + 1;
            }
        }
    }
    const topMissing = Object.entries(missingSignalCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

    if (poorPages.length === 0 && avgScore >= 0.7) {
        return insights;
    }

    const severity = avgScore < 0.35 ? 'high' : avgScore < 0.55 ? 'medium' : 'low';

    insights.push({
        type: 'ai-citation-provenance',
        severity,
        title: `AI citation readiness: ${Math.round(avgScore * 100)}% average (${poorPages.length} pages need work)`,
        description:
            `${goodPages.length} of ${totalScored} pages have strong AI citation provenance (75%+). ` +
            `${poorPages.length} pages score below 50%. ` +
            `Most common gaps: ${topMissing.map(([k, v]) => `${k} (${v} pages)`).join(', ')}.`,
        data: {
            totalScored,
            avgProvenanceScore: Math.round(avgScore * 100) / 100,
            goodPageCount: goodPages.length,
            poorPageCount: poorPages.length,
            topMissingSignals: topMissing.map(([signal, count]) => ({
                signal,
                missingCount: count,
                pctMissing: Math.round((count / totalScored) * 100),
            })),
            worstPages: poorPages.slice(0, 10).map((p) => ({
                url: p.url,
                score: p.provenanceScore,
                signals: p.signals,
            })),
        },
        suggestedAction:
            topMissing.length > 0
                ? `Address the most common gap: ${topMissing[0][0]} (missing on ${topMissing[0][1]} pages). ` +
                'Add author attribution, Article schema, canonical URLs, and date markup.'
                : 'Add Article/WebPage schema with author, dateModified, and canonical URL to all content pages.',
        projectedImpact: poorPages.length,
        agentAction: 'improve_citation_provenance',
    });

    return insights;
}
