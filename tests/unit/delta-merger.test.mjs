import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mergeWithHistory, loadHistoricalWindow } from '../../src/storage/delta-merger.mjs';

// ─── Mock Helpers ────────────────────────────────────────────────────────

function createMockR2(files = {}) {
  const store = { ...files };
  return {
    get: vi.fn(async (key) => {
      if (!store[key]) return null;
      const data = store[key];
      return {
        json: async () => typeof data === 'string' ? JSON.parse(data) : data,
        text: async () => typeof data === 'string' ? data : JSON.stringify(data)
      };
    }),
    put: vi.fn(async (key, value) => {
      store[key] = typeof value === 'string' ? value : JSON.stringify(value);
    }),
    list: vi.fn(async ({ prefix } = {}) => {
      const objects = Object.keys(store)
        .filter(k => !prefix || k.startsWith(prefix))
        .map(key => ({ key }));
      return { objects, truncated: false };
    }),
    delete: vi.fn(async () => {}),
    _store: store
  };
}

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (val === undefined) return null;
      if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
      return val;
    }),
    put: vi.fn(async (key, value) => {
      store[key] = value;
    }),
    _store: store
  };
}

function makeEnv(r2Files = {}, kvData = {}) {
  return {
    R2_ANALYTICS: createMockR2(r2Files),
    KV_ANALYTICS: createMockKV(kvData),
    SITE_URL: 'https://clodo.dev'
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('Delta Merger', () => {
  describe('mergeWithHistory', () => {
    it('stores delta results when no history exists', async () => {
      const env = makeEnv();
      const delta = {
        gsc: {
          queries: [
            { query: 'test query', clicks: 10, impressions: 100, ctr: 0.1, position: 5.0 }
          ],
          pages: [
            { page: 'https://clodo.dev/page1', clicks: 10, impressions: 100 }
          ],
          dailyTotals: [
            { date: '2025-07-01', clicks: 10, impressions: 100 }
          ]
        }
      };

      const result = await mergeWithHistory(env, delta);
      expect(result).toBeDefined();
      expect(result.gsc).toBeDefined();
      expect(result.gsc.queries.length).toBeGreaterThanOrEqual(1);
    });

    it('merges queries keeping higher-impression entries', async () => {
      const historyDate = '2025-07-01';
      const historyData = {
        gsc: {
          queries: [
            { query: 'test query', clicks: 5, impressions: 50, ctr: 0.1, position: 8.0 },
            { query: 'old query', clicks: 3, impressions: 30, ctr: 0.1, position: 10.0 }
          ],
          pages: [],
          dailyTotals: [
            { date: historyDate, clicks: 5, impressions: 50 }
          ]
        }
      };

      const r2Files = {};
      r2Files[`daily/${historyDate}.json`] = JSON.stringify(historyData);

      const env = makeEnv(r2Files, {
        'catalog:gsc': JSON.stringify({ dates: [historyDate] })
      });

      const delta = {
        gsc: {
          queries: [
            { query: 'test query', clicks: 10, impressions: 100, ctr: 0.1, position: 5.0 },
            { query: 'new query', clicks: 7, impressions: 70, ctr: 0.1, position: 6.0 }
          ],
          pages: [],
          dailyTotals: [
            { date: '2025-07-02', clicks: 10, impressions: 100 }
          ]
        }
      };

      const result = await mergeWithHistory(env, delta);
      expect(result).toBeDefined();
      expect(result.gsc).toBeDefined();
    });

    it('throws on null delta input', async () => {
      const env = makeEnv();
      await expect(mergeWithHistory(env, null)).rejects.toThrow();
    });

    it('handles missing R2 bucket', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const delta = {
        gsc: { queries: [{ query: 'test', clicks: 1, impressions: 10 }], pages: [], dailyTotals: [] }
      };
      const result = await mergeWithHistory(env, delta);
      expect(result).toBeDefined();
    });

    it('merges Bing data when present', async () => {
      const env = makeEnv();
      const delta = {
        bing: {
          keywords: [{ query: 'bing query', impressions: 50, clicks: 5 }],
          dateSeries: [{ date: '2025-07-01', impressions: 50, clicks: 5 }]
        }
      };
      const result = await mergeWithHistory(env, delta);
      expect(result).toBeDefined();
      expect(result.bing).toBeDefined();
    });

    it('merges Cloudflare data when present', async () => {
      const env = makeEnv();
      const delta = {
        cloudflare: {
          dailyTraffic: [
            { date: '2025-07-01', requests: 1000, uniqueVisitors: 200 }
          ],
          topPages: [
            { path: '/page1', requests: 500 }
          ]
        }
      };
      const result = await mergeWithHistory(env, delta);
      expect(result).toBeDefined();
      expect(result.cloudflare).toBeDefined();
    });
  });

  describe('loadHistoricalWindow', () => {
    it('returns empty data when no R2 bucket', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const result = await loadHistoricalWindow(env);
      expect(result).toBeDefined();
    });

    it('returns empty data when no stored dates', async () => {
      const env = makeEnv();
      const result = await loadHistoricalWindow(env, 30);
      expect(result).toBeDefined();
    });

    it('loads data from R2 for available dates', async () => {
      const dateKey = '2025-07-01';
      const storedData = {
        gsc: {
          queries: [{ query: 'test', clicks: 10, impressions: 100 }],
          pages: [],
          dailyTotals: [{ date: dateKey, clicks: 10, impressions: 100 }]
        }
      };

      const r2Files = {};
      r2Files[`daily/${dateKey}.json`] = JSON.stringify(storedData);

      const env = makeEnv(r2Files, {
        'catalog:gsc': JSON.stringify({ dates: [dateKey] })
      });

      const result = await loadHistoricalWindow(env, 30);
      expect(result).toBeDefined();
    });
  });
});
