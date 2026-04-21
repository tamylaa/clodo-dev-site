/**
 * LLM Citation Monitor — Tracks how AI/LLM systems cite or reference
 * the site's content. Uses GSC referrer signals, AI bot user-agent detection,
 * and structured data presence to score citation readiness.
 *
 * @module insights/llm-citation-monitor
 */

import { AI_BOT_USER_AGENTS } from '../config/analysis-constants.mjs';

/**
 * Monitor LLM citation signals and readiness.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - May include {serverLogs} for bot detection.
 * @returns {Array<object>} Array of insight objects.
 */
export function monitorLLMCitations(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!pages.length) {
        return insights;
    }

    // 1. Citation readiness signals per page
    const pageReadiness = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const wordCount = elms.wordCount || 0;

        if (wordCount < 100) {
            continue;
        }

        const signals = {
            hasCanonical: Boolean(elms.canonicalUrl),
            hasArticleSchema: (elms.structuredDataTypes || []).some((t) =>
                ['Article', 'NewsArticle', 'BlogPosting', 'TechArticle'].includes(t)
            ),
            hasAuthor: Boolean(elms.authorName || elms.hasAuthorMarkup),
            hasDateModified: Boolean(elms.dateModified || elms.lastModifiedBest),
            hasFAQSchema: Boolean(elms.hasFAQSchema),
            hasDefinitionContent: Boolean(
                elms.bodyText && /\b(?:is defined as|refers to|is a|means)\b/i.test(elms.bodyText)
            ),
            hasStructuredHeadings: (elms.h2Tags?.length || 0) >= 2,
        };

        const signalCount = Object.values(signals).filter(Boolean).length;
        const readiness = Math.round((signalCount / 7) * 100) / 100;

        pageReadiness.push({ url, readiness, signals, wordCount });
    }

    if (pageReadiness.length === 0) {
        return insights;
    }

    const avgReadiness = pageReadiness.reduce((s, p) => s + p.readiness, 0) / pageReadiness.length;
    const lowReadiness = pageReadiness.filter((p) => p.readiness < 0.5);
    const highReadiness = pageReadiness.filter((p) => p.readiness >= 0.7);

    // 2. AI-referrer query detection (queries suggesting AI-driven traffic)
    const aiReferrerQueries = queries.filter((q) => {
        const query = (q.query || q.keys?.[0] || '').toLowerCase();
        return (
            query.includes('according to') ||
            query.includes('source:') ||
            query.includes('cited by') ||
            query.includes('per ') ||
            /\b(chatgpt|claude|gemini|copilot|perplexity)\b/.test(query)
        );
    });

    const severity = avgReadiness < 0.35 ? 'high' : avgReadiness < 0.55 ? 'medium' : 'low';

    insights.push({
        type: 'llm-citation',
        severity,
        title: `LLM citation readiness: ${Math.round(avgReadiness * 100)}% across ${pageReadiness.length} pages`,
        description:
            `${highReadiness.length} pages are well-prepared for LLM citation (70%+), ` +
            `${lowReadiness.length} need improvement. ` +
            `${aiReferrerQueries.length} queries suggest AI-driven discovery.`,
        data: {
            totalPages: pageReadiness.length,
            avgReadiness: Math.round(avgReadiness * 100) / 100,
            highReadinessCount: highReadiness.length,
            lowReadinessCount: lowReadiness.length,
            aiReferrerQueryCount: aiReferrerQueries.length,
            monitoredBots: AI_BOT_USER_AGENTS,
            worstPages: lowReadiness
                .sort((a, b) => a.readiness - b.readiness)
                .slice(0, 10)
                .map((p) => ({
                    url: p.url,
                    readiness: p.readiness,
                    signals: p.signals,
                })),
            aiQueries: aiReferrerQueries.slice(0, 5).map((q) => ({
                query: q.query || q.keys?.[0],
                impressions: q.impressions,
            })),
        },
        suggestedAction:
            lowReadiness.length > 0
                ? `Improve citation signals on ${lowReadiness.length} pages: add Article schema, author attribution, canonical URLs, and structured headings.`
                : 'Citation readiness is strong. Monitor AI bot crawl patterns for optimization.',
        projectedImpact: lowReadiness.length,
        agentAction: 'optimize_llm_citation',
    });

    return insights;
}
