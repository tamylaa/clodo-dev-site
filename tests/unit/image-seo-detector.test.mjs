import { describe, it, expect } from 'vitest';
import { detectImageSEOIssues } from '../../src/insights/image-seo-detector.mjs';

function makeConsolidated(pages, imageSearchQueries = []) {
    return {
        contentAnalysis: { pages },
        gsc: { imageSearchQueries },
    };
}

function makePage(url, totalImages, imagesWithAlt, imagesWithoutAlt, extras = {}) {
    const altPct = totalImages > 0 ? imagesWithAlt / totalImages : 1;
    return {
        url,
        elements: {
            url,
            totalImages,
            imagesWithAlt,
            imagesWithoutAlt,
            altCoveragePct: altPct,
            ...extras,
        },
    };
}

describe('detectImageSEOIssues', () => {
    it('returns empty when no pages', () => {
        expect(detectImageSEOIssues({}, {})).toEqual([]);
        expect(detectImageSEOIssues({ contentAnalysis: { pages: [] } })).toEqual([]);
    });

    it('returns empty when alt coverage is above threshold', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', 10, 9, 1),
            makePage('https://example.com/about', 5, 5, 0),
        ]);
        const result = detectImageSEOIssues(consolidated);
        expect(result).toEqual([]);
    });

    it('detects low alt coverage across pages', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', 10, 3, 7),  // 30% coverage — critical
            makePage('https://example.com/about', 20, 8, 12), // 40% coverage — critical
        ]);
        const result = detectImageSEOIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].type).toBe('image-seo');
        expect(result[0].data.totalWithoutAlt).toBe(19);
    });

    it('assigns critical severity when coverage below 50%', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', 20, 5, 15),  // 25% coverage
        ]);
        const result = detectImageSEOIssues(consolidated);
        expect(result[0].severity).toBe('high');
    });

    it('assigns medium severity when coverage between 50% and 80%', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', 10, 6, 4),   // 60%
            makePage('https://example.com/b', 10, 7, 3),  // 70%
        ]);
        const result = detectImageSEOIssues(consolidated);
        expect(result[0].severity).toBe('medium');
    });

    it('skips pages with very few images', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', 1, 0, 1),  // only 1 image, below MIN_IMAGES_PER_PAGE
        ]);
        const result = detectImageSEOIssues(consolidated);
        // Overall coverage still applies but page won't appear in critical/low lists
        // The overall alt pct is 0% which triggers insight
        expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it('includes image search opportunity when GSC data available', () => {
        const consolidated = makeConsolidated(
            [makePage('https://example.com/', 10, 10, 0)],
            [
                { query: 'logo design', impressions: 500, clicks: 20, position: 15 },
                { query: 'web mockup', impressions: 300, clicks: 10, position: 12 },
            ]
        );
        const result = detectImageSEOIssues(consolidated);
        const imageOpp = result.find((r) => r.title.includes('Image search opportunity'));
        expect(imageOpp).toBeDefined();
        expect(imageOpp.data.imageQueryCount).toBe(2);
        expect(imageOpp.data.totalImageImpressions).toBe(800);
    });

    it('does not emit image search insight below impression threshold', () => {
        const consolidated = makeConsolidated(
            [makePage('https://example.com/', 10, 10, 0)],
            [{ query: 'obscure image', impressions: 5, clicks: 0, position: 80 }]
        );
        const result = detectImageSEOIssues(consolidated);
        const imageOpp = result.find((r) => r.title.includes('Image search'));
        expect(imageOpp).toBeUndefined();
    });

    it('provides projected impact equal to images without alt', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', 20, 5, 15),
        ]);
        const result = detectImageSEOIssues(consolidated);
        expect(result[0].projectedImpact).toBe(15);
    });
});
