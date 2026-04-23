import { describe, it, expect } from 'vitest';

import { buildExploreView } from '../../src/visualization/cockpit/components/explore-view.mjs';

function makeExploreData(overrides = {}) {
    return {
        kpiTrend: null,
        siteStats: { totalPages: 10, totalQueries: 5, trafficTrend: 0 },
        geoData: { rows: [] },
        health: {},
        sparklineData: {},
        consolidatedData: { gsc: { queries: [] } },
        intentAnalysis: {},
        pageData: { pages: [] },
        indexingResults: {},
        serpAnalysis: {},
        geoOpportunities: [],
        pageSpeed: {},
        keywordTrends: [],
        insightsEngine: { insights: [], summary: {}, confidenceSummary: {} },
        linkProspects: null,
        ownershipTrendline: null,
        meta: { siteDomain: 'example.com' },
        appState: { sections: {} },
        ...overrides,
    };
}

describe('buildExploreView first-visit states', () => {
    it('keeps high-signal empty cards visible and collapses low-signal modules into a roadmap', () => {
        const html = buildExploreView(makeExploreData({
            appState: {
                isFirstVisit: true,
                sections: {
                    exploreStatsBar: 'render',
                    exploreTrafficTrend: 'empty',
                    exploreKeywordSparklines: 'empty',
                    exploreKeywordTable: 'empty',
                    exploreKeywordOpportunityMap: 'empty',
                    exploreTopicClusters: 'empty',
                    exploreDeviceBreakdown: 'empty',
                    exploreGeoReach: 'render',
                    exploreHealthDiagnostic: 'hidden',
                    exploreIntentDistribution: 'empty',
                    exploreIndexing: 'empty',
                    exploreCompetitorLeaderboard: 'empty',
                    exploreDomainAuthority: 'empty',
                },
            },
        }));

        // Traffic trend empty card is visible inline (not in a deferred group)
        expect(html).toContain('Traffic trend is still filling in');
        // Opportunity map is now deferred to the roadmap card (keywordDetail group)
        // so the inline "Opportunity mapping needs a little history first" text is gone,
        // but the section is still surfaced via the roadmap.
        expect(html).not.toContain('Opportunity mapping needs a little history first');
        expect(html).toContain('What Unlocks Next');
        expect(html).toContain('Explore is intentionally slim on day 1');
        expect(html).toContain('Keyword detail');
        expect(html).toContain('Audience breakdown');
        expect(html).toContain('External context');
        expect(html).not.toContain('Topic clusters need more search data');
        expect(html).not.toContain('Device split is still syncing');
        expect(html).not.toContain('No keyword ranking data has been collected yet.');
    });

    it('omits jump links for hidden explore sections', () => {
        const html = buildExploreView(makeExploreData({
            appState: {
                sections: {
                    exploreStatsBar: 'render',
                    exploreTrafficTrend: 'hidden',
                    exploreKeywordSparklines: 'hidden',
                    exploreKeywordTable: 'hidden',
                    exploreTopicClusters: 'hidden',
                    explorePagePerformance: 'hidden',
                    exploreDeviceBreakdown: 'hidden',
                    exploreGeoReach: 'hidden',
                    exploreHealthDiagnostic: 'hidden',
                    exploreIntentDistribution: 'hidden',
                },
            },
        }));

        expect(html).not.toContain('href="#explore-traffic-trend-content"');
        expect(html).not.toContain('href="#explore-devices"');
        expect(html).not.toContain('href="#explore-geo"');
        expect(html).not.toContain('href="#explore-keywords"');
    });

    it('omits jump links for deferred first-visit sections', () => {
        const html = buildExploreView(makeExploreData({
            appState: {
                isFirstVisit: true,
                sections: {
                    exploreStatsBar: 'render',
                    exploreTrafficTrend: 'render',
                    exploreKeywordSparklines: 'empty',
                    exploreKeywordTable: 'empty',
                    exploreTopicClusters: 'empty',
                    explorePagePerformance: 'empty',
                    exploreDeviceBreakdown: 'empty',
                    exploreIntentDistribution: 'empty',
                    exploreGeoReach: 'render',
                    exploreHealthDiagnostic: 'hidden',
                },
            },
        }));

        expect(html).not.toContain('href="#explore-devices"');
        expect(html).not.toContain('href="#explore-intent"');
        expect(html).not.toContain('href="#explore-keywords"');
    });
});