import { describe, it, expect } from 'vitest';
import { buildTimeContext, computePeriodKPIs } from '../../src/visualization/cockpit/utils/time-context.mjs';

// ═══════════════════════════════════════════════════════════════
// FIXTURE HELPERS
// ═══════════════════════════════════════════════════════════════

function makeDays(count, startDate = '2025-02-01') {
  const base = new Date(startDate + 'T00:00:00Z');
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(base.getTime() + i * 86400000);
    const date = d.toISOString().slice(0, 10);
    return {
      date,
      clicks: 10 + i,
      impressions: 200 + i * 10,
      position: 15 - i * 0.1,
      ctr: ((10 + i) / (200 + i * 10)) * 100
    };
  });
}

function makeKpiTrend(dayCount = 30, startDate = '2025-02-01') {
  return {
    hasData: true,
    days: makeDays(dayCount, startDate)
  };
}

// ═══════════════════════════════════════════════════════════════
// buildTimeContext
// ═══════════════════════════════════════════════════════════════

describe('buildTimeContext', () => {
  it('returns null when kpiTrend is null', () => {
    expect(buildTimeContext(null)).toBeNull();
  });

  it('returns null when kpiTrend has no data', () => {
    expect(buildTimeContext({ hasData: false, days: [] })).toBeNull();
  });

  it('returns null when kpiTrend days are empty', () => {
    expect(buildTimeContext({ hasData: true, days: [] })).toBeNull();
  });

  it('builds valid 7d context from 30 days of data', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    expect(ctx).not.toBeNull();
    expect(ctx.mode).toBe('7d');
    expect(ctx.daysInPeriod).toBe(7);
    expect(ctx.currentPeriod).toHaveProperty('start');
    expect(ctx.currentPeriod).toHaveProperty('end');
    expect(ctx.comparisonPeriod).toHaveProperty('start');
    expect(ctx.comparisonPeriod).toHaveProperty('end');
    expect(ctx.currentDays.length).toBeGreaterThanOrEqual(5); // 60% of 7
    expect(ctx.comparisonDays.length).toBeGreaterThanOrEqual(0);
  });

  it('builds valid 28d context from 60 days of data', () => {
    const ctx = buildTimeContext(makeKpiTrend(60), '28d');
    expect(ctx).not.toBeNull();
    expect(ctx.mode).toBe('28d');
    expect(ctx.daysInPeriod).toBe(28);
    expect(ctx.currentDays.length).toBeGreaterThanOrEqual(17); // 60% of 28
  });

  it('defaults to 7d mode when mode is not specified', () => {
    const ctx = buildTimeContext(makeKpiTrend(30));
    expect(ctx.mode).toBe('7d');
    expect(ctx.daysInPeriod).toBe(7);
  });

  it('generates a human-readable label containing "vs"', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    expect(ctx.label).toContain('vs');
  });

  it('includes dataQuality with coverage metrics', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    expect(ctx.dataQuality).toBeDefined();
    expect(ctx.dataQuality.currentDaysCount).toBeGreaterThan(0);
    expect(ctx.dataQuality.coverage).toBeGreaterThan(0);
    expect(ctx.dataQuality.coverage).toBeLessThanOrEqual(1);
    expect(typeof ctx.dataQuality.dataLagDays).toBe('number');
  });

  it('returns null when insufficient data for minimum coverage', () => {
    // Only 3 days of data → below 60% threshold for 7d (needs 5)
    const ctx = buildTimeContext(makeKpiTrend(3), '7d');
    expect(ctx).toBeNull();
  });

  it('sorts currentDays and comparisonDays by date ascending', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const currentDates = ctx.currentDays.map(d => d.date);
    const compDates = ctx.comparisonDays.map(d => d.date);
    expect(currentDates).toEqual([...currentDates].sort());
    if (compDates.length > 0) {
      expect(compDates).toEqual([...compDates].sort());
    }
  });

  it('current period ends at the latest data date', () => {
    const days = makeDays(30);
    const latestDate = days[days.length - 1].date;
    const ctx = buildTimeContext({ hasData: true, days }, '7d');
    expect(ctx.currentPeriod.end).toBe(latestDate);
  });
});

// ═══════════════════════════════════════════════════════════════
// computePeriodKPIs
// ═══════════════════════════════════════════════════════════════

describe('computePeriodKPIs', () => {
  it('returns zero values with null deltas when ctx is null', () => {
    const kpis = computePeriodKPIs(null);
    expect(kpis.clicks).toBe(0);
    expect(kpis.impressions).toBe(0);
    expect(kpis.ctr).toBe(0);
    expect(kpis.position).toBe(0);
    expect(kpis.clicksDelta).toBeNull();
    expect(kpis.impressionsDelta).toBeNull();
  });

  it('sums clicks and impressions correctly', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    const expectedClicks = ctx.currentDays.reduce((s, d) => s + d.clicks, 0);
    const expectedImpressions = ctx.currentDays.reduce((s, d) => s + d.impressions, 0);
    
    expect(kpis.clicks).toBe(expectedClicks);
    expect(kpis.impressions).toBe(expectedImpressions);
  });

  it('computes CTR from current period clicks/impressions', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    const expectedCTR = kpis.impressions > 0
      ? (kpis.clicks / kpis.impressions) * 100
      : 0;
    
    expect(kpis.ctr).toBeCloseTo(expectedCTR, 2);
  });

  it('averages position across current period', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    const positions = ctx.currentDays.map(d => d.position);
    const expectedPosition = positions.reduce((a, b) => a + b, 0) / positions.length;
    
    expect(kpis.position).toBeCloseTo(expectedPosition, 2);
  });

  it('computes percentage deltas comparing current vs comparison periods', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    // Should be a number, not null, since we have comparison data
    if (ctx.comparisonDays.length > 0) {
      expect(typeof kpis.impressionsDelta).toBe('number');
      expect(typeof kpis.clicksDelta).toBe('number');
    }
  });

  it('includes previous period values', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    expect(kpis.previous).toBeDefined();
    expect(typeof kpis.previous.clicks).toBe('number');
    expect(typeof kpis.previous.impressions).toBe('number');
    expect(typeof kpis.previous.ctr).toBe('number');
    expect(typeof kpis.previous.position).toBe('number');
  });

  it('calculates potential field', () => {
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    expect(typeof kpis.potential).toBe('number');
    expect(kpis.potential).toBeGreaterThanOrEqual(0);
  });

  it('with growing data produces positive deltas', () => {
    // makeDays creates incrementing values: clicks: 10+i, impressions: 200+i*10
    // So current period (later days) has higher values than comparison (earlier days)
    const ctx = buildTimeContext(makeKpiTrend(30), '7d');
    const kpis = computePeriodKPIs(ctx);
    
    if (ctx.comparisonDays.length > 0) {
      expect(kpis.impressionsDelta).toBeGreaterThan(0);
      expect(kpis.clicksDelta).toBeGreaterThan(0);
    }
  });
});
