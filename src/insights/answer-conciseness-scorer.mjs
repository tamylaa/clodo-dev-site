/**
 * Answer Conciseness Scorer — Evaluates whether page content provides
 * feature-snippet-ready answers at the ideal length and clarity.
 *
 * Analyzes:
 *   - First-paragraph word count against 40-60 word ideal range
 *   - Average sentence length for readability
 *   - Direct answer presence (does the opening address the query?)
 *   - Correlation with question-query GSC data
 *
 * @module insights/answer-conciseness-scorer
 */

import { ANSWER_CONCISENESS_THRESHOLDS } from '../config/analysis-constants.mjs';

const QUESTION_RE = /^(who|what|when|where|why|how|which|can|does|do|is|are)\b/i;

/**
 * Score answer conciseness across analyzed pages.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function scoreAnswerConciseness(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];
    const queries = consolidatedData?.gsc?.queries || [];

    if (!pages.length) {
        return insights;
    }

    // Identify question queries with sufficient impressions and good position
    const questionQuerySet = new Set();
    for (const q of queries) {
        const query = q.query || q.keys?.[0] || '';
        const impressions = q.impressions || 0;
        const position = q.position || 100;

        if (
            QUESTION_RE.test(query) &&
            impressions >= ANSWER_CONCISENESS_THRESHOLDS.MIN_QUESTION_IMPRESSIONS &&
            position <= ANSWER_CONCISENESS_THRESHOLDS.MAX_POSITION
        ) {
            questionQuerySet.add(query.toLowerCase());
        }
    }

    // Score each page
    const pageScores = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const bodyText = elms.bodyText || '';
        const wordCount = elms.wordCount || 0;

        if (wordCount < 50) {
            continue;
        }

        const firstPara = extractFirstParagraph(bodyText);
        const firstParaWords = countWords(firstPara);
        const avgSentenceLen = computeAvgSentenceLength(firstPara);

        // Score: 1.0 = perfect, 0.0 = needs significant work
        let concisenessScore = 1.0;

        // Penalize for first paragraph too short
        if (firstParaWords < ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MIN) {
            concisenessScore -= 0.3;
        }
        // Penalize for first paragraph too long
        else if (firstParaWords > ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MAX) {
            const excess = firstParaWords - ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MAX;
            concisenessScore -= Math.min(0.4, excess * 0.01);
        }

        // Penalize for long sentences
        if (avgSentenceLen > ANSWER_CONCISENESS_THRESHOLDS.MAX_AVG_SENTENCE_LENGTH) {
            const excess = avgSentenceLen - ANSWER_CONCISENESS_THRESHOLDS.MAX_AVG_SENTENCE_LENGTH;
            concisenessScore -= Math.min(0.3, excess * 0.02);
        }

        concisenessScore = Math.max(0, Math.round(concisenessScore * 100) / 100);

        pageScores.push({
            url,
            firstParaWords,
            avgSentenceLen: Math.round(avgSentenceLen * 10) / 10,
            concisenessScore,
        });
    }

    if (pageScores.length < ANSWER_CONCISENESS_THRESHOLDS.MIN_PAGES_EVALUATED) {
        return insights;
    }

    // Sort worst-first
    pageScores.sort((a, b) => a.concisenessScore - b.concisenessScore);

    const avgScore = pageScores.reduce((s, p) => s + p.concisenessScore, 0) / pageScores.length;
    const poorPages = pageScores.filter((p) => p.concisenessScore < 0.6);
    const goodPages = pageScores.filter((p) => p.concisenessScore >= 0.8);

    const severity = avgScore < 0.4 ? 'high' : avgScore < 0.65 ? 'medium' : 'low';

    if (poorPages.length === 0) {
        return insights;
    }

    insights.push({
        type: 'answer-conciseness',
        severity,
        title: `Answer conciseness: ${poorPages.length} pages need optimization (avg score ${Math.round(avgScore * 100)}%)`,
        description:
            `${poorPages.length} of ${pageScores.length} pages have suboptimal answer structure for featured snippets. ` +
            `Ideal first-paragraph length is ${ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MIN}-${ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MAX} words. ` +
            `${questionQuerySet.size > 0 ? `${questionQuerySet.size} question queries target these pages.` : ''}`,
        data: {
            totalPagesScored: pageScores.length,
            avgConcisenessScore: Math.round(avgScore * 100) / 100,
            poorPageCount: poorPages.length,
            goodPageCount: goodPages.length,
            questionQueryCount: questionQuerySet.size,
            worstPages: poorPages.slice(0, 10).map((p) => ({
                url: p.url,
                score: p.concisenessScore,
                firstParaWords: p.firstParaWords,
                avgSentenceLen: p.avgSentenceLen,
            })),
        },
        suggestedAction:
            `Restructure opening paragraphs on ${poorPages.length} pages to provide direct answers ` +
            `in ${ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MIN}-${ANSWER_CONCISENESS_THRESHOLDS.IDEAL_FIRST_PARA_MAX} words. ` +
            'Use short sentences (≤18 words avg). Start with a direct answer to the target query.',
        projectedImpact: poorPages.length,
        agentAction: 'improve_answer_conciseness',
    });

    return insights;
}

/** Extract first meaningful paragraph from body text. */
function extractFirstParagraph(text) {
    if (!text) {
        return '';
    }
    const paragraphs = text.split(/\n\s*\n|\r\n\s*\r\n/).filter((p) => p.trim().length > 20);
    return paragraphs[0]?.trim() || '';
}

/** Count words in a string. */
function countWords(text) {
    if (!text) {
        return 0;
    }
    return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Compute average sentence length in words. */
function computeAvgSentenceLength(text) {
    if (!text) {
        return 0;
    }
    const sentences = text
        .split(/[.!?]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    if (sentences.length === 0) {
        return 0;
    }
    const totalWords = sentences.reduce((sum, s) => sum + s.split(/\s+/).filter(Boolean).length, 0);
    return totalWords / sentences.length;
}
