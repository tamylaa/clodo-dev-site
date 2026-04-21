/**
 * Voice Search Optimization Scorer — Computes a composite voice search
 * readiness score per page, combining multiple signals.
 *
 * Signals scored:
 *   - Readability (grade level ≤ 9)
 *   - Answer conciseness (first paragraph 29-60 words)
 *   - FAQ schema presence
 *   - Speakable structured data
 *   - Question-answer content format
 *   - Average sentence length
 *
 * @module insights/voice-search-scorer
 */

import { VOICE_READINESS_THRESHOLDS } from '../config/analysis-constants.mjs';

/**
 * Score pages for voice search optimization.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects with per-page scores.
 */
export function scoreVoiceSearchOptimization(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    const scores = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const wordCount = elms.wordCount || 0;

        if (wordCount < VOICE_READINESS_THRESHOLDS.MIN_CONTENT_WORDS) {
            continue;
        }

        const readabilityGrade = elms.readabilityGrade || elms.readabilityScore || null;
        const hasFAQSchema = elms.hasFAQSchema || false;
        const hasSpeakable = elms.hasSpeakableSchema || false;
        const bodyText = elms.bodyText || '';

        // Individual signal scores (0.0/1.0)
        const signals = {};

        // 1. Readability (0.0-1.0)
        if (readabilityGrade !== null) {
            if (readabilityGrade <= VOICE_READINESS_THRESHOLDS.MAX_GRADE_LEVEL) {
                signals.readability = 1.0;
            } else if (readabilityGrade <= 12) {
                signals.readability = 0.5;
            } else {
                signals.readability = 0.0;
            }
        } else {
            signals.readability = 0.5; // Unknown = neutral
        }

        // 2. Answer conciseness (first paragraph length)
        const firstPara = extractFirstParagraph(bodyText);
        const firstParaWords = countWords(firstPara);
        if (
            firstParaWords >= VOICE_READINESS_THRESHOLDS.MIN_ANSWER_WORDS &&
            firstParaWords <= VOICE_READINESS_THRESHOLDS.MAX_ANSWER_WORDS
        ) {
            signals.conciseness = 1.0;
        } else if (firstParaWords > 0 && firstParaWords < 100) {
            signals.conciseness = 0.5;
        } else {
            signals.conciseness = 0.0;
        }

        // 3. FAQ schema
        signals.faqSchema = hasFAQSchema ? 1.0 : 0.0;

        // 4. Speakable
        signals.speakable = hasSpeakable ? 1.0 : 0.0;

        // 5. Question-answer format in content
        const questionCount = (bodyText.match(/\?/g) || []).length;
        signals.qaFormat = questionCount >= 2 ? 1.0 : questionCount === 1 ? 0.5 : 0.0;

        // Weighted composite
        const weights = {
            readability: 0.3,
            conciseness: 0.3,
            faqSchema: 0.2,
            speakable: 0.05,
            qaFormat: 0.15,
        };

        let composite = 0;
        for (const [key, weight] of Object.entries(weights)) {
            composite += (signals[key] || 0) * weight;
        }

        composite = Math.round(composite * 100) / 100;

        scores.push({
            url,
            voiceScore: composite,
            signals,
            readabilityGrade,
            firstParaWords,
        });
    }

    if (scores.length === 0) {
        return insights;
    }

    scores.sort((a, b) => a.voiceScore - b.voiceScore);

    const avgScore = scores.reduce((s, p) => s + p.voiceScore, 0) / scores.length;
    const poorPages = scores.filter((p) => p.voiceScore < 0.5);
    const goodPages = scores.filter((p) => p.voiceScore >= 0.75);

    const severity = avgScore < 0.35 ? 'high' : avgScore < 0.55 ? 'medium' : 'low';

    insights.push({
        type: 'voice-search-score',
        severity,
        title: `Voice search readiness score: ${Math.round(avgScore * 100)}% average across ${scores.length} pages`,
        description:
            `${goodPages.length} pages score 75%+ for voice readiness, ` +
            `${poorPages.length} pages score below 50%. ` +
            `Average composite score: ${Math.round(avgScore * 100)}%.`,
        data: {
            totalPagesScored: scores.length,
            avgVoiceScore: Math.round(avgScore * 100) / 100,
            goodPageCount: goodPages.length,
            poorPageCount: poorPages.length,
            worstPages: poorPages.slice(0, 10).map((p) => ({
                url: p.url,
                voiceScore: p.voiceScore,
                signals: p.signals,
                readabilityGrade: p.readabilityGrade,
            })),
            bestPages: goodPages.slice(0, 5).map((p) => ({
                url: p.url,
                voiceScore: p.voiceScore,
            })),
        },
        suggestedAction:
            poorPages.length > 0
                ? `Improve voice readiness on ${poorPages.length} pages: simplify language, add FAQ schema, provide concise 29-60 word opening answers.`
                : 'Voice readiness is strong. Continue monitoring and optimizing new content.',
        projectedImpact: poorPages.length,
        agentAction: 'optimize_voice_search',
    });

    return insights;
}

function extractFirstParagraph(text) {
    if (!text) {
        return '';
    }
    const paragraphs = text.split(/\n\s*\n|\r\n\s*\r\n/).filter((p) => p.trim().length > 20);
    return paragraphs[0]?.trim() || '';
}

function countWords(text) {
    if (!text) {
        return 0;
    }
    return text.trim().split(/\s+/).filter(Boolean).length;
}
