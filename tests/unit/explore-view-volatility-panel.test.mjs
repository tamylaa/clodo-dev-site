import { describe, it, expect } from 'vitest';
import { buildExploreView } from '../../src/visualization/cockpit/components/explore-view.mjs';

function makeExploreData() {
  return {
    siteStats: {
      totalPages: 42,
      totalQueries: 120,
      trafficTrend: 4,
    },
    consolidatedData: {
      gsc: {
        queries: [],
      },
    },
    insightsEngine: { insights: [], summary: {}, confidenceSummary: {} },
    indexingResults: null,
    serpAnalysis: null,
    ownershipTrendline: {
      rollups: {
        daily: {
          groups: {
            geo: { delta: -0.015, samples: 30 },
            aeo: { delta: -0.08, samples: 20 },
            aio: { delta: -0.01, samples: 22 },
            pz: { delta: -0.02, samples: 18 },
          },
        },
        weekly: {
          groups: {
            geo: { delta: -0.02, samples: 10 },
            aeo: { delta: -0.07, samples: 8 },
            aio: { delta: -0.015, samples: 7 },
            pz: { delta: -0.025, samples: 6 },
          },
        },
        monthly: {
          groups: {
            geo: { delta: -0.01, samples: 3 },
            aeo: { delta: -0.06, samples: 3 },
            aio: { delta: -0.02, samples: 3 },
            pz: { delta: -0.03, samples: 3 },
          },
        },
      },
    },
    appState: {
      isFirstVisit: false,
      sections: {
        exploreStatsBar: 'render',
        exploreTrafficTrend: 'hidden',
        exploreKeywordSparklines: 'hidden',
        exploreKeywordTable: 'hidden',
        exploreKeywordOpportunityMap: 'hidden',
        exploreTopicClusters: 'hidden',
        exploreDeviceBreakdown: 'hidden',
        exploreGeoReach: 'hidden',
        exploreHealthDiagnostic: 'hidden',
        exploreIntentDistribution: 'hidden',
        exploreIndexing: 'hidden',
        exploreCompetitorLeaderboard: 'hidden',
        exploreDomainAuthority: 'hidden',
      },
    },
  };
}

describe('buildExploreView - ownership volatility panel', () => {
  it('renders volatility card with retention/churn summary when rollup deltas are present', () => {
    const html = buildExploreView(makeExploreData());

    expect(html).toContain('explore-ownership-volatility-card');
    expect(html).toContain('Ownership volatility panel');
    expect(html).toContain('Retention');
    expect(html).toContain('Churn');
    expect(html).toContain('AEO is currently the most unstable channel');
  });
});
