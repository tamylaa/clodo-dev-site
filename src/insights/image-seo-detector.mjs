/**
 * Image SEO Detector — Evaluates image optimization across analyzed pages.
 *
 * Detects:
 *   - Missing alt text (below threshold)
 *   - GSC image search opportunity (if image queries exist)
 *   - Pages with critically low alt coverage
 *
 * @module insights/image-seo-detector
 */

import {
    IMAGE_SEO_THRESHOLDS,
    IMAGE_SEO_SEVERITY,
    IMAGE_SEO_MIN_IMAGES_PER_PAGE,
    IMAGE_SEO_MIN_IMAGE_SEARCH_IMPRESSIONS,
} from '../config/analysis-constants.mjs';

/**
 * Detect image SEO issues from page-level content analysis data.
 *
 * @param {object} consolidatedData - Consolidated analytics data with pages array.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function detectImageSEOIssues(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];
    const imageSearchQueries = consolidatedData?.gsc?.imageSearchQueries || [];

    if (!pages.length) {
        return insights;
    }

    let totalImages = 0;
    let totalWithAlt = 0;
    let totalWithoutAlt = 0;
    const pagesWithLowAlt = [];
    const pagesWithCriticalAlt = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const pageImages = elms.totalImages || 0;
        const withAlt = elms.imagesWithAlt || 0;
        const withoutAlt = elms.imagesWithoutAlt || 0;
        const altPct = elms.altCoveragePct ?? (pageImages > 0 ? withAlt / pageImages : 1);

        totalImages += pageImages;
        totalWithAlt += withAlt;
        totalWithoutAlt += withoutAlt;

        if (pageImages < IMAGE_SEO_MIN_IMAGES_PER_PAGE) {
            continue;
        }

        if (altPct < IMAGE_SEO_THRESHOLDS.CRITICAL_ALT_COVERAGE_PCT) {
            pagesWithCriticalAlt.push({
                url: page.url || elms.url,
                totalImages: pageImages,
                withoutAlt,
                altPct: Math.round(altPct * 100),
            });
        } else if (altPct < IMAGE_SEO_THRESHOLDS.MIN_ALT_COVERAGE_PCT) {
            pagesWithLowAlt.push({
                url: page.url || elms.url,
                totalImages: pageImages,
                withoutAlt,
                altPct: Math.round(altPct * 100),
            });
        }
    }

    const overallAltPct = totalImages > 0 ? totalWithAlt / totalImages : 1;

    // Determine severity based on overall alt coverage thresholds
    const severity =
        overallAltPct < IMAGE_SEO_THRESHOLDS.CRITICAL_ALT_COVERAGE_PCT
            ? IMAGE_SEO_SEVERITY.CRITICAL
            : overallAltPct < IMAGE_SEO_THRESHOLDS.MIN_ALT_COVERAGE_PCT
                ? IMAGE_SEO_SEVERITY.BELOW_MIN
                : IMAGE_SEO_SEVERITY.OK;

    // Only emit insight if coverage is below threshold
    if (overallAltPct < IMAGE_SEO_THRESHOLDS.MIN_ALT_COVERAGE_PCT) {
        insights.push({
            type: 'image-seo',
            severity,
            title: `Image alt text coverage: ${Math.round(overallAltPct * 100)}% (target ${Math.round(IMAGE_SEO_THRESHOLDS.MIN_ALT_COVERAGE_PCT * 100)}%)`,
            description:
                `${totalWithoutAlt} of ${totalImages} images lack alt text (${Math.round(overallAltPct * 100)}% coverage). ` +
                `${pagesWithCriticalAlt.length} pages have critically low coverage (<${Math.round(IMAGE_SEO_THRESHOLDS.CRITICAL_ALT_COVERAGE_PCT * 100)}%), ` +
                `${pagesWithLowAlt.length} are below target.`,
            data: {
                totalImages,
                totalWithAlt,
                totalWithoutAlt,
                overallAltPct: Math.round(overallAltPct * 100) / 100,
                criticalPages: pagesWithCriticalAlt.slice(0, 5),
                lowPages: pagesWithLowAlt.slice(0, 5),
            },
            suggestedAction:
                'Add descriptive alt text to all images, prioritizing pages with critical coverage. Use keyword-rich, contextually accurate descriptions.',
            projectedImpact: totalWithoutAlt,
            agentAction: 'fix_image_alt_text',
        });
    }

    // Image search opportunity (from GSC image queries)
    if (imageSearchQueries.length > 0) {
        const totalImageImpressions = imageSearchQueries.reduce((s, q) => s + (q.impressions || 0), 0);
        const totalImageClicks = imageSearchQueries.reduce((s, q) => s + (q.clicks || 0), 0);

        if (totalImageImpressions >= IMAGE_SEO_MIN_IMAGE_SEARCH_IMPRESSIONS) {
            const avgPosition =
                imageSearchQueries.reduce((s, q) => s + (q.position || 0), 0) / imageSearchQueries.length;

            insights.push({
                type: 'image-seo',
                severity: avgPosition > 10 ? 'medium' : 'low',
                title: `Image search opportunity: ${imageSearchQueries.length} queries, ${totalImageImpressions.toLocaleString()} impressions`,
                description:
                    `Your site appears in Google Image search for ${imageSearchQueries.length} queries ` +
                    `with ${totalImageImpressions.toLocaleString()} impressions and ${totalImageClicks.toLocaleString()} clicks. ` +
                    `Average position: ${Math.round(avgPosition * 10) / 10}.`,
                data: {
                    imageQueryCount: imageSearchQueries.length,
                    totalImageImpressions,
                    totalImageClicks,
                    avgPosition: Math.round(avgPosition * 10) / 10,
                    topImageQueries: imageSearchQueries.slice(0, 10).map((q) => ({
                        query: q.query || q.keys?.[0],
                        impressions: q.impressions,
                        clicks: q.clicks,
                        position: Math.round((q.position || 0) * 10) / 10,
                    })),
                },
                suggestedAction:
                    'Optimize image file names, add structured image markup, use WebP format, and ensure images have descriptive alt text for top image queries.',
                projectedImpact: Math.round(totalImageImpressions * 0.03),
                agentAction: 'optimize_image_search',
            });
        }
    }

    return insights;
}
