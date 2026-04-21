/**
 * Hreflang Detector — Evaluates hreflang tag implementation quality.
 *
 * Detects:
 *   - Missing return links (hreflang must be bidirectional)
 *   - Self-referencing hreflang absent
 *   - Invalid language/region codes
 *   - Coverage across pages (partial hreflang implementations)
 *
 * @module insights/hreflang-detector
 */

import { HREFLANG_THRESHOLDS, HREFLANG_SEVERITY } from '../config/analysis-constants.mjs';

// ISO 639-1 codes (partial — covers 99% of web hreflang usage)
const VALID_LANG_RE =
    /^(af|am|ar|az|be|bg|bn|bs|ca|cs|cy|da|de|el|en|es|et|eu|fa|fi|fil|fr|ga|gl|gu|ha|he|hi|hr|hu|hy|id|ig|is|it|ja|jv|ka|kk|km|kn|ko|ku|ky|lo|lt|lv|mk|ml|mn|mr|ms|mt|my|nb|ne|nl|nn|no|or|pa|pl|ps|pt|ro|ru|rw|sd|si|sk|sl|so|sq|sr|sv|sw|ta|te|tg|th|ti|tk|tl|tr|uk|ur|uz|vi|xh|yo|zh|zu)(-[a-z]{2,4})?$/i;

const X_DEFAULT = 'x-default';

/**
 * Detect hreflang implementation issues from page-level content analysis.
 *
 * @param {object} consolidatedData - Consolidated analytics data with pages array.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function detectHreflangIssues(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    // Collect pages with hreflang and pages without
    const pagesWithHreflang = [];
    const pagesWithout = [];
    let totalHreflangTags = 0;
    const invalidCodes = [];
    const missingSelfRef = [];
    const allHreflangUrls = new Map(); // url → set of declared hreflangs

    for (const page of pages) {
        const elms = page.elements || page;
        const hreflangs = elms.hreflangTags || [];
        const pageUrl = page.url || elms.url;

        if (!hreflangs.length) {
            pagesWithout.push(pageUrl);
            continue;
        }

        pagesWithHreflang.push(pageUrl);
        totalHreflangTags += hreflangs.length;

        const declaredLangs = new Set();
        const declaredUrls = [];

        for (const tag of hreflangs) {
            const lang = tag.hreflang || tag.lang || '';
            const href = tag.href || tag.url || '';

            // Validate language code
            if (lang !== X_DEFAULT && !VALID_LANG_RE.test(lang)) {
                invalidCodes.push({ page: pageUrl, lang, href });
            }

            declaredLangs.add(lang.toLowerCase());
            declaredUrls.push({ lang: lang.toLowerCase(), href });
        }

        // Check for self-referencing hreflang
        const hasSelfRef = declaredUrls.some((d) => normalizeUrl(d.href) === normalizeUrl(pageUrl));
        if (!hasSelfRef) {
            missingSelfRef.push(pageUrl);
        }

        // Track all declared hreflang URLs for return-link validation
        allHreflangUrls.set(normalizeUrl(pageUrl), {
            langs: declaredLangs,
            urls: declaredUrls,
        });
    }

    if (pagesWithHreflang.length === 0) {
        return insights;
    }

    // Check for missing return links (bidirectional requirement)
    const missingReturnLinks = [];
    for (const [sourceUrl, data] of allHreflangUrls) {
        for (const { lang, href } of data.urls) {
            const targetNorm = normalizeUrl(href);
            if (targetNorm === sourceUrl) {
                continue;
            } // self-ref
            const targetData = allHreflangUrls.get(targetNorm);
            if (!targetData) {
                // Target page not in our set — can't verify
                continue;
            }
            // Check if target page declares a return link to source
            const hasReturn = targetData.urls.some((t) => normalizeUrl(t.href) === sourceUrl);
            if (!hasReturn) {
                missingReturnLinks.push({
                    from: sourceUrl,
                    to: targetNorm,
                    lang,
                });
            }
        }
    }

    // Determine overall severity
    const partialCoverage =
        pagesWithHreflang.length > 0 &&
        pagesWithout.length > pagesWithHreflang.length * HREFLANG_THRESHOLDS.MIN_COVERAGE_RATIO;

    const hasErrors =
        invalidCodes.length > 0 || missingSelfRef.length > 0 || missingReturnLinks.length > 0;

    const severity = partialCoverage
        ? HREFLANG_SEVERITY.PARTIAL
        : hasErrors
            ? HREFLANG_SEVERITY.ERRORS
            : HREFLANG_SEVERITY.OK;

    if (!hasErrors && !partialCoverage) {
        return insights;
    }

    const issues = [];
    if (invalidCodes.length > 0) {
        issues.push(`${invalidCodes.length} invalid language codes`);
    }
    if (missingSelfRef.length > 0) {
        issues.push(`${missingSelfRef.length} pages missing self-referencing hreflang`);
    }
    if (missingReturnLinks.length > 0) {
        issues.push(`${missingReturnLinks.length} missing return links`);
    }
    if (partialCoverage) {
        issues.push(`Partial implementation: ${pagesWithHreflang.length}/${pages.length} pages`);
    }

    insights.push({
        type: 'hreflang',
        severity,
        title: `Hreflang issues: ${issues.join(', ')}`,
        description:
            `${pagesWithHreflang.length} of ${pages.length} pages have hreflang tags (${totalHreflangTags} total). ` +
            (issues.length > 0 ? `Issues found: ${issues.join('; ')}.` : 'No issues detected.'),
        data: {
            pagesWithHreflang: pagesWithHreflang.length,
            pagesWithout: pagesWithout.length,
            totalHreflangTags,
            invalidCodes: invalidCodes.slice(0, 10),
            missingSelfRef: missingSelfRef.slice(0, 10),
            missingReturnLinks: missingReturnLinks.slice(0, 10),
            partialCoverage,
        },
        suggestedAction:
            invalidCodes.length > 0
                ? 'Fix invalid hreflang language codes to use ISO 639-1 format (e.g., "en", "en-us", "fr-ca").'
                : missingSelfRef.length > 0
                    ? 'Add self-referencing hreflang tags to each page that declares hreflang alternates.'
                    : missingReturnLinks.length > 0
                        ? 'Ensure all hreflang relationships are bidirectional — each target page must link back to the source.'
                        : 'Extend hreflang tags to all pages with international content.',
        projectedImpact: invalidCodes.length + missingSelfRef.length + missingReturnLinks.length,
        agentAction: 'fix_hreflang',
    });

    return insights;
}

/**
 * Normalize a URL for comparison (strip trailing slash, lowercase host).
 * @param {string} url
 * @returns {string}
 */
function normalizeUrl(url) {
    try {
        const u = new URL(url);
        return (u.origin + u.pathname).replace(/\/+$/, '').toLowerCase();
    } catch {
        return (url || '').replace(/\/+$/, '').toLowerCase();
    }
}
