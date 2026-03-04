/**
 * Health Scorer — Tests
 *
 * Validates the 0-100 health scoring engine across all dimensions:
 * CTR, position, technical, trend, CWV.
 *
 * Key risks: NaN inputs, zero data, all-critical insights, missing pageSpeed.
 */

import { describe, it, expect } from 'vitest';
import { computeHealthScore } from '../../src/visualization/cockpit/utils/health-scorer.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeKpiData(overrides = {}) {
  return {
    kpis: [
      { label: 'Avg CTR', value: overrides.ctr ?? 3.5 },
      { label: 'Avg Position', value: overrides.position ?? 8 },
      { label: 'Total Clicks', value: overrides.clicks ?? 500 },
      { label: 'Total Impressions', value: overrides.impressions ?? 10000, delta: overrides.delta ?? 5 },
    ],
  };
}

function makeInsights(criticalCount = 0, highCount = 0) {
  return [
    ...Array(criticalCount).fill({ severity: 'critical' }),
    ...Array(highCount).fill({ severity: 'high' }),
    ...Array(3).fill({ severity: 'low' }),
  ];
}

// ── Scoring Tests ────────────────────────────────────────────────────────────

describe('computeHealthScore', () => {
  it('returns a score between 0 and 100 for typical data', () => {
    const result = computeHealthScore({}, makeKpiData(), makeInsights(), {}, null);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.grade).toBeDefined();
    expect(result.emoji).toBeDefined();
    expect(result.breakdown).toBeInstanceOf(Array);
  });

  it('returns A grade for excellent metrics', () => {
    const kpis = makeKpiData({ ctr: 8, position: 3, delta: 10 });
    const result = computeHealthScore({}, kpis, makeInsights(0, 0), {}, {
      summary: { cwvPassing: 5, cwvTotal: 5, avgPerformanceScore: 95 },
    });
    expect(result.grade).toBe('A');
    expect(result.score).toBeGreaterThanOrEqual(80);
  });

  it('returns low grade for terrible metrics', () => {
    const kpis = makeKpiData({ ctr: 0, position: 50, delta: -20 });
    const result = computeHealthScore({}, kpis, makeInsights(5, 5), {}, null);
    expect(result.grade).toMatch(/[DF]/);
    expect(result.score).toBeLessThan(50);
  });

  // ── CTR Scoring ────────────────────────────────────────────────────

  it('gives 20 pts for CTR >= 5', () => {
    const result = computeHealthScore({}, makeKpiData({ ctr: 5 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'CTR Performance').score).toBe(20);
  });

  it('gives 16 pts for CTR >= 3', () => {
    const result = computeHealthScore({}, makeKpiData({ ctr: 3 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'CTR Performance').score).toBe(16);
  });

  it('gives 12 pts for CTR >= 2', () => {
    const result = computeHealthScore({}, makeKpiData({ ctr: 2 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'CTR Performance').score).toBe(12);
  });

  it('gives 8 pts for CTR > 0 but < 2', () => {
    const result = computeHealthScore({}, makeKpiData({ ctr: 0.5 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'CTR Performance').score).toBe(8);
  });

  it('gives 0 pts for CTR = 0', () => {
    const result = computeHealthScore({}, makeKpiData({ ctr: 0 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'CTR Performance').score).toBe(0);
  });

  // ── Position Scoring ───────────────────────────────────────────────

  it('gives 20 pts for position <= 5', () => {
    const result = computeHealthScore({}, makeKpiData({ position: 5 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'Search Positions').score).toBe(20);
  });

  it('gives 15 pts for position <= 10', () => {
    const result = computeHealthScore({}, makeKpiData({ position: 10 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'Search Positions').score).toBe(15);
  });

  it('gives 5 pts for position > 20', () => {
    const result = computeHealthScore({}, makeKpiData({ position: 50 }), [], {}, null);
    expect(result.breakdown.find(b => b.label === 'Search Positions').score).toBe(5);
  });

  // ── Technical Health ───────────────────────────────────────────────

  it('deducts 6 pts per critical insight', () => {
    const result = computeHealthScore({}, makeKpiData(), makeInsights(3, 0), {}, null);
    const tech = result.breakdown.find(b => b.label === 'Technical Health');
    expect(tech.score).toBe(Math.max(0, 20 - 18));
  });

  it('deducts 3 pts per high insight', () => {
    const result = computeHealthScore({}, makeKpiData(), makeInsights(0, 4), {}, null);
    const tech = result.breakdown.find(b => b.label === 'Technical Health');
    expect(tech.score).toBe(Math.max(0, 20 - 12));
  });

  it('caps tech deduction at 20 (no negative scores)', () => {
    const result = computeHealthScore({}, makeKpiData(), makeInsights(10, 10), {}, null);
    const tech = result.breakdown.find(b => b.label === 'Technical Health');
    expect(tech.score).toBe(0);
    expect(tech.score).toBeGreaterThanOrEqual(0);
  });

  // ── Trend Direction ────────────────────────────────────────────────

  it('gives 20 pts for positive trend > 5', () => {
    const result = computeHealthScore({}, makeKpiData({ delta: 10 }), [], {}, null);
    const trend = result.breakdown.find(b => b.label === 'Trend Direction');
    expect(trend.score).toBe(20);
  });

  it('gives 10 pts for no trend data', () => {
    const kpis = { kpis: [{ label: 'Avg CTR', value: 3 }] }; // no delta field
    const result = computeHealthScore({}, kpis, [], {}, null);
    const trend = result.breakdown.find(b => b.label === 'Trend Direction');
    expect(trend.score).toBe(10);
  });

  // ── Core Web Vitals ────────────────────────────────────────────────

  it('includes CWV breakdown when pageSpeed provided', () => {
    const result = computeHealthScore({}, makeKpiData(), [], {}, {
      summary: { cwvPassing: 3, cwvTotal: 5, avgPerformanceScore: 80 },
    });
    expect(result.hasCWVData).toBe(true);
    expect(result.breakdown.some(b => b.label === 'Core Web Vitals')).toBe(true);
  });

  it('omits CWV breakdown when pageSpeed is null', () => {
    const result = computeHealthScore({}, makeKpiData(), [], {}, null);
    expect(result.hasCWVData).toBeFalsy();
    expect(result.breakdown.some(b => b.label === 'Core Web Vitals')).toBe(false);
  });

  it('scores CWV to max 20', () => {
    const result = computeHealthScore({}, makeKpiData(), [], {}, {
      summary: { cwvPassing: 10, cwvTotal: 10, avgPerformanceScore: 100 },
    });
    const cwv = result.breakdown.find(b => b.label === 'Core Web Vitals');
    expect(cwv.score).toBeLessThanOrEqual(20);
  });

  // ── Edge Cases ─────────────────────────────────────────────────────

  it('handles null kpiData', () => {
    const result = computeHealthScore({}, null, [], {}, null);
    // kpiData?.kpis || [] → empty kpis, avgCTR/avgPos/etc = 0
    expect(result.score).toBeDefined();
    expect(typeof result.score).toBe('number');
  });

  it('handles empty insights array', () => {
    const result = computeHealthScore({}, makeKpiData(), [], {}, null);
    const tech = result.breakdown.find(b => b.label === 'Technical Health');
    expect(tech.score).toBe(20); // no deductions
  });

  it('handles NaN CTR (find returns undefined, value defaults to 0)', () => {
    const kpis = { kpis: [{ label: 'Avg CTR', value: NaN }] };
    const result = computeHealthScore({}, kpis, [], {}, null);
    // NaN >= 5 is false, NaN >= 3 is false, NaN >= 2 is false, NaN > 0 is false → 0 pts
    const ctr = result.breakdown.find(b => b.label === 'CTR Performance');
    expect(ctr.score).toBe(0);
  });

  it('scorePercentage adjusts when CWV is absent (max=80 instead of 100)', () => {
    // Without CWV, max score is 80 (4 dimensions × 20 pts)
    // A score of 65 out of 80 = 81.25% → grade A
    const kpis = makeKpiData({ ctr: 5, position: 5, delta: 10 });
    const result = computeHealthScore({}, kpis, [], {}, null);
    // Should be: 20+20+20+20 = 80 out of 80 = 100% → A
    expect(result.grade).toBe('A');
  });

  it('provides pathToC with actionable advice', () => {
    const result = computeHealthScore({}, makeKpiData({ ctr: 0 }), makeInsights(3, 0), {}, null);
    expect(result.pathToC).toBeDefined();
    expect(typeof result.pathToC).toBe('string');
    expect(result.pathToC.length).toBeGreaterThan(10);
  });
});
