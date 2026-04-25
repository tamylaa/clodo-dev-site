/**
 * Tests for src/visualization/shared/data-formatter.mjs
 * Phase 4: Visualization Layer — data transformation
 */
import { describe, it, expect } from 'vitest';
import {
  assignQuadrant,
  formatScatterPlotData,
  formatSparklineData,
  formatGeoHeatmapData,
  formatPageHealthCards,
  formatImpactTimeline,
  formatKPICards,
  formatDistributionData
} from '../../src/visualization/shared/data-formatter.mjs';

// ── Test fixtures ─────────────────────────────────────────────────────────

function makeOpportunities(overrides = {}) {
  return {
    keywordOpportunities: [
      { query: 'cloudflare workers', position: 5.2, impressions: 1500, clicks: 40, ctr: 0.05, expectedCTR: 0.12, ctrGap: 0.07, potentialClicks: 120, score: 85.5, category: 'ctr_optimization' },
      { query: 'seo tools', position: 12.3, impressions: 1200, clicks: 15, ctr: 0.0125, expectedCTR: 0.04, ctrGap: 0.0275, potentialClicks: 48, score: 62.0, category: 'striking_distance' },
      { query: 'web analytics', position: 2.1, impressions: 1300, clicks: 80, ctr: 0.16, expectedCTR: 0.18, ctrGap: 0.02, potentialClicks: 10, score: 40.0, category: 'content_gap' },
      { query: 'site speed', position: 25.0, impressions: 100, clicks: 2, ctr: 0.01, expectedCTR: 0.03, ctrGap: 0.02, potentialClicks: 6, score: 20.0, category: 'long_tail' },
    ],
    pageOpportunities: [
      { page: '/tools', position: 6.5, impressions: 1500, clicks: 120, ctr: 0.08, keywordCount: 8, opportunityScore: 92, potentialClicks: 200, categories: { ctr_optimization: 3, striking_distance: 2 } },
      { page: '/blog/seo-guide', position: 15.0, impressions: 600, clicks: 20, ctr: 0.033, keywordCount: 4, opportunityScore: 55, potentialClicks: 80, categories: { content_gap: 2 } },
    ],
    quickWins: [],
    stats: { totalKeywords: 50, totalPages: 10, scoredKeywords: 4, scoredPages: 2, totalPotentialClicks: 384 },
    ...overrides
  };
}

function makeTrends(overrides = {}) {
  return {
    keywordTrends: [
      { query: 'cloudflare workers', currentPosition: 5.2, totalImpressions: 800, dataPoints: 28, position: { direction: 'improving', slope7d: -0.3, slope14d: -0.2, slope28d: -0.15, volatility: 1.2 }, clicks: { direction: 'growing', slope7d: 2, slope14d: 1.5, recent7dAvg: 7, previous7dAvg: 5 } },
      { query: 'seo tools', currentPosition: 12.3, totalImpressions: 1200, dataPoints: 28, position: { direction: 'declining', slope7d: 0.5, slope14d: 0.3, slope28d: 0.2, volatility: 3.5 }, clicks: { direction: 'declining', slope7d: -1, slope14d: -0.5, recent7dAvg: 2, previous7dAvg: 4 } },
    ],
    pageTrends: [
      { page: '/tools', totalClicks: 120, totalImpressions: 1500, dataPoints: 28, clicks: { direction: 'growing', slope7d: 3, recent7dAvg: 20, previous7dAvg: 15 }, impressions: { direction: 'growing', slope7d: 20 }, position: { direction: 'improving', slope7d: -0.2, volatility: 1.1 } },
    ],
    alerts: [
      { type: 'breakthrough_candidate', severity: 'opportunity', query: 'cloudflare workers', currentPosition: 5.2, message: 'Breakthrough candidate', action: 'Focus on this keyword' },
      { type: 'slipping_keyword', severity: 'warning', query: 'seo tools', currentPosition: 12.3, message: 'Position declining', action: 'Investigate content quality' },
    ],
    seasonality: { dayOfWeekPattern: { Monday: 42, Tuesday: 38 }, peakDay: 'Monday', lowDay: 'Tuesday', peakToLowRatio: 1.1 },
    stats: { analyzedKeywords: 50, analyzedPages: 10, alertCount: 2 },
    ...overrides
  };
}

function makeConsolidated(overrides = {}) {
  return {
    timestamp: '2026-01-15T10:00:00Z',
    period: { start: '2025-12-18', end: '2026-01-15' },
    summary: { totalClicks: 500, totalImpressions: 10000, avgCTR: 0.05, avgPosition: 8.5, trafficTrend: 'increasing', topPerformingPages: ['/tools'], lowPerformingPages: ['/about'], topQueries: ['cloudflare workers'] },
    geoBreakdown: [
      { country: 'US', clicks: 200, impressions: 4000, avgCTR: 0.05, avgPosition: 7.0, queryCount: 20 },
      { country: 'GB', clicks: 80, impressions: 2000, avgCTR: 0.04, avgPosition: 9.0, queryCount: 12 },
      { country: 'DE', clicks: 30, impressions: 1500, avgCTR: 0.02, avgPosition: 15.0, queryCount: 8 },
    ],
    deviceBreakdown: [
      { device: 'DESKTOP', clicks: 350, impressions: 7000, avgCTR: 0.05, avgPosition: 8.0, queryCount: 40 },
      { device: 'MOBILE', clicks: 150, impressions: 3000, avgCTR: 0.05, avgPosition: 9.5, queryCount: 35 },
    ],
    dailyTrends: [],
    gsc: {
      queryDateSeries: [
        { query: 'cloudflare workers', date: '2026-01-10', position: 6.0, clicks: 5, impressions: 30 },
        { query: 'cloudflare workers', date: '2026-01-11', position: 5.5, clicks: 6, impressions: 32 },
        { query: 'cloudflare workers', date: '2026-01-12', position: 5.0, clicks: 7, impressions: 35 },
      ],
    },
    metadata: { extractedAt: '2026-01-15T10:00:00Z', dataAgeInHours: 0, sourceCount: 3 },
    ...overrides
  };
}

function makeClusters() {
  return {
    clusters: [
      { theme: 'cloudflare', seed: 'cloudflare workers', queries: [{ query: 'cloudflare workers', clicks: 40, impressions: 800, ctr: 0.05, position: 5.2 }], pages: [{ page: '/tools', clicks: 40, impressions: 800, queries: 1 }], devices: null, totalClicks: 40, totalImpressions: 800, avgPosition: 5.2, avgCTR: 0.05, queryCount: 1, cannibalizing: false },
    ],
    orphans: [],
    stats: { totalQueries: 1, clustered: 1, orphaned: 0, clusterCount: 1 }
  };
}

function makeAIResult() {
  return {
    recommendations: [
      { id: 'rec-1', priority: 'high', category: 'content_optimization', title: 'Optimize /tools title tag', description: 'Update the title tag', affectedPages: ['/tools'], affectedKeywords: ['cloudflare workers'], specificChange: 'Add primary keyword', projectedImpact: { metric: 'position', currentValue: 5.2, projectedValue: 3.0, confidence: 0.7 }, evidence: 'CTR gap data', complexity: 'low', timeToImplement: '30 minutes' },
      { id: 'rec-2', priority: 'medium', category: 'technical_seo', title: 'Fix mobile CLS issues', description: 'Improve CLS score', affectedPages: ['/blog/seo-guide'], affectedKeywords: ['seo tools'], specificChange: 'Set image dimensions', projectedImpact: null, evidence: 'Device breakdown', complexity: 'medium', timeToImplement: '2 hours' },
      { id: 'rec-3', priority: 'critical', category: 'cannibalization', title: 'Resolve keyword cannibalization', description: 'Two pages compete', affectedPages: ['/tools', '/about'], affectedKeywords: ['web analytics'], specificChange: 'Consolidate pages', projectedImpact: null, evidence: 'Cluster analysis', complexity: 'high', timeToImplement: '1 day' },
    ],
    model: 'claude-3-5-sonnet',
    provider: 'anthropic',
    generatedAt: '2026-01-15T10:30:00Z'
  };
}

// ── assignQuadrant ────────────────────────────────────────────────────────

describe('Data Formatter', () => {
  describe('assignQuadrant', () => {
    it('should assign HARVEST for top-3 high-impression keywords', () => {
      expect(assignQuadrant(2.5, 500, 100)).toBe('HARVEST');
    });

    it('should assign QUICK_WINS for positions 4-10 with high impressions', () => {
      expect(assignQuadrant(7, 500, 100)).toBe('QUICK_WINS');
    });

    it('should assign LONG_SHOTS for page 2+ with high impressions', () => {
      expect(assignQuadrant(15, 500, 100)).toBe('LONG_SHOTS');
    });

    it('should assign MAINTAIN for low impressions', () => {
      expect(assignQuadrant(5, 50, 100)).toBe('MAINTAIN');
    });
  });

  // ── formatScatterPlotData ─────────────────────────────────────────────

  describe('formatScatterPlotData', () => {
    it('should return empty points array when no opportunities', () => {
      const result = formatScatterPlotData(null);
      expect(result.points).toEqual([]);
      expect(result.quadrants).toBeDefined();
    });

    it('should map keyword opportunities to scatter points', () => {
      const result = formatScatterPlotData(makeOpportunities(), makeTrends());
      expect(result.points).toHaveLength(4);
    });

    it('should assign quadrants based on position and impressions', () => {
      const result = formatScatterPlotData(makeOpportunities());
      const quickWin = result.points.find(p => p.query === 'cloudflare workers');
      expect(quickWin.quadrant).toBe('QUICK_WINS');

      const harvest = result.points.find(p => p.query === 'web analytics');
      expect(harvest.quadrant).toBe('HARVEST');
    });

    it('should enrich with trend colors when trends provided', () => {
      const result = formatScatterPlotData(makeOpportunities(), makeTrends());
      const improving = result.points.find(p => p.query === 'cloudflare workers');
      expect(improving.trendColor).toBe('#22c55e'); // green for improving
      
      const declining = result.points.find(p => p.query === 'seo tools');
      expect(declining.trendColor).toBe('#ef4444'); // red for declining
    });

    it('should compute bounds from data range', () => {
      const result = formatScatterPlotData(makeOpportunities());
      expect(result.bounds.maxX).toBeGreaterThan(1200);
      expect(result.bounds.maxY).toBeGreaterThan(25);
    });

    it('should scale CTR gap to point size between 2-20', () => {
      const result = formatScatterPlotData(makeOpportunities());
      for (const point of result.points) {
        expect(point.size).toBeGreaterThanOrEqual(2);
        expect(point.size).toBeLessThanOrEqual(20);
      }
    });
  });

  // ── formatSparklineData ─────────────────────────────────────────────────

  describe('formatSparklineData', () => {
    it('should return empty sparklines when no trends', () => {
      expect(formatSparklineData(null, {}).sparklines).toEqual([]);
    });

    it('should create sparkline entries for each keyword trend', () => {
      const result = formatSparklineData(makeTrends(), makeConsolidated());
      expect(result.sparklines).toHaveLength(2);
    });

    it('should include direction and color for each sparkline', () => {
      const result = formatSparklineData(makeTrends(), makeConsolidated());
      expect(result.sparklines[0].direction).toBe('improving');
      expect(result.sparklines[0].color).toBe('#22c55e');
      expect(result.sparklines[1].direction).toBe('declining');
      expect(result.sparklines[1].color).toBe('#ef4444');
    });

    it('should extract position values from queryDateSeries', () => {
      const result = formatSparklineData(makeTrends(), makeConsolidated());
      const cfSparkline = result.sparklines.find(s => s.query === 'cloudflare workers');
      expect(cfSparkline.values).toEqual([6.0, 5.5, 5.0]);
      expect(cfSparkline.dates).toHaveLength(3);
    });

    it('should respect maxKeywords option', () => {
      const result = formatSparklineData(makeTrends(), makeConsolidated(), { maxKeywords: 1 });
      expect(result.sparklines).toHaveLength(1);
    });
  });

  // ── formatGeoHeatmapData ────────────────────────────────────────────────

  describe('formatGeoHeatmapData', () => {
    it('should return empty rows when no geo data', () => {
      const result = formatGeoHeatmapData({});
      expect(result.rows).toEqual([]);
      expect(result.stats.countries).toBe(0);
    });

    it('should format geo rows with opportunity gap', () => {
      const result = formatGeoHeatmapData(makeConsolidated());
      expect(result.rows).toHaveLength(3);
      expect(result.rows[0].country).toBe('US');
    });

    it('should compute global avg CTR', () => {
      const result = formatGeoHeatmapData(makeConsolidated());
      // Total: 310 clicks / 7500 impressions = ~0.0413
      expect(result.stats.globalAvgCTR).toBeCloseTo(310 / 7500, 4);
    });

    it('should assign intensity 0-1 based on gap ratio', () => {
      const result = formatGeoHeatmapData(makeConsolidated());
      for (const row of result.rows) {
        expect(row.intensity).toBeGreaterThanOrEqual(0);
        expect(row.intensity).toBeLessThanOrEqual(1);
      }
    });

    it('should color-code by opportunity gap (green < yellow < red)', () => {
      const result = formatGeoHeatmapData(makeConsolidated());
      // DE has lowest CTR → largest gap → should be red/yellow
      const de = result.rows.find(r => r.country === 'DE');
      expect(de.color).not.toBe('#22c55e'); // Not green
    });
  });

  // ── formatPageHealthCards ───────────────────────────────────────────────

  describe('formatPageHealthCards', () => {
    it('should return empty pages when no opportunities', () => {
      expect(formatPageHealthCards(null, null, null, {}).pages).toEqual([]);
    });

    it('should create health cards for each page', () => {
      const result = formatPageHealthCards(makeOpportunities(), makeTrends(), makeClusters(), makeConsolidated());
      expect(result.pages).toHaveLength(2);
    });

    it('should compute health level based on position and trends', () => {
      const result = formatPageHealthCards(makeOpportunities(), makeTrends(), makeClusters(), makeConsolidated());
      const tools = result.pages.find(p => p.page === '/tools');
      // Good position (6.5 < 10), improving trend → should be 'good'
      expect(tools.health.level).toBe('good');
    });

    it('should include metrics for each page card', () => {
      const result = formatPageHealthCards(makeOpportunities(), makeTrends(), makeClusters(), makeConsolidated());
      const tools = result.pages[0];
      expect(tools.metrics.position).toBe(6.5);
      expect(tools.metrics.clicks).toBe(120);
      expect(tools.metrics.keywordCount).toBe(8);
    });

    it('should include trend directions', () => {
      const result = formatPageHealthCards(makeOpportunities(), makeTrends(), makeClusters(), makeConsolidated());
      const tools = result.pages.find(p => p.page === '/tools');
      expect(tools.positionTrend).toBe('improving');
      expect(tools.clicksTrend).toBe('growing');
    });

    it('should respect maxPages option', () => {
      const result = formatPageHealthCards(makeOpportunities(), makeTrends(), makeClusters(), makeConsolidated(), { maxPages: 1 });
      expect(result.pages).toHaveLength(1);
    });
  });

  // ── formatImpactTimeline ────────────────────────────────────────────────

  describe('formatImpactTimeline', () => {
    it('should return empty entries when no batches', () => {
      const result = formatImpactTimeline([]);
      expect(result.entries).toEqual([]);
      expect(result.stats.total).toBe(0);
    });

    it('should extract entries from recommendation batches', () => {
      const batches = [
        { createdAt: new Date().toISOString(), recommendations: [
          { id: 'r1', title: 'Fix title', category: 'content_optimization', priority: 'high', status: 'completed' },
          { id: 'r2', title: 'Add schema', category: 'technical_seo', priority: 'medium', status: 'generated' },
        ]}
      ];
      const result = formatImpactTimeline(batches);
      expect(result.entries).toHaveLength(2);
      expect(result.stats.completed).toBe(1);
    });

    it('should assign priority colors', () => {
      const batches = [
        { createdAt: new Date().toISOString(), recommendations: [
          { id: 'r1', priority: 'critical' },
          { id: 'r2', priority: 'high' },
          { id: 'r3', priority: 'low' },
        ]}
      ];
      const result = formatImpactTimeline(batches);
      expect(result.entries.find(e => e.id === 'r1').priorityColor).toBe('#ef4444');
      expect(result.entries.find(e => e.id === 'r2').priorityColor).toBe('#f59e0b');
      expect(result.entries.find(e => e.id === 'r3').priorityColor).toBe('#6b7280');
    });

    it('should filter out entries older than daysBack', () => {
      const oldDate = new Date(Date.now() - 120 * 86400000).toISOString(); // 120 days ago
      const batches = [
        { createdAt: oldDate, recommendations: [{ id: 'old', title: 'Old rec' }] },
        { createdAt: new Date().toISOString(), recommendations: [{ id: 'new', title: 'New rec' }] },
      ];
      const result = formatImpactTimeline(batches, { daysBack: 90 });
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].id).toBe('new');
    });

    it('should respect maxEntries option', () => {
      const recs = Array.from({ length: 50 }, (_, i) => ({ id: `r${i}`, title: `Rec ${i}` }));
      const batches = [{ createdAt: new Date().toISOString(), recommendations: recs }];
      const result = formatImpactTimeline(batches, { maxEntries: 10 });
      expect(result.entries).toHaveLength(10);
      expect(result.stats.total).toBe(50);
    });
  });

  // ── formatKPICards ──────────────────────────────────────────────────────

  describe('formatKPICards', () => {
    it('should generate KPI cards from consolidated data', () => {
      const result = formatKPICards(makeConsolidated(), makeOpportunities(), makeTrends());
      expect(result.kpis.length).toBeGreaterThanOrEqual(6);
    });

    it('should include total clicks with traffic trend', () => {
      const result = formatKPICards(makeConsolidated(), makeOpportunities(), makeTrends());
      const clicks = result.kpis.find(k => k.label === 'Total Clicks');
      expect(clicks.value).toBe(500);
      expect(clicks.trend).toBe('increasing');
    });

    it('should include potential clicks from opportunities', () => {
      const result = formatKPICards(makeConsolidated(), makeOpportunities(), makeTrends());
      const potential = result.kpis.find(k => k.label === 'Potential Clicks');
      expect(potential.value).toBe(384);
    });

    it('should include recommendation count when AI result provided', () => {
      const result = formatKPICards(makeConsolidated(), makeOpportunities(), makeTrends(), makeAIResult());
      const recs = result.kpis.find(k => k.label === 'Recommendations');
      expect(recs.value).toBe(3);
    });

    it('should include active alerts count', () => {
      const result = formatKPICards(makeConsolidated(), makeOpportunities(), makeTrends());
      const alerts = result.kpis.find(k => k.label === 'Active Alerts');
      expect(alerts.value).toBe(2);
    });
  });

  // ── formatDistributionData ──────────────────────────────────────────────

  describe('formatDistributionData', () => {
    it('should return empty arrays when no recommendations', () => {
      const result = formatDistributionData([]);
      expect(result.categories).toEqual([]);
      expect(result.priorities).toEqual([]);
    });

    it('should count categories from recommendations', () => {
      const result = formatDistributionData(makeAIResult().recommendations);
      expect(result.categories).toHaveLength(3); // content_optimization, technical_seo, cannibalization
      
      const contentOpt = result.categories.find(c => c.rawName === 'content_optimization');
      expect(contentOpt.count).toBe(1);
    });

    it('should count priorities in correct order', () => {
      const result = formatDistributionData(makeAIResult().recommendations);
      // critical, high, medium
      expect(result.priorities[0].name).toBe('critical');
      expect(result.priorities[1].name).toBe('high');
      expect(result.priorities[2].name).toBe('medium');
    });

    it('should assign colors to categories', () => {
      const result = formatDistributionData(makeAIResult().recommendations);
      for (const cat of result.categories) {
        expect(cat.color).toMatch(/^#[0-9a-f]{6}$/i);
      }
    });

    it('should format category names with spaces', () => {
      const result = formatDistributionData(makeAIResult().recommendations);
      const contentOpt = result.categories.find(c => c.rawName === 'content_optimization');
      expect(contentOpt.name).toBe('content optimization');
    });
  });
});
