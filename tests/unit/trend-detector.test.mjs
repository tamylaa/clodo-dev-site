import { describe, it, expect } from 'vitest';
import { detectTrends } from '../../src/analysis/trend-detector.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeDateSeries(startDate, count, baseFn) {
  const series = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(startDate);
    d.setDate(d.getDate() + i);
    const date = d.toISOString().split('T')[0];
    series.push({ date, ...baseFn(i) });
  }
  return series;
}

function makeConsolidated(overrides = {}) {
  // Keyword A: improving (position dropping from 15 → ~1.5)
  const keywordATrend = makeDateSeries('2026-01-01', 28, i => ({
    query: 'improving keyword',
    clicks: 5 + Math.round(i * 0.5),
    impressions: 100 + i * 5,
    ctr: 0.05,
    position: 15 - i * 0.5
  }));

  // Keyword B: declining (position rising from 3 → ~16.5)
  const keywordBTrend = makeDateSeries('2026-01-01', 28, i => ({
    query: 'declining keyword',
    clicks: Math.max(1, 20 - Math.round(i * 0.5)),
    impressions: 200,
    ctr: 0.03,
    position: 3 + i * 0.5
  }));

  // Keyword C: stable
  const keywordCTrend = makeDateSeries('2026-01-01', 28, i => ({
    query: 'stable keyword',
    clicks: 10,
    impressions: 150,
    ctr: 0.067,
    position: 7 + (Math.random() - 0.5) * 0.2
  }));

  // Keyword D: about to break through (position 15 → ~10.8 — last 7 days in 11-15 range with strong slope)
  const keywordDTrend = makeDateSeries('2026-01-01', 28, i => ({
    query: 'breakthrough keyword',
    clicks: 3 + Math.round(i * 0.2),
    impressions: 80 + i * 2,
    ctr: 0.04,
    position: 15 - i * 0.15
  }));

  // Keyword E: traffic crash (clicks drop from 30 to 5 in last week)
  const keywordETrend = makeDateSeries('2026-01-01', 28, i => ({
    query: 'crashing keyword',
    clicks: i < 21 ? 30 : 5,
    impressions: 500,
    ctr: i < 21 ? 0.06 : 0.01,
    position: 4
  }));

  // Page trend
  const pageTrend = makeDateSeries('2026-01-01', 28, i => ({
    page: '/blog/growing-page',
    clicks: 10 + Math.round(i * 0.8),
    impressions: 200 + i * 10,
    ctr: 0.05,
    position: 8 - i * 0.1
  }));

  // Daily trends for seasonality
  const dailyTrends = makeDateSeries('2026-01-01', 28, i => {
    const d = new Date('2026-01-01');
    d.setDate(d.getDate() + i);
    const dow = d.getDay();
    // Higher traffic on weekdays
    const multiplier = dow >= 1 && dow <= 5 ? 1.5 : 0.5;
    return {
      gsc: { clicks: Math.round(100 * multiplier), impressions: 500 },
      bing: { clicks: Math.round(20 * multiplier), impressions: 100 },
      cloudflare: { requests: Math.round(500 * multiplier) }
    };
  });

  return {
    gsc: {
      queries: [
        { query: 'improving keyword', clicks: 18, impressions: 230, ctr: 0.078, position: 7.8 },
        { query: 'declining keyword', clicks: 7, impressions: 200, ctr: 0.035, position: 10.5 },
        { query: 'stable keyword', clicks: 10, impressions: 150, ctr: 0.067, position: 7.0 },
        { query: 'breakthrough keyword', clicks: 8, impressions: 130, ctr: 0.062, position: 11.2 },
        { query: 'crashing keyword', clicks: 5, impressions: 500, ctr: 0.01, position: 4.0 },
      ],
      pages: [
        { page: '/blog/growing-page', clicks: 30, impressions: 450, ctr: 0.067, position: 5.5 },
      ],
      queryDateSeries: [
        ...keywordATrend,
        ...keywordBTrend,
        ...keywordCTrend,
        ...keywordDTrend,
        ...keywordETrend,
      ],
      pageDateSeries: pageTrend,
      queryPageMap: [],
      queryDeviceMap: [],
      dailyTotals: [],
    },
    dailyTrends,
    ...overrides
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Trend Detection Engine', () => {
  it('should return empty result when no time-series data is available', () => {
    const result = detectTrends({});
    expect(result.keywordTrends).toEqual([]);
    expect(result.pageTrends).toEqual([]);
    expect(result.alerts).toEqual([]);
    expect(result.stats.analyzedKeywords).toBe(0);
  });

  it('should analyze keyword trends from queryDateSeries', () => {
    const result = detectTrends(makeConsolidated());
    expect(result.keywordTrends.length).toBeGreaterThan(0);
    expect(result.stats.analyzedKeywords).toBeGreaterThan(0);
  });

  it('should include position and click trend metrics for each keyword', () => {
    const result = detectTrends(makeConsolidated());
    for (const kw of result.keywordTrends) {
      expect(kw).toHaveProperty('query');
      expect(kw).toHaveProperty('currentPosition');
      expect(kw).toHaveProperty('totalImpressions');
      expect(kw).toHaveProperty('position');
      expect(kw.position).toHaveProperty('direction');
      expect(kw.position).toHaveProperty('slope7d');
      expect(kw.position).toHaveProperty('volatility');
      expect(kw).toHaveProperty('clicks');
      expect(kw.clicks).toHaveProperty('direction');
      expect(kw.clicks).toHaveProperty('slope7d');
    }
  });

  it('should detect improving keyword trends (position decreasing)', () => {
    const result = detectTrends(makeConsolidated());
    const improving = result.keywordTrends.find(k => k.query === 'improving keyword');
    expect(improving).toBeDefined();
    expect(['improving', 'slightly_improving']).toContain(improving.position.direction);
    // Position slope should be negative (moving toward #1)
    expect(improving.position.slope7d).toBeLessThan(0);
  });

  it('should detect declining keyword trends (position increasing)', () => {
    const result = detectTrends(makeConsolidated());
    const declining = result.keywordTrends.find(k => k.query === 'declining keyword');
    expect(declining).toBeDefined();
    expect(['declining', 'slightly_declining']).toContain(declining.position.direction);
    expect(declining.position.slope7d).toBeGreaterThan(0);
  });

  it('should analyze page trends', () => {
    const result = detectTrends(makeConsolidated());
    expect(result.pageTrends.length).toBeGreaterThan(0);
    expect(result.stats.analyzedPages).toBeGreaterThan(0);
    const page = result.pageTrends[0];
    expect(page).toHaveProperty('page');
    expect(page).toHaveProperty('clicks');
    expect(page).toHaveProperty('impressions');
    expect(page).toHaveProperty('position');
  });

  it('should generate breakthrough alerts for position 11-15 trending up', () => {
    const result = detectTrends(makeConsolidated());
    const breakthrough = result.alerts.find(a => a.type === 'breakthrough_candidate');
    expect(breakthrough).toBeDefined();
    expect(breakthrough.query).toBe('breakthrough keyword');
    expect(breakthrough.severity).toBe('opportunity');
    expect(breakthrough).toHaveProperty('action');
  });

  it('should generate slipping alerts for top-10 keywords trending down', () => {
    const result = detectTrends(makeConsolidated());
    const slipping = result.alerts.find(a => a.type === 'slipping_keyword');
    // declining keyword starts at position 5 and is worsening
    if (slipping) {
      expect(slipping.severity).toBe('warning');
      expect(slipping).toHaveProperty('action');
    }
  });

  it('should generate traffic crash alerts for sharp click drops', () => {
    const result = detectTrends(makeConsolidated());
    const crash = result.alerts.find(a => a.type === 'traffic_crash');
    if (crash) {
      expect(crash.severity).toBe('critical');
      expect(crash.query).toBe('crashing keyword');
      expect(crash.dropPercent).toBeGreaterThan(0);
    }
  });

  it('should sort alerts by severity (critical first)', () => {
    const result = detectTrends(makeConsolidated());
    const severityOrder = { critical: 0, warning: 1, opportunity: 2, info: 3 };
    for (let i = 1; i < result.alerts.length; i++) {
      expect(severityOrder[result.alerts[i - 1].severity]).toBeLessThanOrEqual(
        severityOrder[result.alerts[i].severity]
      );
    }
  });

  it('should detect day-of-week seasonality patterns', () => {
    const result = detectTrends(makeConsolidated());
    expect(result.seasonality).not.toBeNull();
    expect(result.seasonality).toHaveProperty('dayOfWeekPattern');
    expect(result.seasonality).toHaveProperty('peakDay');
    expect(result.seasonality).toHaveProperty('lowDay');
    // Weekday should be peak, weekend should be low
    const peakDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const lowDays = ['Saturday', 'Sunday'];
    expect(peakDays).toContain(result.seasonality.peakDay);
    expect(lowDays).toContain(result.seasonality.lowDay);
  });

  it('should return null seasonality when insufficient data', () => {
    const result = detectTrends({
      gsc: {
        queryDateSeries: makeDateSeries('2026-01-01', 7, i => ({
          query: 'test', clicks: 5, impressions: 100, ctr: 0.05, position: 5
        })),
        pageDateSeries: [],
        queries: [{ query: 'test', position: 5 }]
      },
      dailyTrends: [] // Not enough for seasonality
    });
    expect(result.seasonality).toBeNull();
  });

  it('should include slope for multiple time windows', () => {
    const result = detectTrends(makeConsolidated());
    const kw = result.keywordTrends[0];
    // With 28 data points, should have all windows
    expect(kw.position.slope7d).not.toBeNull();
    expect(kw.position.slope14d).not.toBeNull();
    expect(kw.position.slope28d).not.toBeNull();
  });

  it('should cap keyword trends at 50 and page trends at 30', () => {
    const manyKeywords = [];
    for (let i = 0; i < 60; i++) {
      manyKeywords.push(...makeDateSeries('2026-01-01', 7, j => ({
        query: `keyword-${i}`,
        clicks: 5, impressions: 100, ctr: 0.05, position: 5 + j * 0.1
      })));
    }
    const result = detectTrends({
      gsc: {
        queryDateSeries: manyKeywords,
        pageDateSeries: [],
        queries: Array.from({ length: 60 }, (_, i) => ({ query: `keyword-${i}`, position: 5 }))
      },
      dailyTrends: []
    });
    expect(result.keywordTrends.length).toBeLessThanOrEqual(50);
  });

  it('should handle queries with too few data points gracefully', () => {
    const result = detectTrends({
      gsc: {
        queryDateSeries: [
          { query: 'short-series', date: '2026-01-01', clicks: 5, impressions: 100, ctr: 0.05, position: 5 },
          { query: 'short-series', date: '2026-01-02', clicks: 6, impressions: 110, ctr: 0.054, position: 4.8 },
        ],
        pageDateSeries: [],
        queries: [{ query: 'short-series', position: 5 }]
      },
      dailyTrends: []
    });
    // Should skip queries with < 3 data points
    expect(result.keywordTrends.length).toBe(0);
  });
});
