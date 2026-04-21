/**
 * AI Content Detection — Analyzes content signals that may indicate AI-generated
 * text, providing transparency scoring for content audits.
 *
 * Uses heuristic signals (not ML-based):
 *   - Repetitive phrase patterns
 *   - Unusual sentence length uniformity
 *   - Filler phrase density
 *   - Transition word overuse
 *   - Lack of personal/experiential language
 *
 * @module insights/ai-content-detector
 */

const FILLER_PHRASES = [
    'it is important to note',
    'it is worth noting',
    "in today's world",
    'in this article',
    "let's dive in",
    'without further ado',
    'at the end of the day',
    'in conclusion',
    'in summary',
    'as mentioned above',
    'as we all know',
    'needless to say',
    'it goes without saying',
    'when it comes to',
    'in order to',
    'due to the fact that',
    'it should be noted',
    'furthermore',
    'moreover',
    'additionally',
    'consequently',
    'subsequently',
    'nevertheless',
    'delve',
    'leverage',
    'utilize',
    'facilitate',
    'comprehensive',
    'robust',
    'streamline',
    'holistic',
];

const EXPERIENTIAL_RE = /\b(I |we |my |our |I've|we've|I'm|we're|personally|in my experience)\b/i;

/**
 * Detect AI-generated content signals.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function detectAIContent(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    const pageSignals = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const bodyText = elms.bodyText || '';
        const wordCount = elms.wordCount || 0;

        if (wordCount < 200) {
            continue;
        }

        const sentences = bodyText
            .split(/[.!?]+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 5);

        if (sentences.length < 3) {
            continue;
        }

        // 1. Sentence length uniformity (AI text is often very uniform)
        const sentenceLengths = sentences.map((s) => s.split(/\s+/).length);
        const avgLen = sentenceLengths.reduce((s, l) => s + l, 0) / sentenceLengths.length;
        const variance =
            sentenceLengths.reduce((s, l) => s + (l - avgLen) ** 2, 0) / sentenceLengths.length;
        const stdDev = Math.sqrt(variance);
        const coefVariation = avgLen > 0 ? stdDev / avgLen : 0;
        const uniformitySignal = coefVariation < 0.3 ? 1 : coefVariation < 0.4 ? 0.5 : 0;

        // 2. Filler phrase density
        const lowerText = bodyText.toLowerCase();
        let fillerCount = 0;
        for (const phrase of FILLER_PHRASES) {
            const idx = lowerText.indexOf(phrase);
            if (idx !== -1) {
                fillerCount++;
            }
        }
        const fillerDensity = fillerCount / (wordCount / 500);
        const fillerSignal = fillerDensity > 3 ? 1 : fillerDensity > 1.5 ? 0.5 : 0;

        // 3. Lack of experiential language
        const hasExperiential = EXPERIENTIAL_RE.test(bodyText);
        const experientialSignal = hasExperiential ? 0 : 0.5;

        // 4. Paragraph structure uniformity
        const paragraphs = bodyText.split(/\n\n+/).filter((p) => p.trim().length > 20);
        const paraLengths = paragraphs.map((p) => p.split(/\s+/).length);
        let paraUniformity = 0;
        if (paraLengths.length >= 3) {
            const paraAvg = paraLengths.reduce((s, l) => s + l, 0) / paraLengths.length;
            const paraVar = paraLengths.reduce((s, l) => s + (l - paraAvg) ** 2, 0) / paraLengths.length;
            const paraCoef = paraAvg > 0 ? Math.sqrt(paraVar) / paraAvg : 0;
            paraUniformity = paraCoef < 0.25 ? 0.8 : paraCoef < 0.35 ? 0.4 : 0;
        }

        // Composite score (0-1, higher = more likely AI)
        const composite =
            uniformitySignal * 0.3 + fillerSignal * 0.3 + experientialSignal * 0.2 + paraUniformity * 0.2;

        pageSignals.push({
            url,
            aiLikelihood: Math.round(composite * 100) / 100,
            signals: {
                sentenceUniformity: Math.round(uniformitySignal * 100) / 100,
                fillerDensity: Math.round(fillerSignal * 100) / 100,
                lackOfExperience: Math.round(experientialSignal * 100) / 100,
                paragraphUniformity: Math.round(paraUniformity * 100) / 100,
            },
            wordCount,
            fillerCount,
        });
    }

    if (pageSignals.length === 0) {
        return insights;
    }

    pageSignals.sort((a, b) => b.aiLikelihood - a.aiLikelihood);

    const highLikelihood = pageSignals.filter((p) => p.aiLikelihood >= 0.6);
    const moderateLikelihood = pageSignals.filter(
        (p) => p.aiLikelihood >= 0.4 && p.aiLikelihood < 0.6
    );

    if (highLikelihood.length === 0 && moderateLikelihood.length === 0) {
        return insights;
    }

    const severity =
        highLikelihood.length > pageSignals.length * 0.3
            ? 'high'
            : highLikelihood.length > 0
                ? 'medium'
                : 'low';

    insights.push({
        type: 'ai-content-detection',
        severity,
        title: `AI content signals: ${highLikelihood.length} high, ${moderateLikelihood.length} moderate likelihood pages`,
        description:
            `Heuristic analysis of ${pageSignals.length} pages found ` +
            `${highLikelihood.length} with high AI-generation likelihood and ` +
            `${moderateLikelihood.length} moderate. Add experiential language and reduce filler phrases.`,
        data: {
            totalAnalyzed: pageSignals.length,
            highLikelihoodCount: highLikelihood.length,
            moderateLikelihoodCount: moderateLikelihood.length,
            flaggedPages: highLikelihood.slice(0, 10).map((p) => ({
                url: p.url,
                aiLikelihood: p.aiLikelihood,
                signals: p.signals,
                fillerCount: p.fillerCount,
            })),
        },
        suggestedAction:
            `Review ${highLikelihood.length} flagged pages. Add personal experience, case studies, and varied sentence structure. ` +
            'Remove filler phrases and add unique data points.',
        projectedImpact: highLikelihood.length,
        agentAction: 'humanize_content',
    });

    return insights;
}
