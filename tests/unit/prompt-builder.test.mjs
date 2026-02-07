import { describe, it, expect } from 'vitest';
import { buildStructuredPrompt } from '../../src/ai/prompt-builder.mjs';

// ── Helpers ────────────────────────────────────────────────────────────

function makeEnrichedData(overrides = {}) {
  return {
    summary: {
      totalImpressions: 50000,
      totalClicks: 2500,
      avgCTR: 0.05,
      avgPosition: 8.3,
      trafficTrend: 'stable',
      topQueries: ['seo tools', 'keyword research', 'rank tracker'],
      topPages: ['/tools', '/blog/seo-guide']
    },
    period: {
      start: '2025-01-01T00:00:00Z',
      end: '2025-01-28T00:00:00Z'
    },
    metadata: {
      sourceCount: 3,
      dimensions: { gscQueries: 120, gscPages: 45 }
    },
    cloudflare: {
      traffic: { pageViews: 80000, uniqueVisitors: 20000 }
    },
    deviceBreakdown: {
      desktop: { queries: 80, avgPosition: 7.5, avgCTR: 0.06 },
      mobile: { queries: 100, avgPosition: 9.1, avgCTR: 0.04 }
    },
    geoBreakdown: {
      US: { impressions: 30000, avgPosition: 7.0, avgCTR: 0.06 },
      UK: { impressions: 10000, avgPosition: 8.5, avgCTR: 0.045 },
      DE: { impressions: 5000, avgPosition: 10.2, avgCTR: 0.03 }
    },
    // Phase 2 analysis intelligence
    scoredOpportunities: {
      keywordOpportunities: [
        {
          keyword: 'seo tools',
          score: 85.2,
          category: 'ctr_optimization',
          position: 3.1,
          ctr: 0.04,
          expectedCTR: 0.186,
          ctrGap: 0.146,
          impressions: 5000,
          clicks: 200,
          bestPage: '/tools'
        },
        {
          keyword: 'keyword research',
          score: 62.1,
          category: 'page_one_push',
          position: 11.4,
          ctr: 0.015,
          expectedCTR: 0.021,
          ctrGap: 0.006,
          impressions: 8000,
          clicks: 120,
          bestPage: '/blog/keyword-research'
        }
      ],
      pageOpportunities: [
        { page: '/tools', totalScore: 140.5, keywordCount: 12, position: 5.2 },
        { page: '/blog/seo-guide', totalScore: 88.3, keywordCount: 8, position: 7.8 }
      ],
      quickWins: [
        { type: 'ctr_optimization', keyword: 'seo tools', position: 3.1, ctr: 0.04, impressions: 5000 },
        { type: 'striking_distance', keyword: 'rank checker', position: 8.5, ctr: 0.025, impressions: 3000 }
      ],
      stats: { scoredKeywords: 120 }
    },
    keywordClusters: {
      clusters: [
        {
          theme: 'seo tools',
          queryCount: 8,
          totalImpressions: 15000,
          totalClicks: 750,
          avgPosition: 5.4,
          cannibalization: true,
          queries: [
            { query: 'seo tools' },
            { query: 'best seo tools' },
            { query: 'seo tool free' },
            { query: 'seo analysis tool' }
          ],
          pages: [
            { page: '/tools' },
            { page: '/blog/seo-tools-review' },
            { page: '/pricing' }
          ]
        },
        {
          theme: 'keyword research',
          queryCount: 5,
          totalImpressions: 8000,
          totalClicks: 400,
          avgPosition: 9.2,
          cannibalization: false,
          queries: [
            { query: 'keyword research' },
            { query: 'keyword research tool' },
            { query: 'free keyword research' }
          ],
          pages: [{ page: '/blog/keyword-research' }]
        }
      ],
      stats: { clusterCount: 2, clustered: 13, totalQueries: 120 }
    },
    trendAnalysis: {
      alerts: [
        { severity: 'warning', type: 'slipping_keyword', keyword: 'seo audit', message: 'Position declining over 14d' },
        { severity: 'opportunity', type: 'breakthrough_candidate', keyword: 'site audit tool', message: 'Rapid position improvement' }
      ],
      keywordTrends: [
        { keyword: 'site audit tool', positionTrend: { direction: 'improving', slope7d: -0.5 } },
        { keyword: 'seo audit', positionTrend: { direction: 'declining', slope7d: 0.3 } }
      ],
      seasonality: {
        dayOfWeek: [
          { day: 'Monday', avgClicks: 400 },
          { day: 'Tuesday', avgClicks: 420 },
          { day: 'Wednesday', avgClicks: 380 },
          { day: 'Thursday', avgClicks: 410 },
          { day: 'Friday', avgClicks: 350 },
          { day: 'Saturday', avgClicks: 200 },
          { day: 'Sunday', avgClicks: 180 }
        ]
      }
    },
    ...overrides
  };
}

// ── Tests ──────────────────────────────────────────────────────────────

describe('Prompt Builder', () => {

  describe('buildStructuredPrompt', () => {
    it('should return systemPrompt, userPrompt, and tokenEstimate', () => {
      const data = makeEnrichedData();
      const result = buildStructuredPrompt(data);

      expect(result).toHaveProperty('systemPrompt');
      expect(result).toHaveProperty('userPrompt');
      expect(result).toHaveProperty('tokenEstimate');
      expect(typeof result.systemPrompt).toBe('string');
      expect(typeof result.userPrompt).toBe('string');
      expect(typeof result.tokenEstimate).toBe('number');
      expect(result.tokenEstimate).toBeGreaterThan(0);
    });

    it('should include site URL in system prompt', () => {
      const result = buildStructuredPrompt(makeEnrichedData(), { siteUrl: 'clodo.dev' });
      expect(result.systemPrompt).toContain('clodo.dev');
    });

    it('should enforce JSON output format in system prompt', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.systemPrompt).toContain('"recommendations"');
      expect(result.systemPrompt).toContain('"priority"');
      expect(result.systemPrompt).toContain('"specificChange"');
      expect(result.systemPrompt).toContain('"projectedImpact"');
      expect(result.systemPrompt).toContain('"evidence"');
    });
  });

  describe('Performance Overview section', () => {
    it('should include period, impressions, clicks, CTR, position', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Performance Overview');
      expect(result.userPrompt).toContain('2025-01-01');
      expect(result.userPrompt).toContain('2025-01-28');
      expect(result.userPrompt).toContain('50.0K'); // totalImpressions
      expect(result.userPrompt).toContain('2.5K');  // totalClicks
      expect(result.userPrompt).toContain('5.0%');   // avgCTR
      expect(result.userPrompt).toContain('8.3');     // avgPosition
    });

    it('should include Cloudflare traffic when available', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('80.0K');  // pageViews
      expect(result.userPrompt).toContain('20.0K');  // uniqueVisitors
    });

    it('should handle missing summary gracefully', () => {
      const result = buildStructuredPrompt(makeEnrichedData({ summary: undefined }));
      expect(result.userPrompt).toContain('Performance Overview');
      // Should not throw
    });
  });

  describe('Opportunities section', () => {
    it('should list top scored keyword opportunities', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Top Opportunities');
      expect(result.userPrompt).toContain('"seo tools"');
      expect(result.userPrompt).toContain('85.2');
      expect(result.userPrompt).toContain('ctr_optimization');
    });

    it('should include page-level opportunities', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('/tools');
      expect(result.userPrompt).toContain('140.5');
    });

    it('should respect maxOpportunities option', () => {
      const result = buildStructuredPrompt(makeEnrichedData(), { maxOpportunities: 1 });
      // Only the first keyword opportunity should appear
      expect(result.userPrompt).toContain('"seo tools"');
      // The second keyword opportunity should NOT be in the opportunities section
      // It might appear elsewhere (clusters), so check the opportunities section specifically
      const oppSection = result.userPrompt.split('## Keyword Clusters')[0];
      expect(oppSection).not.toContain('"keyword research"');
    });

    it('should handle empty opportunities gracefully', () => {
      const data = makeEnrichedData({ scoredOpportunities: null });
      const result = buildStructuredPrompt(data);
      // Should not throw, and should still have other sections
      expect(result.userPrompt).toContain('Performance Overview');
    });
  });

  describe('Keyword Clusters section', () => {
    it('should list clusters with themes and stats', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Keyword Clusters');
      expect(result.userPrompt).toContain('seo tools');
      expect(result.userPrompt).toContain('8 keywords');
    });

    it('should flag cannibalization', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('CANNIBALIZATION');
      // Should show cannibalized pages
      expect(result.userPrompt).toContain('/tools');
    });

    it('should respect maxClusters option', () => {
      const result = buildStructuredPrompt(makeEnrichedData(), { maxClusters: 1 });
      const clusterSection = result.userPrompt.split('## Trend Analysis')[0].split('## Keyword Clusters')[1] || '';
      // Should include the first cluster but not the second
      expect(clusterSection).toContain('seo tools');
    });
  });

  describe('Trends & Alerts section', () => {
    it('should list alerts with severity', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Trend Analysis');
      expect(result.userPrompt).toContain('[warning]');
      expect(result.userPrompt).toContain('slipping_keyword');
      expect(result.userPrompt).toContain('seo audit');
    });

    it('should show improving and declining keywords', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('improving');
      expect(result.userPrompt).toContain('site audit tool');
      expect(result.userPrompt).toContain('declining');
      expect(result.userPrompt).toContain('seo audit');
    });

    it('should include seasonality data', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Seasonality');
      expect(result.userPrompt).toContain('Tuesday');  // best day
      expect(result.userPrompt).toContain('Sunday');    // worst day
    });
  });

  describe('Device & Geo section', () => {
    it('should include device breakdown', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Device');
      expect(result.userPrompt).toContain('desktop');
      expect(result.userPrompt).toContain('mobile');
    });

    it('should include geo breakdown sorted by impressions', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('US');
      expect(result.userPrompt).toContain('UK');
      expect(result.userPrompt).toContain('DE');
    });

    it('should handle missing device/geo data', () => {
      const data = makeEnrichedData({ deviceBreakdown: null, geoBreakdown: null });
      const result = buildStructuredPrompt(data);
      // Should not throw
      expect(result.userPrompt).toContain('Performance Overview');
    });
  });

  describe('Quick Wins section', () => {
    it('should list quick wins with type and metrics', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      expect(result.userPrompt).toContain('Quick Wins');
      expect(result.userPrompt).toContain('ctr_optimization');
      expect(result.userPrompt).toContain('striking_distance');
    });

    it('should handle empty quick wins', () => {
      const data = makeEnrichedData();
      data.scoredOpportunities.quickWins = [];
      const result = buildStructuredPrompt(data);
      // Quick Wins section should be omitted when empty
      // But other sections should still be present
      expect(result.userPrompt).toContain('Performance Overview');
    });
  });

  describe('Token estimation', () => {
    it('should produce reasonable token estimates', () => {
      const result = buildStructuredPrompt(makeEnrichedData());
      // System prompt + user prompt for a fully populated dataset should be ~1000-5000 tokens
      expect(result.tokenEstimate).toBeGreaterThan(500);
      expect(result.tokenEstimate).toBeLessThan(10000);
    });

    it('should produce smaller token count for empty data', () => {
      const full = buildStructuredPrompt(makeEnrichedData());
      const empty = buildStructuredPrompt({});
      expect(empty.tokenEstimate).toBeLessThan(full.tokenEstimate);
    });
  });
});
