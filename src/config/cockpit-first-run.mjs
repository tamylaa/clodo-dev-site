/**
 * Cockpit First-Run Configuration
 * Centralizes first-run grouping for deferred Explore sections.
 */

export const EXPLORE_FIRST_RUN_DEFERRED_GROUPS = Object.freeze([
  {
    key: 'keywordDetail',
    sections: [
      'exploreKeywordSparklines',
      'exploreKeywordTable',
      'exploreTopicClusters',
      'explorePagePerformance',
      // Opportunity map requires enrichment — defer rather than show a noisy
      // "Analysis in progress" card when the module hasn't run yet.
      'exploreKeywordOpportunityMap',
    ],
  },
  {
    key: 'audienceBreakdown',
    sections: ['exploreDeviceBreakdown', 'exploreIntentDistribution', 'exploreGeoReach'],
  },
  {
    key: 'externalContext',
    sections: ['exploreCompetitorLeaderboard', 'exploreIndexing', 'exploreDomainAuthority'],
  },
]);
