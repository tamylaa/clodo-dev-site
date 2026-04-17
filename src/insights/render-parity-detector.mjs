/**
 * Render Parity Detector
 *
 * Compares raw HTML extraction output with rendered snapshot output
 * (if provided) to find pages where Googlebot may index a different page
 * than users see after JavaScript executes.
 *
 * Inputs:
 *   - options.contentAudit: raw HTML extraction audit
 *   - options.renderedContentAudit: rendered DOM audit with same page URL set
 */

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.contentAudit]
 * @param {Object} [options.renderedContentAudit]
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectRenderParity(consolidatedData, options = {}) {
    const rawAudit = options.contentAudit;
    const renderedAudit = options.renderedContentAudit;

    if (!rawAudit?.pages?.length || !renderedAudit?.pages?.length) {
        return [];
    }

    const gscImpressions = _buildPageImpressionLookup(consolidatedData);
    const renderedByPath = new Map(
        renderedAudit.pages
            .filter((p) => p && typeof p === 'object')
            .map((p) => [_normPath(p.finalUrl || p.url), p])
            .filter(([path]) => Boolean(path))
    );

    const parityMismatches = [];
    for (const rawPage of rawAudit.pages) {
        const path = _normPath(rawPage.finalUrl || rawPage.url);
        if (!path || !renderedByPath.has(path)) {
            continue;
        }

        const renderedPage = renderedByPath.get(path);
        const rawEl = rawPage.elements || {};
        const renderedEl = renderedPage.elements || {};

        const titleMismatch = _normText(rawEl.title) !== _normText(renderedEl.title);
        const h1Mismatch = _normText(rawEl.h1s?.[0]) !== _normText(renderedEl.h1s?.[0]);
        const canonicalMismatch = _normPath(rawEl.canonical, rawPage.url) !== _normPath(renderedEl.canonical, renderedPage.url);

        const rawWords = Number(rawEl.wordCount || 0);
        const renderedWords = Number(renderedEl.wordCount || 0);
        const wordDelta = Math.abs(renderedWords - rawWords);
        const wordDeltaRatio = rawWords > 0 ? wordDelta / rawWords : renderedWords > 0 ? 1 : 0;
        const contentMismatch = wordDeltaRatio >= 0.4 && wordDelta >= 120;

        const mismatchCount = [titleMismatch, h1Mismatch, canonicalMismatch, contentMismatch].filter(Boolean).length;
        if (mismatchCount === 0) {
            continue;
        }

        parityMismatches.push({
            url: rawPage.url,
            path,
            impressions: gscImpressions[path] || 0,
            mismatchCount,
            titleMismatch,
            h1Mismatch,
            canonicalMismatch,
            contentMismatch,
            rawWordCount: rawWords,
            renderedWordCount: renderedWords,
            wordDeltaRatio: Number(wordDeltaRatio.toFixed(2)),
        });
    }

    if (parityMismatches.length === 0) {
        return [];
    }

    const totalImpressions = parityMismatches.reduce((sum, p) => sum + (p.impressions || 0), 0);
    const severeCount = parityMismatches.filter((p) => p.mismatchCount >= 2 || p.contentMismatch).length;
    const severity = severeCount > 0 ? 'high' : 'medium';

    return [
        {
            type: 'render-parity',
            severity,
            title: `${parityMismatches.length} page${parityMismatches.length !== 1 ? 's have' : ' has'} raw-vs-rendered parity mismatches`,
            description:
                'Raw HTML and rendered DOM disagree on core indexing signals (title, H1, canonical, or body content volume). ' +
                'Googlebot indexes raw HTML first; when parity is poor, rankings and snippets become unstable.',
            data: {
                count: parityMismatches.length,
                severeCount,
                totalAffectedImpressions: totalImpressions,
                examples: parityMismatches.slice(0, 8),
            },
            suggestedAction:
                'For each affected page, ensure server-rendered HTML contains the same title, H1, canonical, and primary content users see after hydration. ' +
                'Avoid client-only updates for core SEO fields. Validate using both View Source and rendered DOM snapshots.',
            projectedImpact: Math.round(totalImpressions * 0.03) + severeCount * 5,
        },
    ];
}

function _buildPageImpressionLookup(consolidatedData) {
    const lookup = {};
    const qpm = consolidatedData?.gsc?.queryPageMap || [];
    for (const row of qpm) {
        const path = _normPath(row.page);
        if (!path) {
            continue;
        }
        lookup[path] = (lookup[path] || 0) + (row.impressions || 0);
    }
    return lookup;
}

function _normPath(url, base) {
    if (!url) {
        return null;
    }
    try {
        const parsed = new URL(url, base);
        const path = parsed.pathname.replace(/\/+$/, '');
        return path || '/';
    } catch {
        const raw = String(url).split('?')[0].split('#')[0].replace(/\/+$/, '');
        return raw || '/';
    }
}

function _normText(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}
