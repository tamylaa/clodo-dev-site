import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  LIFECYCLE_CONFIG, getISOWeekKey, parseISOWeek, groupByWeek
} from '../../src/storage/data-lifecycle.mjs';

// ─── Exported Helper Tests ──────────────────────────────────────────────

describe('Data Lifecycle — Exported Helpers', () => {
  describe('LIFECYCLE_CONFIG', () => {
    it('has expected tier boundaries', () => {
      expect(LIFECYCLE_CONFIG.hotDays).toBe(90);
      expect(LIFECYCLE_CONFIG.warmDays).toBe(365);
      expect(LIFECYCLE_CONFIG.coldDays).toBe(1095);
    });

    it('has expected query limits', () => {
      expect(LIFECYCLE_CONFIG.weeklyTopQueries).toBe(200);
      expect(LIFECYCLE_CONFIG.weeklyTopPages).toBe(100);
      expect(LIFECYCLE_CONFIG.monthlyTopQueries).toBe(100);
      expect(LIFECYCLE_CONFIG.monthlyTopPages).toBe(50);
      expect(LIFECYCLE_CONFIG.yearlyTopQueries).toBe(50);
      expect(LIFECYCLE_CONFIG.yearlyTopPages).toBe(25);
    });
  });

  describe('getISOWeekKey', () => {
    it('returns ISO week for a Monday', () => {
      // 2026-01-05 is a Monday → Week 2
      const key = getISOWeekKey('2026-01-05');
      expect(key).toMatch(/^\d{4}-W\d{2}$/);
    });

    it('same week for consecutive weekdays', () => {
      const mon = getISOWeekKey('2026-01-05');
      const fri = getISOWeekKey('2026-01-09');
      expect(mon).toBe(fri);
    });

    it('different weeks across weekend boundary', () => {
      const fri = getISOWeekKey('2026-01-09');
      const nextMon = getISOWeekKey('2026-01-12');
      expect(fri).not.toBe(nextMon);
    });

    it('handles year boundary (late Dec / early Jan)', () => {
      const result = getISOWeekKey('2025-12-31');
      expect(result).toMatch(/^\d{4}-W\d{2}$/);
    });
  });

  describe('parseISOWeek', () => {
    it('parses valid week key to a Date', () => {
      const date = parseISOWeek('2026-W02');
      expect(date).toBeInstanceOf(Date);
      expect(date.getFullYear()).toBe(2026);
    });

    it('returns null for invalid format', () => {
      expect(parseISOWeek('not-a-week')).toBeNull();
      expect(parseISOWeek('2026-02')).toBeNull();
      expect(parseISOWeek('')).toBeNull();
    });

    it('roundtrips with getISOWeekKey', () => {
      const weekKey = getISOWeekKey('2026-03-15');
      const date = parseISOWeek(weekKey);
      expect(date).toBeInstanceOf(Date);
      // The parsed date should produce the same week key
      const roundtripped = getISOWeekKey(date.toISOString().split('T')[0]);
      expect(roundtripped).toBe(weekKey);
    });
  });

  describe('groupByWeek', () => {
    it('groups dates by ISO week', () => {
      const dates = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-12', '2026-01-13'];
      const groups = groupByWeek(dates);
      const keys = Object.keys(groups);
      expect(keys.length).toBe(2); // Two different weeks
      // First week should have 3 dates, second should have 2
      const firstWeek = groups[keys[0]];
      const secondWeek = groups[keys[1]];
      expect(firstWeek.length).toBe(3);
      expect(secondWeek.length).toBe(2);
    });

    it('handles empty array', () => {
      expect(Object.keys(groupByWeek([])).length).toBe(0);
    });

    it('single date produces one group', () => {
      const groups = groupByWeek(['2026-01-15']);
      expect(Object.keys(groups).length).toBe(1);
    });
  });
});

// ─── runLifecycle Integration ──────────────────────────────────────────────

describe('Data Lifecycle — runLifecycle', () => {
  it('returns error when no R2 bucket available', async () => {
    const { runLifecycle } = await import('../../src/storage/data-lifecycle.mjs');
    const env = { KV_ANALYTICS: { put: vi.fn(), get: vi.fn(async () => null) } };
    const result = await runLifecycle(env);
    expect(result.error).toBeDefined();
    expect(result.skipped).toBe(true);
  });

  it('runs dry run without errors', async () => {
    const { runLifecycle } = await import('../../src/storage/data-lifecycle.mjs');

    const mockR2 = {
      list: vi.fn(async () => ({ objects: [], truncated: false })),
      get: vi.fn(async () => null),
      put: vi.fn(async () => {}),
      delete: vi.fn(async () => {})
    };
    const mockKV = {
      put: vi.fn(async () => {}),
      get: vi.fn(async () => null)
    };

    const env = { R2_ANALYTICS: mockR2, KV_ANALYTICS: mockKV };
    const result = await runLifecycle(env, { dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.weeklyRollups).toBeDefined();
    expect(result.monthlyRollups).toBeDefined();
    expect(result.yearlyRollups).toBeDefined();
    expect(result.errors).toEqual([]);
  });
});

// ─── getStorageReport ──────────────────────────────────────────────────────

describe('Data Lifecycle — getStorageReport', () => {
  it('returns null without R2', async () => {
    const { getStorageReport } = await import('../../src/storage/data-lifecycle.mjs');
    const result = await getStorageReport({ KV_ANALYTICS: { get: vi.fn(async () => null) } });
    expect(result).toBeNull();
  });

  it('returns structured report with R2', async () => {
    const { getStorageReport } = await import('../../src/storage/data-lifecycle.mjs');
    const mockR2 = {
      list: vi.fn(async () => ({ objects: [], truncated: false }))
    };
    const mockKV = { get: vi.fn(async () => null) };
    const result = await getStorageReport({ R2_ANALYTICS: mockR2, KV_ANALYTICS: mockKV });
    expect(result).not.toBeNull();
    expect(result.timestamp).toBeDefined();
    expect(result.sources).toHaveProperty('gsc');
    expect(result.sources).toHaveProperty('bing');
    expect(result.sources).toHaveProperty('cloudflare');
  });
});
