import { describe, it, expect } from 'vitest';
import { formatDynamicGreeting } from '../../src/visualization/cockpit/utils/formatters.mjs';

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
  it('returns greeting without crash when periodKPIs is null', () => {
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), null, makeMeta());
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns greeting without crash when periodKPIs is undefined', () => {
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), undefined, makeMeta());
    expect(typeof result).toBe('string');
  });

  it('returns greeting when periodKPIs has null delta fields', () => {
    const periodKPIs = {
      clicks: 100,
      impressions: 500,
      ctr: 5,
      position: 10,
      clicksDelta: null,
      impressionsDelta: null,
      ctrDelta: null,
      positionDelta: null,
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), periodKPIs, makeMeta());
    expect(typeof result).toBe('string');
    // Should NOT contain NaN or undefined
    expect(result).not.toContain('NaN');
    expect(result).not.toContain('undefined');
  });

  it('handles significant impression increase', () => {
    const periodKPIs = {
      clicks: 100,
      impressions: 5000,
      ctr: 5,
      position: 10,
      clicksDelta: 25,
      impressionsDelta: 66,
      ctrDelta: 10,
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), periodKPIs, makeMeta());
    expect(result).toContain('Impressions');
    expect(result).toContain('jumped');
  });

  it('handles significant CTR drop', () => {
    const periodKPIs = {
      clicks: 100,
      impressions: 5000,
      ctr: 3,
      position: 10,
      clicksDelta: -9,
      impressionsDelta: -2,
      ctrDelta: -40,
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), periodKPIs, makeMeta());
    expect(result).toContain('CTR');
    expect(result).toContain('dropped');
  });

  it('falls back to default when no significant period changes', () => {
    const periodKPIs = {
      clicks: 100,
      impressions: 5000,
      ctr: 5,
      position: 10,
      clicksDelta: 1,
      impressionsDelta: 1,
      ctrDelta: 0,
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), periodKPIs, makeMeta());
    expect(typeof result).toBe('string');
    // Should be one of the fallback greetings (position, tasks, critical, missed, default)
    expect(result).toContain('Good morning');
  });

  it('handles periodKPIs with missing delta keys', () => {
    // Only impressionsDelta — no clicksDelta or ctrDelta keys at all
    const periodKPIs = {
      clicks: 100,
      impressions: 5000,
      impressionsDelta: 66,
    };
    const result = formatDynamicGreeting(10, makeKPIs(), makeRanked(), periodKPIs, makeMeta());
    expect(typeof result).toBe('string');
    expect(result).not.toContain('undefined');
  });
});
