/**
 * Sitemap Auditor — shared fetch helpers for sitemap URL discovery and health checking.
 *
 * Used by both the scheduled pipeline (scheduled-handler.mjs) and the
 * user-triggered analysis path (dashboard-actions.mjs) so neither worker
 * owns these fetch primitives.
 *
 * @module extractors/sitemap-auditor
 */

import {
    SITEMAP_HEALTH_THRESHOLDS,
    SITEMAP_HEALTH_LIMITS,
} from '../config/analysis-constants.mjs';

const UA = 'Mozilla/5.0 (compatible; VisibilityAnalytics-Sitemap/1.0)';

/**
 * Fetch sitemap.xml and return up to `limit` same-host <loc> URLs.
 * Falls back gracefully on error (network, 404, malformed XML).
 *
 * @param {string} siteUrl - Base site URL (e.g. https://example.com)
 * @param {number} limit   - Max URLs to return
 * @returns {Promise<string[]>}
 */
export async function fetchSitemapUrls(siteUrl, limit) {
    const base = siteUrl.replace(/\/$/, '');
    const sitemapUrl = `${base}/sitemap.xml`;
    const controller = new AbortController();
    const timer = setTimeout(
        () => controller.abort(),
        SITEMAP_HEALTH_THRESHOLDS.HEAD_REQUEST_TIMEOUT_MS
    );
    try {
        const resp = await fetch(sitemapUrl, {
            headers: { 'User-Agent': UA },
            signal: controller.signal,
            redirect: 'follow',
        });
        clearTimeout(timer);
        if (!resp.ok) return [];
        const xml = await resp.text();
        const locMatches = xml.matchAll(/<loc[^>]*>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi);
        const urls = [];
        const baseHost = (() => {
            try {
                return new URL(base).hostname;
            } catch {
                return '';
            }
        })();
        for (const m of locMatches) {
            const u = m[1].trim();
            try {
                if (new URL(u).hostname === baseHost) {
                    urls.push(u);
                    if (urls.length >= Math.min(limit, SITEMAP_HEALTH_LIMITS.MAX_SITEMAP_PARSE)) break;
                }
            } catch {
                /* skip malformed */
            }
        }
        return urls;
    } catch {
        clearTimeout(timer);
        return [];
    }
}

/**
 * Fetch sitemap.xml and spot-check a sample of <loc> entries via HEAD requests.
 * Returns the raw health payload consumed by sitemap-health-detector.mjs.
 *
 * @param {string} siteUrl  - Base site URL
 * @param {number} [budget] - Max number of URLs to HEAD-check
 * @returns {Promise<{siteUrl:string, totalParsed:number, checked:Array, error?:string}>}
 */
export async function fetchSitemapHealth(
    siteUrl,
    budget = SITEMAP_HEALTH_THRESHOLDS.MAX_SPOT_CHECK_URLS
) {
    const base = siteUrl.replace(/\/$/, '');
    const sitemapUrl = `${base}/sitemap.xml`;
    const baseHost = (() => {
        try {
            return new URL(base).hostname;
        } catch {
            return '';
        }
    })();

    const controller = new AbortController();
    const timer = setTimeout(
        () => controller.abort(),
        SITEMAP_HEALTH_THRESHOLDS.HEAD_REQUEST_TIMEOUT_MS
    );
    let xml;
    try {
        const resp = await fetch(sitemapUrl, {
            headers: { 'User-Agent': UA },
            signal: controller.signal,
            redirect: 'follow',
        });
        clearTimeout(timer);
        if (!resp.ok) {
            return { siteUrl: base, error: `HTTP ${resp.status}`, checked: [], totalParsed: 0 };
        }
        xml = await resp.text();
    } catch (err) {
        clearTimeout(timer);
        return { siteUrl: base, error: err.message || 'fetch failed', checked: [], totalParsed: 0 };
    }

    // Parse <loc> entries
    const locMatches = Array.from(
        xml.matchAll(/<loc[^>]*>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi)
    );
    const allLocs = [];
    for (const m of locMatches) {
        const u = m[1].trim();
        try {
            if (new URL(u).hostname === baseHost) {
                allLocs.push(u);
                if (allLocs.length >= SITEMAP_HEALTH_LIMITS.MAX_SITEMAP_PARSE) break;
            }
        } catch {
            /* skip */
        }
    }

    // Sample: take first, last, and evenly-spaced entries for a representative cross-section
    const sample = _sampleArray(allLocs, budget);
    const checked = [];

    for (const loc of sample) {
        const headCtrl = new AbortController();
        const headTimer = setTimeout(
            () => headCtrl.abort(),
            SITEMAP_HEALTH_THRESHOLDS.HEAD_REQUEST_TIMEOUT_MS
        );
        try {
            const hr = await fetch(loc, {
                method: 'HEAD',
                headers: { 'User-Agent': UA },
                signal: headCtrl.signal,
                redirect: 'manual',
            });
            clearTimeout(headTimer);
            checked.push({
                loc,
                status: hr.status,
                redirectTo:
                    hr.status >= 300 && hr.status < 400 ? hr.headers.get('location') || null : null,
            });
        } catch {
            clearTimeout(headTimer);
            checked.push({ loc, status: 0, redirectTo: null });
        }
    }

    return { siteUrl: base, totalParsed: allLocs.length, checked };
}

/**
 * Return a representative sample from an array by picking the first item,
 * the last, and evenly-spaced indices in between.
 *
 * @template T
 * @param {T[]} arr
 * @param {number} n
 * @returns {T[]}
 */
function _sampleArray(arr, n) {
    if (arr.length <= n) return arr;
    const result = [arr[0]];
    const step = (arr.length - 1) / (n - 1);
    for (let i = 1; i < n - 1; i++) {
        result.push(arr[Math.round(i * step)]);
    }
    result.push(arr[arr.length - 1]);
    return result;
}
