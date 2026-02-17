import { describe, it, expect } from 'vitest';
import { formatDynamicGreeting, formatWowDelta } from '../../src/visualization/cockpit/utils/formatters.mjs';

// ─── Helpers ─────────────────────────────────────────────────────────────

function makeKPIs(overrides = {}) {
  return {
    clicks: 100,
    impressions: 5000,
    ctr: 2,
    position: 10,
    positionDelta: 0,
    ...overrides,
  };
}

function makeRanked(items = []) {
  return items;
}

function makeMeta(overrides = {}) {
  return { dateRange: 'Jan 1 - Jan 14', timestamp: '2025-01-14', ...overrides };
}

// ─── formatDynamicGreeting — null-safety ─────────────────────────────────

describe('formatDynamicGreeting', () => {
  it('returns greeting without crash when wowDeltas is null', () => {
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), null, makeMeta());
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns greeting without crash when wowDeltas is undefined', () => {
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), undefined, makeMeta());
    expect(typeof result).toBe('string');
  });

  it('returns greeting when wowDeltas has null deltas', () => {
    const wowDeltas = {
      clicks: { current: 100, previous: 0, delta: null },
      impressions: { current: 500, previous: 0, delta: null },
      ctr: { current: 5, previous: 0, delta: null },
      position: { current: 10, previous: 0, delta: null },
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), wowDeltas, makeMeta());
    expect(typeof result).toBe('string');
    // Should NOT contain NaN or undefined
    expect(result).not.toContain('NaN');
    expect(result).not.toContain('undefined');
  });

  it('handles significant impression increase', () => {
    const wowDeltas = {
      clicks: { current: 100, previous: 80, delta: 25 },
      impressions: { current: 5000, previous: 3000, delta: 66 },
      ctr: { current: 5, previous: 4, delta: 10 },
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), wowDeltas, makeMeta());
    expect(result).toContain('Impressions');
    expect(result).toContain('jumped');
  });

  it('handles significant CTR drop', () => {
    const wowDeltas = {
      clicks: { current: 100, previous: 110, delta: -9 },
      impressions: { current: 5000, previous: 5100, delta: -2 },
      ctr: { current: 3, previous: 5, delta: -40 },
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), wowDeltas, makeMeta());
    expect(result).toContain('CTR');
    expect(result).toContain('dropped');
  });

  it('falls back to default when no significant WoW changes', () => {
    const wowDeltas = {
      clicks: { current: 100, previous: 99, delta: 1 },
      impressions: { current: 5000, previous: 4950, delta: 1 },
      ctr: { current: 5, previous: 5, delta: 0 },
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), wowDeltas, makeMeta());
    expect(typeof result).toBe('string');
    // Should be one of the fallback greetings (position, tasks, critical, missed, default)
    expect(result).toContain('Good morning');
  });

  it('handles wowDeltas with missing metric keys', () => {
    // Only impressions — no clicks or ctr keys at all
    const wowDeltas = {
      impressions: { current: 5000, previous: 3000, delta: 66 },
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), wowDeltas, makeMeta());
    expect(typeof result).toBe('string');
    expect(result).not.toContain('undefined');
  });
});

// ─── formatWowDelta ──────────────────────────────────────────────────────

describe('formatWowDelta', () => {
  it('returns "New" for null delta', () => {
    const html = formatWowDelta(null);
    expect(html).toContain('New');
  });

  it('returns "New" for undefined delta', () => {
    const html = formatWowDelta(undefined);
    expect(html).toContain('New');
  });

  it('shows positive delta with +', () => {
    const html = formatWowDelta(15.3);
    expect(html).toContain('+15.3%');
    expect(html).toContain('positive');
  });

  it('shows negative delta without +', () => {
    const html = formatWowDelta(-8.7);
    expect(html).toContain('-8.7%');
    expect(html).toContain('negative');
  });

  it('shows zero as positive', () => {
    const html = formatWowDelta(0);
    expect(html).toContain('+0.0%');
    expect(html).toContain('positive');
  });
});
