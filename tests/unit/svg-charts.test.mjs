/**
 * Tests for src/visualization/shared/svg-charts.mjs
 * Phase 4: Visualization Layer — SVG chart generation
 */
import { describe, it, expect } from 'vitest';
import {
  renderScatterPlot,
  renderSparklines,
  renderGeoHeatmap,
  renderPageHealthCards,
  renderImpactTimeline,
  renderDonutChart,
  renderBarChart,
  renderKPIStrip
} from '../../src/visualization/shared/svg-charts.mjs';

// ── Helpers ───────────────────────────────────────────────────────────────

function isSVG(str) {
  return typeof str === 'string' && str.startsWith('<svg') && str.endsWith('</svg>');
}

function countOccurrences(str, substr) {
  return (str.match(new RegExp(substr, 'g')) || []).length;
}

// ── Scatter Plot ──────────────────────────────────────────────────────────

describe('SVG Charts', () => {
  describe('renderScatterPlot', () => {
    const scatterData = {
      points: [
        { query: 'cloudflare workers', x: 800, y: 5.2, size: 8, quadrant: 'QUICK_WINS', quadrantColor: '#22c55e', trendColor: '#22c55e', trend: 'improving', category: 'ctr_optimization', score: 85, ctrGap: 0.07, potentialClicks: 120 },
        { query: 'seo tools', x: 1200, y: 12.3, size: 5, quadrant: 'LONG_SHOTS', quadrantColor: '#f59e0b', trendColor: '#ef4444', trend: 'declining', category: 'striking_distance', score: 62, ctrGap: 0.03, potentialClicks: 48 },
      ],
      quadrants: {
        QUICK_WINS: { label: 'Quick Wins', color: '#22c55e' },
        HARVEST: { label: 'Harvest', color: '#3b82f6' },
        LONG_SHOTS: { label: 'Long Shots', color: '#f59e0b' },
        MAINTAIN: { label: 'Maintain', color: '#6b7280' }
      },
      bounds: { minX: 0, maxX: 1400, minY: 0, maxY: 30 }
    };

    it('should return valid SVG markup', () => {
      const svg = renderScatterPlot(scatterData);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include title text', () => {
      const svg = renderScatterPlot(scatterData, { title: 'Test Scatter' });
      expect(svg).toContain('Test Scatter');
    });

    it('should render circle elements for each data point', () => {
      const svg = renderScatterPlot(scatterData);
      expect(countOccurrences(svg, '<circle')).toBe(2);
    });

    it('should include quadrant labels', () => {
      const svg = renderScatterPlot(scatterData);
      expect(svg).toContain('Quick Wins');
      expect(svg).toContain('Harvest');
      expect(svg).toContain('Long Shots');
      expect(svg).toContain('Maintain');
    });

    it('should include axis labels', () => {
      const svg = renderScatterPlot(scatterData);
      expect(svg).toContain('Impressions');
      expect(svg).toContain('Position');
    });

    it('should handle empty data gracefully', () => {
      const svg = renderScatterPlot({ points: [], bounds: {}, quadrants: {} });
      expect(isSVG(svg)).toBe(true);
    });

    it('should respect width/height options', () => {
      const svg = renderScatterPlot(scatterData, { width: 800, height: 500 });
      expect(svg).toContain('width="800"');
      expect(svg).toContain('height="500"');
    });

    it('should include tooltip titles with query info', () => {
      const svg = renderScatterPlot(scatterData);
      expect(svg).toContain('cloudflare workers');
      expect(svg).toContain('seo tools');
    });
  });

  // ── Sparklines ──────────────────────────────────────────────────────────

  describe('renderSparklines', () => {
    const sparklineData = {
      sparklines: [
        { query: 'cloudflare workers', direction: 'improving', color: '#22c55e', currentPosition: 5.2, totalImpressions: 800, volatility: 1.2, values: [6.0, 5.5, 5.0, 4.8], dates: ['2026-01-10', '2026-01-11', '2026-01-12', '2026-01-13'], slope7d: -0.3 },
        { query: 'seo tools', direction: 'declining', color: '#ef4444', currentPosition: 12.3, totalImpressions: 1200, volatility: 3.5, values: [10.0, 11.0, 12.0, 12.3], dates: ['2026-01-10', '2026-01-11', '2026-01-12', '2026-01-13'], slope7d: 0.5 },
      ]
    };

    it('should return valid SVG markup', () => {
      const svg = renderSparklines(sparklineData);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include section title', () => {
      const svg = renderSparklines(sparklineData);
      expect(svg).toContain('Keyword Position Trends');
    });

    it('should render polyline elements for sparklines', () => {
      const svg = renderSparklines(sparklineData);
      expect(countOccurrences(svg, '<polyline')).toBe(2);
    });

    it('should include query labels', () => {
      const svg = renderSparklines(sparklineData);
      expect(svg).toContain('cloudflare workers');
      expect(svg).toContain('seo tools');
    });

    it('should include direction arrows', () => {
      const svg = renderSparklines(sparklineData);
      expect(svg).toContain('↑'); // improving
      expect(svg).toContain('↓'); // declining
    });

    it('should handle empty sparklines', () => {
      const svg = renderSparklines({ sparklines: [] });
      expect(isSVG(svg)).toBe(true);
    });

    it('should respect maxRows option', () => {
      const svg = renderSparklines(sparklineData, { maxRows: 1 });
      expect(countOccurrences(svg, '<polyline')).toBe(1);
    });
  });

  // ── Geo Heatmap ─────────────────────────────────────────────────────────

  describe('renderGeoHeatmap', () => {
    const geoData = {
      rows: [
        { country: 'US', clicks: 200, impressions: 4000, avgPosition: 7.0, avgCTR: 0.05, queryCount: 20, opportunityGap: 0.01, intensity: 0.2, color: '#22c55e' },
        { country: 'DE', clicks: 30, impressions: 1500, avgPosition: 15.0, avgCTR: 0.02, queryCount: 8, opportunityGap: 0.03, intensity: 0.7, color: '#ef4444' },
      ],
      stats: { countries: 2, topCountry: 'US', globalAvgCTR: 0.04 }
    };

    it('should return valid SVG markup', () => {
      const svg = renderGeoHeatmap(geoData);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include title', () => {
      const svg = renderGeoHeatmap(geoData);
      expect(svg).toContain('Geographic Performance');
    });

    it('should render rows for each country', () => {
      const svg = renderGeoHeatmap(geoData);
      expect(svg).toContain('US');
      expect(svg).toContain('DE');
    });

    it('should include column headers', () => {
      const svg = renderGeoHeatmap(geoData);
      expect(svg).toContain('Country');
      expect(svg).toContain('Clicks');
      expect(svg).toContain('CTR');
    });

    it('should handle empty data', () => {
      const svg = renderGeoHeatmap({ rows: [], stats: {} });
      expect(isSVG(svg)).toBe(true);
    });
  });

  // ── Page Health Cards ───────────────────────────────────────────────────

  describe('renderPageHealthCards', () => {
    const pageData = {
      pages: [
        { page: '/tools', health: { level: 'good', color: '#22c55e', label: 'Healthy' }, metrics: { position: 6.5, impressions: 1500, clicks: 120, ctr: 0.08, keywordCount: 8, opportunityScore: 92, potentialClicks: 200 }, categories: {}, positionTrend: 'improving', clicksTrend: 'growing', volatility: 1.1, keywords: [], devices: [] },
        { page: '/blog/seo-guide', health: { level: 'warning', color: '#f59e0b', label: 'Needs Attention' }, metrics: { position: 15.0, impressions: 600, clicks: 20, ctr: 0.033, keywordCount: 4, opportunityScore: 55, potentialClicks: 80 }, categories: {}, positionTrend: 'stable', clicksTrend: 'stable', volatility: 2.0, keywords: [], devices: [] },
      ]
    };

    it('should return valid SVG markup', () => {
      const svg = renderPageHealthCards(pageData);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include section title', () => {
      const svg = renderPageHealthCards(pageData);
      expect(svg).toContain('Page Health Overview');
    });

    it('should render a card for each page', () => {
      const svg = renderPageHealthCards(pageData);
      expect(svg).toContain('/tools');
      expect(svg).toContain('/blog/seo-guide');
    });

    it('should include health badges', () => {
      const svg = renderPageHealthCards(pageData);
      expect(svg).toContain('Healthy');
      expect(svg).toContain('Needs Attention');
    });

    it('should include metric labels and values', () => {
      const svg = renderPageHealthCards(pageData);
      expect(svg).toContain('Pos');
      expect(svg).toContain('Clicks');
      expect(svg).toContain('Keywords');
    });

    it('should handle empty pages', () => {
      const svg = renderPageHealthCards({ pages: [] });
      expect(isSVG(svg)).toBe(true);
    });
  });

  // ── Impact Timeline ─────────────────────────────────────────────────────

  describe('renderImpactTimeline', () => {
    const timelineData = {
      entries: [
        { id: 'r1', date: '2026-01-15T10:00:00Z', title: 'Optimize title tags', category: 'content_optimization', priority: 'high', priorityColor: '#f59e0b', status: 'completed', statusIcon: '✅', affectedPages: ['/tools'], impact: '+2.3 positions', completedAt: '2026-01-20', complexity: 'low' },
        { id: 'r2', date: '2026-01-10T10:00:00Z', title: 'Fix mobile CLS', category: 'technical_seo', priority: 'medium', priorityColor: '#3b82f6', status: 'generated', statusIcon: '📋', affectedPages: [], impact: null, completedAt: null, complexity: 'medium' },
      ],
      stats: { total: 2, acted: 1, completed: 1, withImpact: 1 }
    };

    it('should return valid SVG markup', () => {
      const svg = renderImpactTimeline(timelineData);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include title and stats', () => {
      const svg = renderImpactTimeline(timelineData);
      expect(svg).toContain('Recommendation Timeline');
      expect(svg).toContain('2 total');
    });

    it('should render timeline entries', () => {
      const svg = renderImpactTimeline(timelineData);
      expect(svg).toContain('Optimize title tags');
      expect(svg).toContain('Fix mobile CLS');
    });

    it('should show impact for entries that have it', () => {
      const svg = renderImpactTimeline(timelineData);
      expect(svg).toContain('+2.3 positions');
    });

    it('should include timeline line element', () => {
      const svg = renderImpactTimeline(timelineData);
      expect(svg).toContain('<line');
    });

    it('should handle empty timeline', () => {
      const svg = renderImpactTimeline({ entries: [], stats: {} });
      expect(isSVG(svg)).toBe(true);
    });
  });

  // ── Donut Chart ─────────────────────────────────────────────────────────

  describe('renderDonutChart', () => {
    const data = [
      { name: 'Content', count: 5, color: '#3b82f6' },
      { name: 'Technical', count: 3, color: '#ef4444' },
      { name: 'Other', count: 2, color: '#6b7280' },
    ];

    it('should return valid SVG markup', () => {
      const svg = renderDonutChart(data);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include title when provided', () => {
      const svg = renderDonutChart(data, { title: 'By Category' });
      expect(svg).toContain('By Category');
    });

    it('should render arc paths for each segment', () => {
      const svg = renderDonutChart(data);
      expect(countOccurrences(svg, '<path')).toBe(3);
    });

    it('should show total in center', () => {
      const svg = renderDonutChart(data);
      expect(svg).toContain('>10<'); // total of 5+3+2
    });

    it('should include legend items', () => {
      const svg = renderDonutChart(data);
      expect(svg).toContain('Content');
      expect(svg).toContain('Technical');
      expect(svg).toContain('Other');
    });

    it('should handle empty data', () => {
      const svg = renderDonutChart([]);
      expect(isSVG(svg)).toBe(true);
      expect(svg).toContain('No data');
    });

    it('should include tooltip titles with percentages', () => {
      const svg = renderDonutChart(data);
      expect(svg).toContain('50%'); // 5/10
      expect(svg).toContain('30%'); // 3/10
    });
  });

  // ── Bar Chart ───────────────────────────────────────────────────────────

  describe('renderBarChart', () => {
    const data = [
      { name: 'Content Optimization', value: 15, color: '#3b82f6' },
      { name: 'Technical SEO', value: 8, color: '#ef4444' },
      { name: 'Keyword Targeting', value: 12, color: '#8b5cf6' },
    ];

    it('should return valid SVG markup', () => {
      const svg = renderBarChart(data);
      expect(isSVG(svg)).toBe(true);
    });

    it('should include title when provided', () => {
      const svg = renderBarChart(data, { title: 'Opportunity Scores' });
      expect(svg).toContain('Opportunity Scores');
    });

    it('should render rect elements for bars', () => {
      const svg = renderBarChart(data);
      // 3 bars (data rects, not background rects)
      expect(svg).toContain('Content Optimization');
      expect(svg).toContain('Technical SEO');
    });

    it('should include value labels', () => {
      const svg = renderBarChart(data);
      expect(svg).toContain('>15<');
      expect(svg).toContain('>8<');
      expect(svg).toContain('>12<');
    });
  });

  // ── KPI Strip ───────────────────────────────────────────────────────────

  describe('renderKPIStrip', () => {
    const kpis = [
      { label: 'Total Clicks', value: 500, format: 'number', icon: '🖱️', trend: 'improving', trendColor: '#22c55e' },
      { label: 'Avg Position', value: 8.5, format: 'decimal', icon: '📊', trend: 'stable', trendColor: '#6b7280' },
      { label: 'Avg CTR', value: 5.0, format: 'percent', icon: '🎯', trend: 'stable', trendColor: '#6b7280' },
    ];

    it('should return valid SVG markup', () => {
      const svg = renderKPIStrip(kpis);
      expect(isSVG(svg)).toBe(true);
    });

    it('should render a card for each KPI', () => {
      const svg = renderKPIStrip(kpis);
      expect(svg).toContain('Total Clicks');
      expect(svg).toContain('Avg Position');
      expect(svg).toContain('Avg CTR');
    });

    it('should format numbers correctly', () => {
      const svg = renderKPIStrip(kpis);
      expect(svg).toContain('500');  // number
      expect(svg).toContain('8.5');  // decimal
      expect(svg).toContain('5.0%'); // percent
    });

    it('should include trend arrows', () => {
      const svg = renderKPIStrip(kpis);
      expect(svg).toContain('↑'); // improving
      expect(svg).toContain('→'); // stable
    });

    it('should return empty string for null/empty kpis', () => {
      expect(renderKPIStrip(null)).toBe('');
      expect(renderKPIStrip([])).toBe('');
    });
  });
});
