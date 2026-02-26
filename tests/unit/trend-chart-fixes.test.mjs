/**
 * Tests for Round 5 traffic trend chart fixes:
 * - annotateTrendChart uses chart padding (padL=30, padR=40)
 * - annotateTrendChart respects __chartCoords displayed-days count
 * - Dead KPI chart code removed from explore-charts
 * - Explore view legend says "right axis" not "÷10"
 */
import { describe, it, expect } from 'vitest';
import { getExploreChartsCode } from '../../src/visualization/cockpit/modules/explore-charts.mjs';
import { getPeriodToggleCode } from '../../src/visualization/cockpit/modules/period-toggle.mjs';
import { buildExploreView } from '../../src/visualization/cockpit/components/explore-view.mjs';

describe('Traffic Trend Chart Fixes (Round 5)', () => {

  // ── Bug 1 & 2: Annotation alignment + range awareness ──────────

  describe('annotateTrendChart padding alignment', () => {
    const code = getPeriodToggleCode();

    it('uses padL=30 offset for annotation x-coordinates', () => {
      expect(code).toContain('var padL = 30, padR = 40');
      expect(code).toContain('padL + cmpStart * dayWidth');
      expect(code).toContain('padL + curStart * dayWidth');
    });

    it('calculates plotW from padding, not raw svgWidth', () => {
      expect(code).toContain('var plotW = svgWidth - padL - padR');
      expect(code).toContain('var dayWidth = plotW / (totalDays - 1)');
    });

    it('reads __chartCoords for displayed day count', () => {
      expect(code).toContain('window.__chartCoords');
      expect(code).toContain('var totalDays = chartCoords.length');
    });

    it('no longer reads raw D.kpiTrend.days length for geometry', () => {
      // D.kpiTrend is only a fallback when __chartCoords is empty
      expect(code).not.toMatch(/var days = kpiTrend\.days;\s*var totalDays = days\.length/);
    });
  });

  // ── Bug 3: Dead KPI trend chart code removed ───────────────────

  describe('dead KPI trend chart removal', () => {
    const code = getExploreChartsCode();

    it('no longer targets #kpi-trend-chart container', () => {
      expect(code).not.toContain("getElementById('kpi-trend-chart')");
    });

    it('still contains the explore trend chart', () => {
      expect(code).toContain("getElementById('explore-trend-chart')");
    });

    it('still exposes renderMiniTrendChart', () => {
      expect(code).toContain('window.renderMiniTrendChart');
    });
  });

  // ── Bug 4: Explore view legend mismatch ─────────────────────────

  describe('explore view legend accuracy', () => {
    it('legend says "right axis" instead of "÷10"', () => {
      const fakeDays = [
        { date: '2025-01-01', clicks: 10, impressions: 100 },
        { date: '2025-01-02', clicks: 12, impressions: 110 },
        { date: '2025-01-03', clicks: 8, impressions: 90 },
      ];
      const html = buildExploreView({
        kpiTrend: { hasData: true, days: fakeDays },
        siteStats: { totalPages: 10, totalQueries: 5, trafficTrend: 0 },
        geoData: { rows: [] },
        wowDeltas: {},
        health: {},
        sparklineData: {},
        consolidatedData: {},
        intentAnalysis: {},
        pageData: [],
        indexingResults: {},
        serpAnalysis: {},
        geoOpportunities: {},
        pageSpeed: {},
        keywordTrends: [],
      });
      expect(html).toContain('Impressions (right axis)');
      expect(html).not.toContain('÷10');
    });
  });
});
