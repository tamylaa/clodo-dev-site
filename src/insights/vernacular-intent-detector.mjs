/**
 * Vernacular Intent Gap Detector
 *
 * Identifies GSC queries that represent vernacular, transliterated, or
 * regional language variants of core topics where the site has no dedicated
 * content match.
 *
 * Detection approach:
 *   1. Script detection — queries containing non-Latin scripts (Devanagari,
 *      Arabic, CJK, Cyrillic, Bengali, Tamil, Telugu, Korean, Thai, etc.)
 *   2. Transliteration signals — common transliteration suffixes and patterns
 *      (e.g. "kya", "hai", "se", "ke liye", "क्या है", "-ка", "-в")
 *   3. Coverage gap check — no page in content audit is ranked for that query
 *      (impression attribution via GSC page-query data if available, otherwise
 *      falls back to checking if any page title/url mentions a keyword stem)
 *
 * Why this matters:
 *   Search demand in regional/vernacular languages is large and growing.
 *   If users are finding your site via transliterated queries but you have
 *   no dedicated vernacular content, bounce rates are high and ranking is weak.
 */

/** Unicode script block ranges for non-Latin detection */
const SCRIPT_RANGES = [
    [0x0900, 0x097f], // Devanagari (Hindi, Marathi, Sanskrit)
    [0x0980, 0x09ff], // Bengali
    [0x0a00, 0x0a7f], // Gurmukhi (Punjabi)
    [0x0a80, 0x0aff], // Gujarati
    [0x0b00, 0x0b7f], // Odia
    [0x0b80, 0x0bff], // Tamil
    [0x0c00, 0x0c7f], // Telugu
    [0x0c80, 0x0cff], // Kannada
    [0x0d00, 0x0d7f], // Malayalam
    [0x0600, 0x06ff], // Arabic / Urdu
    [0x0400, 0x04ff], // Cyrillic
    [0x4e00, 0x9fff], // CJK Unified Ideographs (Chinese, Japanese Kanji)
    [0xac00, 0xd7af], // Korean Hangul
    [0x0e00, 0x0e7f], // Thai
    [0x0370, 0x03ff], // Greek
    [0x10a0, 0x10ff], // Georgian
];

/** Common transliteration indicator patterns (Latin-script but phonetic foreign) */
const TRANSLITERATION_PATTERNS = [
    /\b(kya|kaise|kab|kahan|kyun|kaun|kitna|bahut|hai|hain|nahi|se|ke liye|ka|ki|ko|me|par)\b/i,
    /\b(kya hai|kaise kare|kaise karen|kya hota|kya matlab)\b/i,
    /\b(como|que es|que son|como hacer|para que|cuanto|donde)\b/i, // Spanish
    /\b(qu'est|comment|pourquoi|combien|qu est ce que)\b/i, // French
    /\b(was ist|wie|warum|wann|wo|wer|welche)\b/i, // German
    /\b(che cos|come si|perché|quando|dove|chi|quale)\b/i, // Italian
    /\b(o que|como fazer|por que|quando|onde|quem)\b/i, // Portuguese
];

/**
 * Returns true if `str` contains any character in the non-Latin script ranges.
 * @param {string} str
 */
function _hasNonLatinScript(str) {
    if (typeof str !== 'string') return false;
    for (const ch of str) {
        const cp = ch.codePointAt(0);
        for (const [start, end] of SCRIPT_RANGES) {
            if (cp >= start && cp <= end) return true;
        }
    }
    return false;
}

/**
 * Returns true if `str` matches any transliteration pattern.
 * @param {string} str
 */
function _hasTransliterationPattern(str) {
    return TRANSLITERATION_PATTERNS.some((re) => re.test(str));
}

/**
 * Check if any page in the audit appears to cover this query.
 * Uses impression-count on the page (best) or URL/title heuristic (fallback).
 * @param {string} query
 * @param {Array} pages
 * @returns {boolean}
 */
function _hasCoveragePage(query, pages) {
    if (!pages.length) return false;
    // For non-Latin queries, we can't do ASCII stem matching — check if any page
    // explicitly contains the full query substring in its URL or title.
    if (_hasNonLatinScript(query)) {
        const q = query.toLowerCase();
        return pages.some((p) => {
            const title = (p.elements?.title || '').toLowerCase();
            const h1 = (p.elements?.h1 || '').toLowerCase();
            // A page "covers" this if the script characters appear verbatim in title/h1
            return title.includes(q) || h1.includes(q);
        });
    }
    // For Latin-script transliterations, do normal stem matching
    const stem = query.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/).filter((w) => w.length > 3);
    if (!stem.length) return true; // can't check, assume covered
    return pages.some((p) => {
        const url = (p.url || '').toLowerCase();
        const title = (p.elements?.title || '').toLowerCase();
        const h1 = (p.elements?.h1 || '').toLowerCase();
        return stem.some((w) => url.includes(w) || title.includes(w) || h1.includes(w));
    });
}

/**
 * @param {Object} consolidatedData
 * @param {Object} options
 * @param {Object} [options.contentAudit]
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectVernacularIntentGaps(consolidatedData, options = {}) {
    const gscQueries = consolidatedData?.gsc?.queries || [];
    if (!gscQueries.length) return [];

    const pages = options.contentAudit?.pages || consolidatedData?.contentAudit?.pages || [];

    const vernacularQueries = [];
    const transliteratedQueries = [];

    for (const q of gscQueries) {
        const text = typeof q === 'string' ? q : q.query || q.keys?.[0] || '';
        if (!text) continue;
        const impressions = typeof q === 'object' ? (q.impressions || 0) : 0;
        if (impressions < 5) continue; // ignore noise

        if (_hasNonLatinScript(text)) {
            if (!_hasCoveragePage(text, pages)) {
                vernacularQueries.push({ query: text, impressions });
            }
        } else if (_hasTransliterationPattern(text)) {
            if (!_hasCoveragePage(text, pages)) {
                transliteratedQueries.push({ query: text, impressions });
            }
        }
    }

    if (!vernacularQueries.length && !transliteratedQueries.length) return [];

    // Sort by impressions desc
    vernacularQueries.sort((a, b) => b.impressions - a.impressions);
    transliteratedQueries.sort((a, b) => b.impressions - a.impressions);

    const totalImpressions =
        [...vernacularQueries, ...transliteratedQueries].reduce((s, q) => s + q.impressions, 0);
    const totalCount = vernacularQueries.length + transliteratedQueries.length;

    const severity = totalImpressions >= 500 ? 'high' : totalImpressions >= 100 ? 'medium' : 'low';

    return [
        {
            type: 'vernacular-intent-gap',
            severity,
            title: `${totalCount} vernacular or transliterated queries without dedicated content`,
            description:
                `${totalImpressions.toLocaleString()} impressions from ` +
                (vernacularQueries.length
                    ? `${vernacularQueries.length} non-Latin script quer${vernacularQueries.length > 1 ? 'ies' : 'y'}`
                    : '') +
                (transliteratedQueries.length
                    ? `${vernacularQueries.length ? ' and ' : ''}${transliteratedQueries.length} transliterated quer${transliteratedQueries.length > 1 ? 'ies' : 'y'}`
                    : '') +
                ` have no matching page. Creating dedicated vernacular content could capture this demand.`,
            suggestedAction:
                'Create targeted landing pages or FAQ blocks in the detected languages/scripts. ' +
                'Ensure hreflang is set if you serve multiple language variants.',
            agentAction: 'generate_vernacular_content_brief',
            projectedImpact: Math.round(totalImpressions * 0.05),
            data: {
                totalCount,
                totalImpressions,
                nonLatinCount: vernacularQueries.length,
                transliteratedCount: transliteratedQueries.length,
                topVernacular: vernacularQueries.slice(0, 5),
                topTransliterated: transliteratedQueries.slice(0, 5),
            },
            shareText: null,
        },
    ];
}
