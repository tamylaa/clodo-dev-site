import { describe, it, expect } from 'vitest';
import { detectSerpOwnershipDepth } from '../../src/insights/serp-ownership-detector.mjs';

function makeConsolidated(overrides = {}) {
    return {
        queries: overrides.queries || [],
        gsc: {
            queries: overrides.queries || [],
            pages: [],
        },
        searchAppearances: overrides.searchAppearances || [],
        gscSummary: overrides.gscSummary || { totalImpressions: 0, totalClicks: 0 },
        ...overrides,
    };
}

describe('serp-ownership-detector', () => {
    it('returns no insights when query sample is too small', () => {
        const data = makeConsolidated({
            queries: [
                { query: 'one', impressions: 40, clicks: 2, position: 7 },
                { query: 'two', impressions: 35, clicks: 1, position: 9 },
            ],
        });

        const result = detectSerpOwnershipDepth(data);
        expect(result).toEqual([]);
    });

    it('surfaces weak ownership and position-zero opportunities', () => {
        const queries = [
            { query: 'what is technical seo', impressions: 300, clicks: 9, position: 4.2 },
            { query: 'how to fix crawl errors', impressions: 280, clicks: 6, position: 5.1 },
            { query: 'why pages are not indexed', impressions: 240, clicks: 5, position: 6.3 },
            { query: 'best seo audit checklist', impressions: 220, clicks: 4, position: 7.2 },
            { query: 'seo audit pricing', impressions: 210, clicks: 3, position: 8.1 },
            { query: 'compare seo tools', impressions: 180, clicks: 2, position: 9.0 },
            { query: 'video seo tutorial', impressions: 160, clicks: 2, position: 6.8 },
            { query: 'how do canonical tags work', impressions: 200, clicks: 4, position: 4.9 },
            { query: 'where to find sitemap', impressions: 150, clicks: 2, position: 7.0 },
        ];

        const data = makeConsolidated({ queries, searchAppearances: [] });
        const result = detectSerpOwnershipDepth(data);

        const titles = result.map(i => i.title);
        expect(result.length).toBeGreaterThan(0);
        expect(titles.some(t => t.includes('SERP ownership score'))).toBe(true);
        expect(titles.some(t => t.includes('position-zero opportunities'))).toBe(true);

        for (const insight of result) {
            expect(insight.type).toBe('search-appearance');
            expect(insight.projectedImpact).toBeGreaterThanOrEqual(0);
        }
    });

    it('does not flag missing FAQ surface when FAQ search appearance already exists', () => {
        const queries = [
            { query: 'what is seo visibility', impressions: 220, clicks: 10, position: 3.8 },
            { query: 'how to improve ctr', impressions: 210, clicks: 8, position: 4.5 },
            { query: 'why rankings drop suddenly', impressions: 200, clicks: 7, position: 5.1 },
            { query: 'best seo monitoring tools', impressions: 190, clicks: 5, position: 6.2 },
            { query: 'seo audit cost', impressions: 180, clicks: 4, position: 7.0 },
            { query: 'compare seo dashboards', impressions: 170, clicks: 4, position: 7.4 },
            { query: 'video seo walkthrough', impressions: 160, clicks: 3, position: 6.6 },
            { query: 'how do redirects work', impressions: 150, clicks: 3, position: 5.6 },
        ];

        const data = makeConsolidated({
            queries,
            searchAppearances: [
                { searchAppearance: 'FAQ_PAGE', impressions: 900, clicks: 35 },
            ],
        });

        const result = detectSerpOwnershipDepth(data);
        const missingSurfaceInsight = result.find(i => i.title.includes('answer-surface formats'));

        if (missingSurfaceInsight) {
            const missingSurfaces = missingSurfaceInsight.data?.missingSurfaces || [];
            expect(missingSurfaces.some(s => s.surface === 'FAQ')).toBe(false);
        } else {
            expect(missingSurfaceInsight).toBeUndefined();
        }
    });
});
