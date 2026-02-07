/**
 * Tests for src/visualization/dashboard-renderer.mjs
 * Phase 4: Visualization Layer — dashboard HTML generation
 */
import { describe, it, expect } from 'vitest';
import { renderDashboard } from '../../src/visualization/dashboard-renderer.mjs';

// ── Test fixtures ─────────────────────────────────────────────────────────

function makeFullAnalyticsData() {
  return {
    consolidatedData: {
      timestamp: '2026-01-15T10:00:00Z',
      period: { start: '2025-12-18', end: '2026-01-15' },
      summary: { totalClicks: 500, totalImpressions: 10000, avgCTR: 0.05, avgPosition: 8.5, trafficTrend: 'increasing' },
      geoBreakdown: [
        { country: 'US', clicks: 200, impressions: 4000, avgCTR: 0.05, avgPosition: 7.0, queryCount: 20 },
        { country: 'DE', clicks: 30, impressions: 1500, avgCTR: 0.02, avgPosition: 15.0, queryCount: 8 },
      ],
      gsc: {
        queryDateSeries: [
          { query: 'test keyword', date: '2026-01-10', position: 6.0, clicks: 5, impressions: 30 },
          { query: 'test keyword', date: '2026-01-11', position: 5.5, clicks: 6, impressions: 32 },
        ],
      },
      metadata: { extractedAt: '2026-01-15T10:00:00Z', dataAgeInHours: 0, sourceCount: 3 }
    },
    opportunities: {
      keywordOpportunities: [
        { query: 'test keyword', position: 5.2, impressions: 800, clicks: 40, ctr: 0.05, expectedCTR: 0.12, ctrGap: 0.07, potentialClicks: 120, score: 85, category: 'ctr_optimization' },
      ],
      pageOpportunities: [
        { page: '/tools', position: 6.5, impressions: 1500, clicks: 120, ctr: 0.08, keywordCount: 8, opportunityScore: 92, potentialClicks: 200, categories: { ctr_optimization: 3 } },
      ],
      stats: { totalKeywords: 50, totalPages: 10, scoredKeywords: 1, scoredPages: 1, totalPotentialClicks: 320 }
    },
    trends: {
      keywordTrends: [
        { query: 'test keyword', currentPosition: 5.2, totalImpressions: 800, dataPoints: 28, position: { direction: 'improving', slope7d: -0.3, volatility: 1.2 }, clicks: { direction: 'growing', slope7d: 2 } },
      ],
      pageTrends: [
        { page: '/tools', totalClicks: 120, totalImpressions: 1500, dataPoints: 28, clicks: { direction: 'growing', slope7d: 3, recent7dAvg: 20, previous7dAvg: 15 }, impressions: { direction: 'growing', slope7d: 20 }, position: { direction: 'improving', slope7d: -0.2, volatility: 1.1 } },
      ],
      alerts: [
        { type: 'breakthrough_candidate', severity: 'opportunity', query: 'test keyword', message: 'Potential breakthrough', action: 'Focus efforts here' },
      ],
      stats: { analyzedKeywords: 50, analyzedPages: 10, alertCount: 1 }
    },
    clusters: {
      clusters: [
        { theme: 'test', seed: 'test keyword', queries: [{ query: 'test keyword', clicks: 40, impressions: 800 }], pages: [{ page: '/tools', clicks: 40, impressions: 800, queries: 1 }], devices: null, totalClicks: 40, totalImpressions: 800, avgPosition: 5.2, avgCTR: 0.05, queryCount: 1, cannibalizing: false },
      ],
      stats: { clusterCount: 1 }
    },
    aiResult: {
      recommendations: [
        { id: 'rec-1', priority: 'high', category: 'content_optimization', title: 'Optimize /tools', description: 'Update title', affectedPages: ['/tools'], affectedKeywords: ['test keyword'], specificChange: 'Add keyword', complexity: 'low', timeToImplement: '30min' },
        { id: 'rec-2', priority: 'medium', category: 'technical_seo', title: 'Fix CLS', description: 'Improve layout', affectedPages: ['/blog'], affectedKeywords: [], specificChange: 'Set dims', complexity: 'medium', timeToImplement: '2h' },
      ],
      model: 'claude-3-5-sonnet',
      provider: 'anthropic'
    },
    recommendationBatches: [
      {
        createdAt: new Date().toISOString(),
        recommendations: [
          { id: 'r1', title: 'Past rec 1', category: 'content_optimization', priority: 'high', status: 'completed' },
          { id: 'r2', title: 'Past rec 2', category: 'technical_seo', priority: 'medium', status: 'generated' },
        ]
      }
    ]
  };
}

describe('Dashboard Renderer', () => {
  describe('renderDashboard', () => {
    it('should return valid HTML with doctype', () => {
      const html = renderDashboard();
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('</html>');
    });

    it('should include Chart.js CDN script', () => {
      const html = renderDashboard();
      expect(html).toContain('chart.js');
      expect(html).toContain('<script');
    });

    it('should include dashboard header', () => {
      const html = renderDashboard();
      expect(html).toContain('SEO Analytics Dashboard');
    });

    it('should include KPI cards section', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Total Clicks');
      expect(html).toContain('Avg Position');
    });

    it('should include scatter plot section with SVG and canvas', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Keyword Opportunity Map');
      expect(html).toContain('scatterChart');
      expect(html).toContain('<svg');
    });

    it('should include sparklines section', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Keyword Trends');
    });

    it('should include alerts section', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Active Alerts');
      expect(html).toContain('Potential breakthrough');
    });

    it('should include geo performance section', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Geographic Performance');
    });

    it('should include page health section', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Page Health Overview');
    });

    it('should include timeline section', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Recommendation Timeline');
    });

    it('should include category and priority distribution sections', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Recommendation Categories');
      expect(html).toContain('Priority Breakdown');
    });

    it('should include tab switching for interactive/static views', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('Interactive');
      expect(html).toContain('Static');
      expect(html).toContain('data-tab');
    });

    it('should embed chart data as JSON for client-side interactivity', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('const chartData =');
    });

    it('should include noscript fallback', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('<noscript>');
    });

    it('should handle empty/null analytics data gracefully', () => {
      const html = renderDashboard({});
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('SEO Analytics Dashboard');
      // Should not throw, should render placeholders
    });

    it('should render with null analytics data', () => {
      const html = renderDashboard(null);
      expect(html).toContain('<!DOCTYPE html>');
    });

    it('should include responsive CSS', () => {
      const html = renderDashboard();
      expect(html).toContain('@media');
      expect(html).toContain('max-width: 768px');
    });

    it('should include refresh button', () => {
      const html = renderDashboard();
      expect(html).toContain('Refresh');
      expect(html).toContain('refresh-btn');
    });

    it('should include data period in footer', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('2025-12-18');
      expect(html).toContain('2026-01-15');
    });

    it('should render KPI values from real data', () => {
      const html = renderDashboard(makeFullAnalyticsData());
      expect(html).toContain('500');   // totalClicks
      expect(html).toContain('8.5');   // avgPosition
    });

    it('should XSS-escape HTML in data values', () => {
      const data = makeFullAnalyticsData();
      // Inject XSS into alert message which is rendered via escHtml
      data.trends.alerts[0].message = '<script>alert("xss")</script>';
      const html = renderDashboard(data);
      expect(html).not.toContain('<script>alert("xss")</script>');
      expect(html).toContain('&lt;script&gt;');
    });
  });
});
