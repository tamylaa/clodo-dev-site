/**
 * AI Overview Citation Extraction — Analyzes content structure for signals
 * that increase likelihood of being cited in AI Overview (SGE) results.
 *
 * Key factors:
 *   - Direct answer formatting (first paragraph answers)
 *   - List/table formatting (easy for AI to extract)
 *   - Definition blocks and structured data
 *   - Content length and depth for citation-worthiness
 *   - FAQ schema and question-answer patterns
 *
 * @module insights/ai-overview-citation
 */

/**
 * Evaluate content for AI Overview citation eligibility.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function evaluateAIOverviewCitation(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!pages.length) {
        return insights;
    }

    const pageScores = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const wordCount = elms.wordCount || 0;

        if (wordCount < 200) {
            continue;
        }

        const bodyText = elms.bodyText || '';
        const schemas = elms.structuredDataTypes || [];

        // Score AI Overview citation signals
        const signals = {
            // Direct answer format (first paragraph < 60 words, concise)
            hasDirectAnswer: checkDirectAnswer(bodyText),

            // Structured lists/tables (easily extractable by AI)
            hasLists: (elms.listCount || 0) >= 1 || /<(ul|ol|table)/i.test(elms.rawHtml || ''),

            // Definition or how-to pattern
            hasDefinition: /\b(is defined as|refers to|is a type of|meaning|definition)\b/i.test(
                bodyText
            ),

            // FAQ schema present
            hasFAQSchema: Boolean(elms.hasFAQSchema),

            // HowTo schema present
            hasHowToSchema: schemas.includes('HowTo'),

            // Article schema with author
            hasArticleSchema: schemas.some((t) =>
                ['Article', 'NewsArticle', 'BlogPosting', 'TechArticle'].includes(t)
            ),

            // Sufficient depth for citation authority
            hasSufficientDepth: wordCount >= 800,

            // Structured headings (H2s as topic sections)
            hasStructuredSections: (elms.h2Tags?.length || 0) >= 3,

            // Date freshness
            hasRecentDate: checkRecentDate(elms),
        };

        const signalCount = Object.values(signals).filter(Boolean).length;
        const totalSignals = Object.keys(signals).length;
        const citationScore = Math.round((signalCount / totalSignals) * 100) / 100;

        pageScores.push({
            url,
            citationScore,
            signals,
            signalCount,
            wordCount,
        });
    }

    if (pageScores.length === 0) {
        return insights;
    }

    pageScores.sort((a, b) => b.citationScore - a.citationScore);

    const avgScore = pageScores.reduce((s, p) => s + p.citationScore, 0) / pageScores.length;
    const readyPages = pageScores.filter((p) => p.citationScore >= 0.6);
    const needsWork = pageScores.filter((p) => p.citationScore < 0.4);

    // Most common missing signals
    const missingCounts = {};
    for (const p of pageScores) {
        for (const [key, val] of Object.entries(p.signals)) {
            if (!val) {
                missingCounts[key] = (missingCounts[key] || 0) + 1;
            }
        }
    }
    const topMissing = Object.entries(missingCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

    // Find high-impression queries that could trigger AI Overviews
    const questionQueries = queries
        .filter((q) => {
            const query = (q.query || q.keys?.[0] || '').toLowerCase();
            return /^(what|how|why|when|where|who|can|does|is)\b/.test(query);
        })
        .slice(0, 10);

    const severity = avgScore < 0.35 ? 'high' : avgScore < 0.55 ? 'medium' : 'low';

    insights.push({
        type: 'ai-overview-citation',
        severity,
        title: `AI Overview readiness: ${readyPages.length} of ${pageScores.length} pages citation-ready`,
        description:
            `Average citation score: ${Math.round(avgScore * 100)}%. ` +
            `${readyPages.length} pages are ready for AI Overview citation, ` +
            `${needsWork.length} need structural improvements. ` +
            `Top gap: ${topMissing[0]?.[0] || 'none'} (${topMissing[0]?.[1] || 0} pages).`,
        data: {
            totalAnalyzed: pageScores.length,
            avgCitationScore: Math.round(avgScore * 100) / 100,
            readyPageCount: readyPages.length,
            needsWorkCount: needsWork.length,
            topMissingSignals: topMissing.map(([signal, count]) => ({
                signal,
                missingCount: count,
                pctMissing: Math.round((count / pageScores.length) * 100),
            })),
            topPages: readyPages.slice(0, 5).map((p) => ({
                url: p.url,
                score: p.citationScore,
                signals: p.signals,
            })),
            worstPages: needsWork.slice(0, 5).map((p) => ({
                url: p.url,
                score: p.citationScore,
                signals: p.signals,
            })),
            questionQueries: questionQueries.map((q) => ({
                query: q.query || q.keys?.[0],
                impressions: q.impressions,
                position: Math.round((q.position || 100) * 10) / 10,
            })),
        },
        suggestedAction:
            topMissing.length > 0
                ? `Focus on the top gap: ${topMissing[0][0]} (missing on ${topMissing[0][1]} pages). ` +
                'Add direct answers in opening paragraphs, FAQ schema, and structured lists.'
                : 'Add direct answer paragraphs, FAQ schema, and structured content sections.',
        projectedImpact: needsWork.length,
        agentAction: 'optimize_ai_overview',
    });

    return insights;
}

function checkDirectAnswer(bodyText) {
    const firstPara = bodyText.split(/\n\n/)[0] || '';
    const words = firstPara.split(/\s+/).length;
    return words >= 15 && words <= 60;
}

function checkRecentDate(elms) {
    const dateStr = elms.lastModifiedBest || elms.dateModified || elms.datePublished;
    if (!dateStr) {
        return false;
    }

    const dateMs = new Date(dateStr).getTime();
    if (isNaN(dateMs)) {
        return false;
    }

    const ageMs = Date.now() - dateMs;
    const ageDays = ageMs / (1000 * 60 * 60 * 24);
    return ageDays <= 365;
}
