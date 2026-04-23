import { describe, it, expect } from 'vitest';
import {
  extractKPIs,
  computeProgress,
  computeKPITrend,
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
