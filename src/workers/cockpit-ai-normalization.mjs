/**
 * Shared AI normalization helpers for cockpit pipelines.
 * Keeps recommendation parsing and stale-detection heuristics consistent
 * between /my SSR and /api/my/cockpit-data refresh paths.
 */

/**
 * Returns true when AI response text appears to contain actionable list items.
 * @param {string} text
 * @returns {boolean}
 */
export function hasListLikeRecommendations(text) {
    const responseText = String(text || '');
    return /\d+[.)]\s+|(^|\n)\s*[-*\u2022]\s+/m.test(responseText);
}

/**
 * Extract recommendation bullet points from AI response text.
 * Returns objects compatible with ranking-engine expectations.
 *
 * @param {string} text
 * @returns {Array<{id:string,title:string,explanation:string,priority:string,complexity:string,timeToImplement:string}>}
 */
export function extractRecommendations(text) {
    if (!text) {
        return [];
    }

    const recs = [];
    const pushRecommendation = (raw) => {
        const cleaned = String(raw || '').replace(/^[\d]+[.)]\s*|^[-*\u2022]\s*/, '').trim();
        if (cleaned.length <= 10 || cleaned.length >= 500) {
            return;
        }

        const title = cleaned
            .replace(/^\*\*(.+?)\*\*\s*[-\u2013\u2014:]?\s*/, '$1 \u2014 ')
            .replace(/\s*[-\u2013\u2014]\s*$/, '')
            .trim();

        recs.push({
            id: `ai-rec-${recs.length + 1}`,
            title: title.length > 120 ? title.slice(0, 117) + '\u2026' : title,
            explanation: cleaned,
            priority: recs.length < 1 ? 'critical' : recs.length < 3 ? 'high' : 'medium',
            complexity: 'medium',
            timeToImplement: '30-60 min',
        });
    };

    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (/^[\d]+[.)]\s|^[-*\u2022]\s/.test(trimmed)) {
            pushRecommendation(trimmed);
        }
    }

    if (recs.length === 0) {
        const compact = text.replace(/\s+/g, ' ').trim();
        const inlineMatches = compact.match(/\d+[.)]\s*[^]+?(?=(?:\s+\d+[.)]\s*)|$)/g) || [];
        for (const chunk of inlineMatches) {
            pushRecommendation(chunk);
            if (recs.length >= 10) {
                break;
            }
        }
    }

    return recs.slice(0, 10);
}
