/**
 * Voice Readiness Detector — Evaluates page content for voice search optimization.
 *
 * Detects:
 *   - Answer conciseness (29-60 word sweet spot for featured snippets / voice)
 *   - Readability grade level (should be ≤ grade 9 for voice queries)
 *   - FAQ schema presence (structured Q&A for voice assistants)
 *   - Speakable schema opportunity
 *   - Question-answer format presence in content
 *
 * @module insights/voice-readiness-detector
 */

import {
    VOICE_READINESS_THRESHOLDS,
    VOICE_READINESS_SEVERITY,
} from '../config/analysis-constants.mjs';

// Pattern for question-like headings or text
const QUESTION_RE =
    /\b(who|what|when|where|why|how|which|can|does|do|is|are|was|were|will|should|could|would)\b[^.?!]{5,}\?/gi;

/**
 * Detect voice search readiness issues from page-level content analysis.
 *
 * @param {object} consolidatedData - Consolidated analytics data with pages array.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function detectVoiceReadinessIssues(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    let totalPages = 0;
    let voiceReadyCount = 0;
    const issues = {
        highReadability: [], // Grade too high for voice
        noFAQ: [], // No FAQ schema
        noQuestionContent: [], // No question-answer format detected
        longAnswers: [], // First paragraph too long for voice snippets
    };

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const readabilityGrade = elms.readabilityGrade || elms.readabilityScore || null;
        const hasFAQSchema = elms.hasFAQSchema || false;
        const wordCount = elms.wordCount || 0;
        const bodyText = elms.bodyText || '';

        // Skip very thin pages
        if (wordCount < VOICE_READINESS_THRESHOLDS.MIN_CONTENT_WORDS) {
            continue;
        }

        totalPages++;
        let pageReady = true;

        // 1. Readability check
        if (
            readabilityGrade !== null &&
            readabilityGrade > VOICE_READINESS_THRESHOLDS.MAX_GRADE_LEVEL
        ) {
            issues.highReadability.push({
                url,
                grade: readabilityGrade,
            });
            pageReady = false;
        }

        // 2. FAQ schema check
        if (!hasFAQSchema) {
            issues.noFAQ.push(url);
        }

        // 3. Question-answer content detection
        const questionMatches = bodyText.match(QUESTION_RE) || [];
        if (questionMatches.length === 0) {
            issues.noQuestionContent.push(url);
        }

        // 4. First paragraph answer length (voice assistants read first ~30-60 words)
        const firstParagraph = extractFirstParagraph(bodyText);
        const firstParagraphWords = countWords(firstParagraph);
        if (
            firstParagraphWords > VOICE_READINESS_THRESHOLDS.MAX_ANSWER_WORDS &&
            firstParagraphWords > 0
        ) {
            issues.longAnswers.push({
                url,
                words: firstParagraphWords,
            });
            pageReady = false;
        }

        if (pageReady) {
            voiceReadyCount++;
        }
    }

    if (totalPages === 0) {
        return insights;
    }

    const readyPct = voiceReadyCount / totalPages;

    // Determine severity
    const severity =
        readyPct < VOICE_READINESS_SEVERITY.CRITICAL_PCT
            ? 'high'
            : readyPct < VOICE_READINESS_SEVERITY.WARNING_PCT
                ? 'medium'
                : 'low';

    // Only emit if there are actionable issues
    const totalIssues = issues.highReadability.length + issues.longAnswers.length;

    if (totalIssues === 0 && readyPct >= VOICE_READINESS_SEVERITY.WARNING_PCT) {
        return insights;
    }

    insights.push({
        type: 'voice-readiness',
        severity,
        title: `Voice search readiness: ${Math.round(readyPct * 100)}% of pages optimized`,
        description:
            `${voiceReadyCount} of ${totalPages} content pages meet voice search readiness criteria. ` +
            `${issues.highReadability.length} pages have readability above grade ${VOICE_READINESS_THRESHOLDS.MAX_GRADE_LEVEL}, ` +
            `${issues.longAnswers.length} pages have first-paragraph answers exceeding ${VOICE_READINESS_THRESHOLDS.MAX_ANSWER_WORDS} words.`,
        data: {
            totalPages,
            voiceReadyCount,
            readyPct: Math.round(readyPct * 100) / 100,
            highReadabilityPages: issues.highReadability.slice(0, 5),
            longAnswerPages: issues.longAnswers.slice(0, 5),
            pagesWithoutFAQ: issues.noFAQ.length,
            pagesWithoutQuestions: issues.noQuestionContent.length,
        },
        suggestedAction:
            issues.highReadability.length > 0
                ? `Simplify language on ${issues.highReadability.length} pages to grade ${VOICE_READINESS_THRESHOLDS.MAX_GRADE_LEVEL} or below. Use shorter sentences, simpler vocabulary.`
                : issues.longAnswers.length > 0
                    ? `Restructure opening paragraphs to provide concise answers in ${VOICE_READINESS_THRESHOLDS.MIN_ANSWER_WORDS}-${VOICE_READINESS_THRESHOLDS.MAX_ANSWER_WORDS} words for voice snippet eligibility.`
                    : 'Add FAQPage schema and question-answer formatted content to improve voice search coverage.',
        projectedImpact: totalPages - voiceReadyCount,
        agentAction: 'optimize_voice_readiness',
    });

    // FAQ schema opportunity
    if (issues.noFAQ.length > totalPages * 0.5) {
        insights.push({
            type: 'voice-readiness',
            severity: 'medium',
            title: `FAQ schema opportunity: ${issues.noFAQ.length} pages without FAQPage markup`,
            description:
                `${issues.noFAQ.length} of ${totalPages} pages lack FAQPage structured data. ` +
                `FAQ schema improves eligibility for voice search results and rich snippets.`,
            data: {
                pagesWithoutFAQ: issues.noFAQ.length,
                totalPages,
                sampleUrls: issues.noFAQ.slice(0, 5),
            },
            suggestedAction:
                'Add FAQPage schema to pages with question-and-answer content. Ensure FAQ markup matches visible page content.',
            projectedImpact: issues.noFAQ.length,
            agentAction: 'add_faq_schema',
        });
    }

    return insights;
}

/**
 * Extract the first meaningful paragraph from body text.
 * @param {string} text
 * @returns {string}
 */
function extractFirstParagraph(text) {
    if (!text) {
        return '';
    }
    // Split on double newlines or paragraph-like boundaries
    const paragraphs = text.split(/\n\s*\n|\r\n\s*\r\n/).filter((p) => p.trim().length > 20);
    return paragraphs[0]?.trim() || '';
}

/**
 * Count words in a string.
 * @param {string} text
 * @returns {number}
 */
function countWords(text) {
    if (!text) {
        return 0;
    }
    return text.trim().split(/\s+/).filter(Boolean).length;
}
