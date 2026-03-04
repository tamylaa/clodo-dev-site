/**
 * Data Service (R2 Storage) — Tests
 *
 * Validates R2-backed time-series analytics storage:
 * - Multi-tenant key prefixing
 * - Historical GSC data retrieval and date filtering
 * - Top queries aggregation with average position calculation
 * - Daily metrics retrieval and sorting
 * - Data sufficiency checks
 * - Graceful degradation when R2 bucket is missing
 * - Individual object parse failure isolation
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataService } from '../../src/storage/data-service.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function createMockR2(files = {}) {
  return {
    list: vi.fn(async ({ prefix, limit }) => {
      const objects = Object.keys(files)
        .filter(k => k.startsWith(prefix || ''))
        .slice(0, limit || 1000)
        .map(key => ({ key }));
      return { objects, truncated: false };
    }),
    get: vi.fn(async (key) => {
      if (!files[key]) return null;
      return { json: async () => files[key] };
    }),
    put: vi.fn(async () => {}),
  };
}

function createEnv(files = {}, options = {}) {
  return { R2_ANALYTICS: options.noR2 ? undefined : createMockR2(files) };
}

// ── Key Prefixing ────────────────────────────────────────────────────────────

describe('DataService — Key Prefixing', () => {
  it('uses flat keys when no siteId provided', () => {
    const ds = new DataService(createEnv());
    expect(ds._key('gsc/daily/')).toBe('gsc/daily/');
  });

  it('prefixes keys with siteId when provided', () => {
    const ds = new DataService(createEnv(), { siteId: 'clodo-dev' });
    expect(ds._key('gsc/daily/')).toBe('clodo-dev/gsc/daily/');
  });

  it('uses empty string for missing siteId', () => {
    const ds = new DataService(createEnv(), {});
    expect(ds._key('test')).toBe('test');
  });
});

// ── getHistoricalGSCData ─────────────────────────────────────────────────────

describe('DataService.getHistoricalGSCData', () => {
  it('returns empty array when R2 bucket missing', async () => {
    const ds = new DataService(createEnv({}, { noR2: true }));
    expect(await ds.getHistoricalGSCData()).toEqual([]);
  });

  it('returns sorted data within date range', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 2);
    const d2 = new Date(today); d2.setDate(d2.getDate() - 5);
    const d3 = new Date(today); d3.setDate(d3.getDate() - 100); // too old

    const files = {
      'gsc/daily/d1.json': { date: d1.toISOString(), clicks: 100 },
      'gsc/daily/d2.json': { date: d2.toISOString(), clicks: 50 },
      'gsc/daily/d3.json': { date: d3.toISOString(), clicks: 10 },
    };
    const ds = new DataService(createEnv(files));
    const result = await ds.getHistoricalGSCData(30);

    expect(result).toHaveLength(2);
    expect(result[0].clicks).toBe(50); // older first (sorted ascending)
    expect(result[1].clicks).toBe(100);
  });

  it('returns empty array on R2 list error', async () => {
    const env = createEnv();
    env.R2_ANALYTICS.list.mockRejectedValue(new Error('R2 down'));
    const ds = new DataService(env);
    expect(await ds.getHistoricalGSCData()).toEqual([]);
  });

  it('skips individual objects that fail to parse', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 1);
    const files = {
      'gsc/daily/good.json': { date: d1.toISOString(), clicks: 42 },
    };
    const env = createEnv(files);
    // Add a bad object that will fail
    env.R2_ANALYTICS.list.mockResolvedValue({
      objects: [{ key: 'gsc/daily/bad.json' }, { key: 'gsc/daily/good.json' }],
    });
    env.R2_ANALYTICS.get.mockImplementation(async (key) => {
      if (key.includes('bad')) return { json: async () => { throw new Error('corrupt'); } };
      return { json: async () => files['gsc/daily/good.json'] };
    });

    const ds = new DataService(env);
    const result = await ds.getHistoricalGSCData(30);
    expect(result).toHaveLength(1);
    expect(result[0].clicks).toBe(42);
  });

  it('uses siteId prefix in R2 list', async () => {
    const env = createEnv();
    const ds = new DataService(env, { siteId: 'tenant-a' });
    await ds.getHistoricalGSCData(7);
    expect(env.R2_ANALYTICS.list).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: 'tenant-a/gsc/daily/' })
    );
  });
});

// ── getTopQueriesOverTime ────────────────────────────────────────────────────

describe('DataService.getTopQueriesOverTime', () => {
  it('returns empty when R2 missing', async () => {
    const ds = new DataService(createEnv({}, { noR2: true }));
    expect(await ds.getTopQueriesOverTime()).toEqual([]);
  });

  it('aggregates queries across days and calculates average position', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 1);
    const d2 = new Date(today); d2.setDate(d2.getDate() - 2);

    const files = {
      'gsc/queries/d1.json': {
        date: d1.toISOString(),
        queries: [
          { query: 'test', clicks: 10, impressions: 100, position: 3 },
          { query: 'other', clicks: 5, impressions: 50, position: 8 },
        ],
      },
      'gsc/queries/d2.json': {
        date: d2.toISOString(),
        queries: [
          { query: 'test', clicks: 15, impressions: 200, position: 5 },
        ],
      },
    };

    const ds = new DataService(createEnv(files));
    const result = await ds.getTopQueriesOverTime(30, 10);

    const testQuery = result.find(q => q.query === 'test');
    expect(testQuery.total_clicks).toBe(25);
    expect(testQuery.total_impressions).toBe(300);
    expect(testQuery.avg_position).toBe(4); // (3+5)/2
    expect(testQuery.days_present).toBe(2);
  });

  it('limits results to specified count', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 1);
    const queries = Array.from({ length: 50 }, (_, i) => ({
      query: `q${i}`, clicks: i, impressions: i * 10, position: i,
    }));
    const files = {
      'gsc/queries/d1.json': { date: d1.toISOString(), queries },
    };

    const ds = new DataService(createEnv(files));
    const result = await ds.getTopQueriesOverTime(30, 5);
    expect(result).toHaveLength(5);
  });

  it('sorts by total impressions descending', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 1);
    const files = {
      'gsc/queries/d1.json': {
        date: d1.toISOString(),
        queries: [
          { query: 'low', clicks: 1, impressions: 10, position: 1 },
          { query: 'high', clicks: 1, impressions: 1000, position: 1 },
        ],
      },
    };

    const ds = new DataService(createEnv(files));
    const result = await ds.getTopQueriesOverTime(30);
    expect(result[0].query).toBe('high');
  });
});

// ── getDailyMetrics ──────────────────────────────────────────────────────────

describe('DataService.getDailyMetrics', () => {
  it('returns empty when R2 missing', async () => {
    const ds = new DataService(createEnv({}, { noR2: true }));
    expect(await ds.getDailyMetrics()).toEqual([]);
  });

  it('maps R2 field names to dashboard field names', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 1);
    const files = {
      'gsc/daily/d1.json': {
        date: d1.toISOString(),
        totalClicks: 500,
        totalImpressions: 10000,
        avgCTR: 5.0,
        avgPosition: 12.3,
        queryCount: 150,
      },
    };

    const ds = new DataService(createEnv(files));
    const result = await ds.getDailyMetrics(7);
    expect(result[0]).toEqual({
      date: d1.toISOString(),
      clicks: 500,
      impressions: 10000,
      ctr: 5.0,
      position: 12.3,
      queries_count: 150,
    });
  });

  it('sorts by date descending (most recent first)', async () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 1);
    const d2 = new Date(today); d2.setDate(d2.getDate() - 3);
    const files = {
      'gsc/daily/d2.json': { date: d2.toISOString(), totalClicks: 10, totalImpressions: 100, avgCTR: 10, avgPosition: 5, queryCount: 5 },
      'gsc/daily/d1.json': { date: d1.toISOString(), totalClicks: 20, totalImpressions: 200, avgCTR: 10, avgPosition: 5, queryCount: 10 },
    };

    const ds = new DataService(createEnv(files));
    const result = await ds.getDailyMetrics(7);
    expect(result[0].clicks).toBe(20); // more recent first
  });
});

// ── hasSufficientData ────────────────────────────────────────────────────────

describe('DataService.hasSufficientData', () => {
  it('returns false when R2 missing', async () => {
    const ds = new DataService(createEnv({}, { noR2: true }));
    expect(await ds.hasSufficientData()).toBe(false);
  });

  it('returns false when fewer objects than minDays', async () => {
    const env = createEnv();
    env.R2_ANALYTICS.list.mockResolvedValue({
      objects: [
        { key: 'gsc/daily/2026-03-03.json' },
        { key: 'gsc/daily/2026-03-02.json' },
      ],
    });
    const ds = new DataService(env);
    expect(await ds.hasSufficientData(7)).toBe(false);
  });

  it('returns false on R2 error', async () => {
    const env = createEnv();
    env.R2_ANALYTICS.list.mockRejectedValue(new Error('fail'));
    const ds = new DataService(env);
    expect(await ds.hasSufficientData()).toBe(false);
  });
});

// ── getLatestDataDate ────────────────────────────────────────────────────────

describe('DataService.getLatestDataDate', () => {
  it('returns null when R2 missing', async () => {
    const ds = new DataService(createEnv({}, { noR2: true }));
    expect(await ds.getLatestDataDate()).toBeNull();
  });

  it('extracts date from latest R2 object key', async () => {
    const env = createEnv();
    env.R2_ANALYTICS.list.mockResolvedValue({
      objects: [{ key: 'gsc/daily/2026-03-01.json' }],
    });
    const ds = new DataService(env);
    expect(await ds.getLatestDataDate()).toBe('2026-03-01');
  });

  it('returns null when no objects exist', async () => {
    const env = createEnv();
    env.R2_ANALYTICS.list.mockResolvedValue({ objects: [] });
    const ds = new DataService(env);
    expect(await ds.getLatestDataDate()).toBeNull();
  });

  it('returns null on error', async () => {
    const env = createEnv();
    env.R2_ANALYTICS.list.mockRejectedValue(new Error('fail'));
    const ds = new DataService(env);
    expect(await ds.getLatestDataDate()).toBeNull();
  });
});
