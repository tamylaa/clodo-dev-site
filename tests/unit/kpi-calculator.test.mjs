import { describe, it, expect } from 'vitest';
import {
  extractKPIs,
  computeProgress,
  computeKPITrend,
  computeWoWDeltas,
} from '../../src/visualization/cockpit/utils/kpi-calculator.mjs';

// ─── Helpers ─────────────────────────────────────────────────────────────

/** Build a consecutive range of daily entries for testing. */
function makeDays(startISO, count, base = {}) {
  const days = [];
  const start = new Date(startISO + 'T00:00:00Z');
  for (let i = 0; i < count; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    const date = d.toISOString().split('T')[0];
    days.push({
      date,
      clicks: base.clicks ?? 10,
      impressions: base.impressions ?? 100,
      ctr: base.ctr ?? 10,
      position: base.position ?? 5,
    });
  }
  return days;
}

/** Build queryDateSeries entries (per-query per-date). */
function makeQDS(entries) {
  return entries.map(e => ({
    date: e.date,
    query: e.query || 'test-query',
    clicks: e.clicks ?? 0,
    impressions: e.impressions ?? 0,
    position: e.position ?? null,
  }));
}

// ─── extractKPIs ─────────────────────────────────────────────────────────

describe('extractKPIs', () => {
  it('extracts all KPI values from formatted data', () => {
    const data = {
      kpis: [
        { label: 'Total Clicks', value: 500, delta: 10 },
        { label: 'Total Impressions', value: 10000 },
        { label: 'Avg CTR', value: 5.0, delta: -0.5 },
        { label: 'Avg Position', value: 12.3, delta: 2 },
        { label: 'Potential Clicks', value: 300 },
      ],
    };
    const kpis = extractKPIs(data);
    expect(kpis.clicks).toBe(500);
    expect(kpis.impressions).toBe(10000);
    expect(kpis.ctr).toBe(5.0);
    expect(kpis.position).toBe(12.3);
    expect(kpis.potential).toBe(300);
    expect(kpis.clicksDelta).toBe(10);
    expect(kpis.ctrDelta).toBe(-0.5);
    expect(kpis.positionDelta).toBe(2);
  });

  it('returns defaults for empty input', () => {
    const kpis = extractKPIs({});
    expect(kpis.clicks).toBe(0);
    expect(kpis.impressions).toBe(0);
    expect(kpis.position).toBe(0);
  });

  it('handles null input', () => {
    const kpis = extractKPIs(null);
    expect(kpis.clicks).toBe(0);
  });
});

// ─── computeProgress ─────────────────────────────────────────────────────

describe('computeProgress', () => {
  it('counts statuses across insights and AI recs', () => {
    const statusMap = new Map([
      ['i1', { status: 'completed' }],
      ['i2', { status: 'in-progress' }],
      ['r1', { status: 'dismissed' }],
    ]);
    const insights = [{ id: 'i1' }, { id: 'i2' }];
    const recs = [{ id: 'r1' }, { id: 'r2' }]; // r2 = generated (default)
    const p = computeProgress(insights, recs, statusMap);
    expect(p.total).toBe(4);
    expect(p.completed).toBe(1);
    expect(p.inProgress).toBe(1);
    expect(p.dismissed).toBe(1);
    expect(p.remaining).toBe(2); // total - completed - dismissed
    expect(p.pct).toBe(25);
  });

  it('returns zero pct for empty lists', () => {
    const p = computeProgress([], [], new Map());
    expect(p.total).toBe(0);
    expect(p.pct).toBe(0);
  });
});

// ─── computeKPITrend ─────────────────────────────────────────────────────

describe('computeKPITrend', () => {
  it('returns hasData:false for empty input', () => {
    expect(computeKPITrend(null)).toEqual({ days: [], hasData: false });
    expect(computeKPITrend({})).toEqual({ days: [], hasData: false });
    expect(computeKPITrend({ gsc: {} })).toEqual({ days: [], hasData: false });
    expect(computeKPITrend({ gsc: { queryDateSeries: [] } })).toEqual({ days: [], hasData: false });
  });

  it('aggregates clicks and impressions by date', () => {
    const qds = makeQDS([
      { date: '2025-01-10', query: 'a', clicks: 5, impressions: 50 },
      { date: '2025-01-10', query: 'b', clicks: 3, impressions: 30 },
      { date: '2025-01-11', query: 'a', clicks: 7, impressions: 70 },
    ]);
    const result = computeKPITrend({ gsc: { queryDateSeries: qds } });
    expect(result.hasData).toBe(true);
    expect(result.days).toHaveLength(2);
    expect(result.days[0].date).toBe('2025-01-10');
    expect(result.days[0].clicks).toBe(8);
    expect(result.days[0].impressions).toBe(80);
  });

  it('computes CTR per day', () => {
    const qds = makeQDS([
      { date: '2025-01-10', clicks: 10, impressions: 200 },
    ]);
    const result = computeKPITrend({ gsc: { queryDateSeries: qds } });
    expect(result.days[0].ctr).toBe(5); // (10/200)*100
  });

  it('computes impression-weighted position per day', () => {
    // Query A: position 3, 100 impressions → weight 300
    // Query B: position 9, 50 impressions  → weight 450
    // Weighted avg = (300+450)/(100+50) = 750/150 = 5.0
    const qds = makeQDS([
      { date: '2025-01-10', query: 'a', position: 3, impressions: 100, clicks: 5 },
      { date: '2025-01-10', query: 'b', position: 9, impressions: 50, clicks: 2 },
    ]);
    const result = computeKPITrend({ gsc: { queryDateSeries: qds } });
    expect(result.days[0].position).toBe(5);
  });

  it('returns position:null when no impressions', () => {
    const qds = makeQDS([
      { date: '2025-01-10', position: 3, impressions: 0, clicks: 0 },
    ]);
    const result = computeKPITrend({ gsc: { queryDateSeries: qds } });
    expect(result.days[0].position).toBeNull();
  });

  it('sorts days chronologically', () => {
    const qds = makeQDS([
      { date: '2025-01-12', clicks: 1, impressions: 10 },
      { date: '2025-01-10', clicks: 3, impressions: 30 },
      { date: '2025-01-11', clicks: 2, impressions: 20 },
    ]);
    const result = computeKPITrend({ gsc: { queryDateSeries: qds } });
    expect(result.days.map(d => d.date)).toEqual(['2025-01-10', '2025-01-11', '2025-01-12']);
  });

  it('skips entries with no date', () => {
    const qds = [
      { date: '2025-01-10', clicks: 5, impressions: 50 },
      { clicks: 3, impressions: 30 }, // no date
    ];
    const result = computeKPITrend({ gsc: { queryDateSeries: qds } });
    expect(result.days).toHaveLength(1);
  });
});

// ─── computeWoWDeltas ────────────────────────────────────────────────────

describe('computeWoWDeltas', () => {
  it('returns null when data is insufficient', () => {
    expect(computeWoWDeltas(null)).toBeNull();
    expect(computeWoWDeltas({ hasData: false, days: [] })).toBeNull();
    // Less than 8 days total
    expect(computeWoWDeltas({ hasData: true, days: makeDays('2025-01-01', 7) })).toBeNull();
  });

  it('computes correct deltas with 14 consecutive days', () => {
    // 14 days: recent = last 7 (day 8-14), prior = days 1-7
    // All same metrics → deltas should be 0%
    const days = makeDays('2025-01-01', 14, { clicks: 10, impressions: 100, ctr: 10, position: 5 });
    const result = computeWoWDeltas({ hasData: true, days });
    expect(result).not.toBeNull();
    expect(result.clicks.delta).toBe(0);
    expect(result.impressions.delta).toBe(0);
    expect(result.ctr.delta).toBe(0);
    expect(result.position.delta).toBe(0);
  });

  it('detects percentage increase correctly', () => {
    // Prior 7 days: 10 clicks each → total 70
    // Recent 7 days: 20 clicks each → total 140
    // Delta: ((140-70)/70)*100 = 100%
    const prior = makeDays('2025-01-01', 7, { clicks: 10, impressions: 100, ctr: 10, position: 5 });
    const recent = makeDays('2025-01-08', 7, { clicks: 20, impressions: 100, ctr: 10, position: 5 });
    const days = [...prior, ...recent];
    const result = computeWoWDeltas({ hasData: true, days });
    expect(result.clicks.delta).toBe(100);
    expect(result.clicks.current).toBe(140);
    expect(result.clicks.previous).toBe(70);
  });

  it('uses calendar-aligned windows (not tail-slicing)', () => {
    // 14 consecutive days but with a gap in the middle — we want to
    // verify the calendar alignment logic handles this correctly
    const days = [];
    const start = new Date('2025-01-01T00:00:00Z');
    for (let i = 0; i < 16; i++) {
      // Skip day 10 and 11 (gap)
      if (i === 10 || i === 11) continue;
      const d = new Date(start.getTime() + i * 86400000);
      days.push({
        date: d.toISOString().split('T')[0],
        clicks: i < 7 ? 10 : 20,
        impressions: 100,
        ctr: 10,
        position: 5,
      });
    }
    const result = computeWoWDeltas({ hasData: true, days });
    // Should still work — calendar alignment means it checks *which* dates
    // fall in each window, not just array positions
    expect(result).not.toBeNull();
    // Recent window = last 7 calendar days from latest date (2025-01-16)
    // Some days may be missing from the gap but that's OK (≥4 threshold)
    expect(result.dataQuality.recentDaysCount).toBeGreaterThanOrEqual(4);
    expect(result.dataQuality.priorDaysCount).toBeGreaterThanOrEqual(4);
  });

  it('returns null when gaps leave fewer than 4 days per window', () => {
    // Only 8 days total but with big gaps so each window has <4 days
    const days = [
      { date: '2025-01-01', clicks: 10, impressions: 100, ctr: 10, position: 5 },
      { date: '2025-01-02', clicks: 10, impressions: 100, ctr: 10, position: 5 },
      // big gap — no data for days 3-12
      { date: '2025-01-13', clicks: 20, impressions: 200, ctr: 10, position: 5 },
      { date: '2025-01-14', clicks: 20, impressions: 200, ctr: 10, position: 5 },
      { date: '2025-01-15', clicks: 20, impressions: 200, ctr: 10, position: 5 },
      { date: '2025-01-16', clicks: 20, impressions: 200, ctr: 10, position: 5 },
      { date: '2025-01-17', clicks: 20, impressions: 200, ctr: 10, position: 5 },
      { date: '2025-01-18', clicks: 20, impressions: 200, ctr: 10, position: 5 },
    ];
    const result = computeWoWDeltas({ hasData: true, days });
    // The prior window (days 5-11 from latest=18) would need dates 2025-01-11 to 2025-01-04
    // We only have 01 and 02 in that range → <4 → null
    expect(result).toBeNull();
  });

  it('includes position delta when both windows have position data', () => {
    const prior = makeDays('2025-01-01', 7, { clicks: 10, impressions: 100, ctr: 10, position: 10 });
    const recent = makeDays('2025-01-08', 7, { clicks: 10, impressions: 100, ctr: 10, position: 8 });
    const days = [...prior, ...recent];
    const result = computeWoWDeltas({ hasData: true, days });
    expect(result.position).toBeDefined();
    expect(result.position.current).toBe(8);
    expect(result.position.previous).toBe(10);
    expect(result.position.delta).toBe(-20); // ((8-10)/10)*100
  });

  it('returns dataQuality metadata', () => {
    const days = makeDays('2025-01-01', 14, { clicks: 10, impressions: 100, ctr: 10, position: 5 });
    const result = computeWoWDeltas({ hasData: true, days });
    expect(result.dataQuality).toBeDefined();
    expect(result.dataQuality.recentDaysCount).toBe(7);
    expect(result.dataQuality.priorDaysCount).toBe(7);
    expect(result.dataQuality.latestDataDate).toBe('2025-01-14');
    expect(typeof result.dataQuality.dataLagDays).toBe('number');
  });

  it('includes periodLabel spanning recent window', () => {
    const days = makeDays('2025-01-01', 14, { clicks: 10, impressions: 100, ctr: 10, position: 5 });
    const result = computeWoWDeltas({ hasData: true, days });
    expect(result.periodLabel).toContain('2025-01-08');
    expect(result.periodLabel).toContain('2025-01-14');
  });

  it('handles zero prior values gracefully (null delta)', () => {
    const prior = makeDays('2025-01-01', 7, { clicks: 0, impressions: 0, ctr: 0, position: 5 });
    const recent = makeDays('2025-01-08', 7, { clicks: 10, impressions: 100, ctr: 10, position: 5 });
    const result = computeWoWDeltas({ hasData: true, days: [...prior, ...recent] });
    expect(result.clicks.delta).toBeNull(); // can't compute % change from 0
    expect(result.impressions.delta).toBeNull();
  });
});
