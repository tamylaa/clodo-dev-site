import { describe, it, expect } from 'vitest';

import { buildExploreView } from '../../src/visualization/cockpit/components/explore-view.mjs';
import { getExploreChartsCode } from '../../src/visualization/cockpit/modules/explore-charts.mjs';

function makeExploreData(overrides = {}) {
    return {
        kpiTrend: {
            hasData: true,
            days: [
                { date: '2026-04-01', clicks: 10, impressions: 100 },
                { date: '2026-04-02', clicks: 12, impressions: 120 },
                { date: '2026-04-03', clicks: 9, impressions: 110 },
            ],
        },
        siteStats: { totalPages: 3, totalQueries: 5, trafficTrend: 0 },
        geoData: { rows: [] },
        health: {},
        sparklineData: {},
        consolidatedData: { gsc: { queries: [] } },
        intentAnalysis: {},
        topicClusters: [
            {
                phrase: 'seo tips',
                keywordCount: 6,
                avgPosition: 11.2,
                totalImpressions: 1200,
                totalClicks: 44,
                avgCTR: 3.7,
                dominantIntent: 'informational',
                keywords: [{ query: 'seo tips' }, { query: 'seo checklist' }, { query: 'seo guide' }],
                pages: [{ url: 'https://example.com/blog/seo-tips', count: 3, position: 11.2 }],
            },
        ],
        pageData: {
            pages: [
                {
                    page: 'https://example.com/blog/seo-tips',
                    health: 'yellow',
                    metrics: { position: 11.2, impressions: 1200, clicks: 44, ctr: 3.7, keywordCount: 6 },
                    positionTrend: 'improving',
                    clicksTrend: 'stable',
                    volatility: 1,
                    keywords: [{ query: 'seo tips' }],
                    devices: [{ device: 'mobile' }],
                },
            ],
        },
        indexingResults: {},
        serpAnalysis: {},
        geoOpportunities: [],
        pageSpeed: {},
        keywordTrends: [],
        insightsEngine: { insights: [], summary: {}, confidenceSummary: {} },
        linkProspects: null,
        ownershipTrendline: null,
        meta: { siteDomain: 'example.com' },
        appState: {
            sections: {
                exploreStatsBar: 'render',
                exploreTrafficTrend: 'render',
                exploreKeywordTable: 'render',
                exploreTopicClusters: 'render',
                explorePagePerformance: 'render',
            },
        },
        ...overrides,
    };
}

describe('Explore delegated actions', () => {
    it('renders delegated section nav, cluster actions, and page dashboard controls', () => {
        const html = buildExploreView(makeExploreData());

        expect(html).toContain('data-action="callFn" data-fn="scrollToExploreSection"');
        expect(html).toContain('data-input-action="callFn" data-fn="filterExplorePages"');
        expect(html).toContain('data-change-action="callFn" data-fn="sortExplorePages"');
        expect(html).toContain('data-action="callFn" data-fn="openPageDetail"');
        expect(html).toContain('data-action="noop" data-stop-prop="true"');
    });

    it('exposes explore-scoped helpers and delegated keyword modal action in the charts module', () => {
        const code = getExploreChartsCode();

        expect(code).toContain('window.scrollToExploreSection = function(sectionId)');
        expect(code).toContain('window.filterExplorePages = function(text)');
        expect(code).toContain('window.sortExplorePages = function(sortMode)');
        expect(code).toContain('data-action="callFn" data-fn="switchView" data-arg1="action" data-arg2="task-1"');
    });
});