/**
 * Cockpit Formatters — Tests
 *
 * Tests all display formatters for edge cases: NaN, Infinity, undefined, null,
 * zero, negative values, boundary conditions.
 *
 * Key risk: formatCTR() and formatDynamicGreeting() silently produce wrong
 * output for unexpected input scales (decimal vs percentage).
 */

import { describe, it, expect } from 'vitest';
import {
  formatCTR,
  formatTrendArrow,
  formatTrendWord,
  formatTrendColor,
  formatHealthExplain,
  formatGreeting,
  formatDynamicGreeting,
  getAllIntentCounts,
  formatJourneyStrength,
  formatJourneyNarrative,
  formatWowDelta,
} from '../../src/visualization/cockpit/utils/formatters.mjs';

// ── formatCTR ────────────────────────────────────────────────────────────────

describe('formatCTR', () => {
  it('returns "0%" for zero', () => {
    expect(formatCTR(0)).toBe('0%');
  });

  it('returns "0%" for null', () => {
    expect(formatCTR(null)).toBe('0%');
  });

  it('returns "0%" for undefined', () => {
    expect(formatCTR(undefined)).toBe('0%');
  });

  it('returns "0%" for NaN (falsy)', () => {
    // NaN is falsy, so !NaN is true → returns '0%'
    expect(formatCTR(NaN)).toBe('0%');
  });

  it('returns "< 0.1%" for very small values', () => {
    expect(formatCTR(0.05)).toBe('< 0.1%');
    expect(formatCTR(0.001)).toBe('< 0.1%');
  });

  it('returns two decimal places for values < 1', () => {
    expect(formatCTR(0.5)).toBe('0.50%');
    expect(formatCTR(0.99)).toBe('0.99%');
  });

  it('returns one decimal for values >= 1', () => {
    expect(formatCTR(3.45)).toBe('3.5%');
    expect(formatCTR(5.0)).toBe('5.0%');
    expect(formatCTR(10)).toBe('10.0%');
  });

  it('handles exactly 0.1 (boundary — not strictly less)', () => {
    // 0.1 is NOT < 0.1, so it falls into the val < 1 branch
    expect(formatCTR(0.1)).toBe('0.10%');
  });

  it('handles exactly 1 (boundary)', () => {
    expect(formatCTR(1)).toBe('1.0%');
  });

  it('handles negative values (data anomaly — treated as < 0.1)', () => {
    // Negative CTR is < 0.1, so formatCTR returns '< 0.1%'
    // This is arguably a bug: negative CTR should be displayed as-is
    expect(formatCTR(-1)).toBe('< 0.1%');
  });

  it('handles Infinity', () => {
    // Infinity is truthy, not < 0.1, not < 1, so falls to toFixed branch
    // Infinity.toFixed(1) = "Infinity" — reveals a display bug path
    const result = formatCTR(Infinity);
    expect(result).toBe('Infinity%');
  });
});

// ── formatTrendArrow ─────────────────────────────────────────────────────────

describe('formatTrendArrow', () => {
  it('returns ↑ for increasing', () => {
    expect(formatTrendArrow('increasing')).toBe('↑');
    expect(formatTrendArrow('slightly_increasing')).toBe('↑');
  });

  it('returns ↓ for decreasing', () => {
    expect(formatTrendArrow('decreasing')).toBe('↓');
    expect(formatTrendArrow('slightly_decreasing')).toBe('↓');
  });

  it('returns → for stable/unknown', () => {
    expect(formatTrendArrow('stable')).toBe('→');
    expect(formatTrendArrow(undefined)).toBe('→');
    expect(formatTrendArrow(null)).toBe('→');
    expect(formatTrendArrow('')).toBe('→');
  });
});

// ── formatTrendWord ──────────────────────────────────────────────────────────

describe('formatTrendWord', () => {
  it('maps all known trend values', () => {
    expect(formatTrendWord('increasing')).toBe('Growing');
    expect(formatTrendWord('slightly_increasing')).toBe('Slightly Growing');
    expect(formatTrendWord('slightly_decreasing')).toBe('Slightly Declining');
    expect(formatTrendWord('decreasing')).toBe('Declining');
    expect(formatTrendWord('no_baseline')).toBe('New');
    expect(formatTrendWord('insufficient_data')).toBe('Insufficient Data');
  });

  it('defaults to "Stable" for unknown/null/undefined', () => {
    expect(formatTrendWord('stable')).toBe('Stable');
    expect(formatTrendWord(undefined)).toBe('Stable');
    expect(formatTrendWord(null)).toBe('Stable');
  });
});

// ── formatTrendColor ─────────────────────────────────────────────────────────

describe('formatTrendColor', () => {
  it('returns success color for positive trends', () => {
    expect(formatTrendColor('increasing')).toBe('var(--success)');
    expect(formatTrendColor('slightly_increasing')).toBe('var(--success)');
  });

  it('returns warning/critical for negative trends', () => {
    expect(formatTrendColor('slightly_decreasing')).toBe('var(--sev-medium)');
    expect(formatTrendColor('decreasing')).toBe('var(--sev-critical)');
  });

  it('returns tertiary for unknown', () => {
    expect(formatTrendColor('stable')).toBe('var(--text-tertiary)');
    expect(formatTrendColor(null)).toBe('var(--text-tertiary)');
  });
});

// ── formatHealthExplain ──────────────────────────────────────────────────────

describe('formatHealthExplain', () => {
  it('returns appropriate messages for all score ranges', () => {
    expect(formatHealthExplain(80)).toContain('keep reinforcing');
    expect(formatHealthExplain(95)).toContain('keep reinforcing');
    expect(formatHealthExplain(65)).toContain('few targeted fixes');
    expect(formatHealthExplain(79)).toContain('few targeted fixes');
    expect(formatHealthExplain(50)).toContain('not compelling enough');
    expect(formatHealthExplain(64)).toContain('not compelling enough');
    expect(formatHealthExplain(35)).toContain('biggest lever');
    expect(formatHealthExplain(49)).toContain('biggest lever');
  });

  it('returns lowest-tier message for very low scores', () => {
    expect(formatHealthExplain(0)).toContain('competitors instead');
    expect(formatHealthExplain(34)).toContain('competitors instead');
  });

  it('handles negative scores (anomaly)', () => {
    expect(formatHealthExplain(-10)).toContain('competitors instead');
  });

  it('handles NaN score', () => {
    // NaN fails all >= comparisons, falls through to default
    expect(formatHealthExplain(NaN)).toContain('competitors instead');
  });
});

// ── formatGreeting ───────────────────────────────────────────────────────────

describe('formatGreeting', () => {
  it('returns morning for hours 0-11', () => {
    expect(formatGreeting(0)).toBe('Good morning');
    expect(formatGreeting(6)).toBe('Good morning');
    expect(formatGreeting(11)).toBe('Good morning');
  });

  it('returns afternoon for hours 12-16', () => {
    expect(formatGreeting(12)).toBe('Good afternoon');
    expect(formatGreeting(16)).toBe('Good afternoon');
  });

  it('returns evening for hours 17+', () => {
    expect(formatGreeting(17)).toBe('Good evening');
    expect(formatGreeting(23)).toBe('Good evening');
  });
});

// ── formatDynamicGreeting ────────────────────────────────────────────────────

describe('formatDynamicGreeting', () => {
  const baseKpis = { impressions: 1000, clicks: 50, ctr: 5, positionDelta: 0 };
  const baseRanked = [];
  const baseMeta = {};

  it('returns impression-change greeting when delta >= 20', () => {
    const deltas = { impressions: { delta: 25 }, ctr: { delta: 5 } };
    const result = formatDynamicGreeting(10, baseKpis, baseRanked, deltas, baseMeta);
    expect(result).toContain('jumped');
    expect(result).toContain('25%');
  });

  it('returns impression-drop greeting when delta <= -20', () => {
    const deltas = { impressions: { delta: -30 }, ctr: { delta: 5 } };
    const result = formatDynamicGreeting(10, baseKpis, baseRanked, deltas, baseMeta);
    expect(result).toContain('dropped');
    expect(result).toContain('30%');
  });

  it('returns CTR greeting when CTR delta >= 15', () => {
    const deltas = { impressions: { delta: 5 }, ctr: { delta: 20 } };
    const result = formatDynamicGreeting(10, baseKpis, baseRanked, deltas, baseMeta);
    expect(result).toContain('CTR');
    expect(result).toContain('improved');
  });

  it('returns position greeting when positionDelta is significant', () => {
    const kpis = { ...baseKpis, positionDelta: 3 };
    const result = formatDynamicGreeting(10, kpis, baseRanked, null, baseMeta);
    expect(result).toContain('slipped');
    expect(result).toContain('3.0');
  });

  it('returns position improvement when positionDelta is negative', () => {
    const kpis = { ...baseKpis, positionDelta: -2.5 };
    const result = formatDynamicGreeting(10, kpis, baseRanked, null, baseMeta);
    expect(result).toContain('climbed');
  });

  it('returns tasks greeting when there are active tasks', () => {
    const ranked = [{ status: 'in_progress' }, { status: 'active' }];
    const kpis = { ...baseKpis, positionDelta: 0 };
    const result = formatDynamicGreeting(10, kpis, ranked, null, baseMeta);
    expect(result).toContain('2 tasks');
    expect(result).toContain('momentum');
  });

  it('returns critical issue greeting when new critical tasks exist', () => {
    const ranked = [{ severity: 'critical', status: 'generated' }];
    const kpis = { ...baseKpis, positionDelta: 0 };
    const result = formatDynamicGreeting(10, kpis, ranked, null, baseMeta);
    expect(result).toContain('critical');
    expect(result).toContain('emerged');
  });

  it('returns default greeting for steady state', () => {
    const kpis = { ...baseKpis, positionDelta: 0 };
    const result = formatDynamicGreeting(10, kpis, [], null, baseMeta);
    expect(result).toContain('Steady week');
  });

  it('handles null wowDeltas gracefully', () => {
    const result = formatDynamicGreeting(10, baseKpis, [], null, baseMeta);
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('handles NaN deltas (Math.abs(NaN) >= 20 is false)', () => {
    const deltas = { impressions: { delta: NaN }, ctr: { delta: NaN } };
    const kpis = { ...baseKpis, positionDelta: 0 };
    const result = formatDynamicGreeting(10, kpis, [], deltas, baseMeta);
    expect(result).toContain('Steady week');
  });
});

// ── getAllIntentCounts ────────────────────────────────────────────────────────

describe('getAllIntentCounts', () => {
  it('extracts counts from flat number distribution', () => {
    const dist = { transactional: 10, commercial: 20, informational: 30 };
    const result = getAllIntentCounts(dist);
    expect(result).toEqual({ transactional: 10, commercial: 20, informational: 30 });
  });

  it('extracts counts from nested object distribution', () => {
    const dist = {
      transactional: { count: 5, examples: [] },
      commercial: { count: 8 },
      informational: { count: 15 },
    };
    const result = getAllIntentCounts(dist);
    expect(result).toEqual({ transactional: 5, commercial: 8, informational: 15 });
  });

  it('handles missing keys (defaults to 0)', () => {
    const result = getAllIntentCounts({});
    expect(result).toEqual({ transactional: 0, commercial: 0, informational: 0 });
  });

  it('handles mixed flat and nested', () => {
    const dist = {
      transactional: 10,
      commercial: { count: 5 },
      informational: 0,
    };
    const result = getAllIntentCounts(dist);
    expect(result).toEqual({ transactional: 10, commercial: 5, informational: 0 });
  });
});

// ── formatJourneyStrength ────────────────────────────────────────────────────

describe('formatJourneyStrength', () => {
  it('returns "conversion" when bottom > top', () => {
    expect(formatJourneyStrength(30, 10)).toBe('conversion');
  });

  it('returns "awareness" when top > 2x bottom', () => {
    expect(formatJourneyStrength(10, 25)).toBe('awareness');
  });

  it('returns "balanced" otherwise', () => {
    expect(formatJourneyStrength(10, 15)).toBe('balanced');
  });

  it('handles zero values', () => {
    expect(formatJourneyStrength(0, 0)).toBe('balanced');
    expect(formatJourneyStrength(0, 1)).toBe('awareness');
  });
});

// ── formatWowDelta ───────────────────────────────────────────────────────────

describe('formatWowDelta', () => {
  it('returns "New" span for null', () => {
    expect(formatWowDelta(null)).toContain('wow-new');
    expect(formatWowDelta(null)).toContain('New');
  });

  it('returns "New" span for undefined', () => {
    expect(formatWowDelta(undefined)).toContain('New');
  });

  it('returns positive class for positive delta', () => {
    expect(formatWowDelta(12.3)).toContain('positive');
    expect(formatWowDelta(12.3)).toContain('+12.3%');
  });

  it('returns negative class for negative delta', () => {
    expect(formatWowDelta(-5.7)).toContain('negative');
    expect(formatWowDelta(-5.7)).toContain('-5.7%');
  });

  it('returns positive class for zero', () => {
    expect(formatWowDelta(0)).toContain('positive');
    expect(formatWowDelta(0)).toContain('+0.0%');
  });

  it('handles NaN (produces NaN% — display bug)', () => {
    const result = formatWowDelta(NaN);
    // NaN >= 0 is false, so class is 'negative'
    expect(result).toContain('negative');
    expect(result).toContain('NaN');
  });
});
