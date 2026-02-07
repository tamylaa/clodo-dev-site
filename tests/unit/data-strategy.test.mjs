import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── Mock Environment ───────────────────────────────────────────────────────

function createMockEnv() {
  const kvStore = {};
  const r2Store = {};

  return {
    KV_ANALYTICS: {
      get: vi.fn(async (key, type) => {
        const val = kvStore[key];
        if (!val) return null;
        return type === 'json' ? JSON.parse(val) : val;
      }),
      put: vi.fn(async (key, value) => {
        kvStore[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }),
      delete: vi.fn(async (key) => { delete kvStore[key]; }),
      list: vi.fn(async ({ prefix, limit, cursor } = {}) => ({
        keys: Object.keys(kvStore)
          .filter(k => !prefix || k.startsWith(prefix))
          .slice(0, limit || 1000)
          .map(name => ({ name })),
        list_complete: true,
        cursor: null
      })),
      _store: kvStore
    },
    R2_ANALYTICS: {
      get: vi.fn(async (key) => {
        const val = r2Store[key];
        if (!val) return null;
        return { json: async () => JSON.parse(val), text: async () => val };
      }),
      put: vi.fn(async (key, value) => {
        r2Store[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }),
      delete: vi.fn(async (key) => { delete r2Store[key]; }),
      list: vi.fn(async ({ prefix, cursor, limit } = {}) => ({
        objects: Object.keys(r2Store)
          .filter(k => !prefix || k.startsWith(prefix))
          .map(key => ({ key, size: r2Store[key].length })),
        truncated: false,
        cursor: null
      })),
      _store: r2Store
    },
    SITE_URL: 'https://test.example.com',
    GOOGLE_SEARCH_CONSOLE_AUTH_METHOD: 'service_account',
    GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY: '{}',
    GOOGLE_SEARCH_CONSOLE_ENABLED: 'true',
    CLOUDFLARE_API_TOKEN: 'test-token',
    CLOUDFLARE_ZONE_ID: 'test-zone'
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// DATA CATALOG TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Data Catalog', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.clearAllMocks();
  });

  describe('getCatalog / updateCatalog', () => {
    it('should return null when no catalog exists', async () => {
      const { getCatalog } = await import('../../src/storage/data-catalog.mjs');
      const result = await getCatalog(env, 'gsc');
      expect(result).toBeNull();
    });

    it('should update and retrieve a catalog', async () => {
      const { getCatalog, updateCatalog } = await import('../../src/storage/data-catalog.mjs');

      await updateCatalog(env, 'gsc', ['2026-01-01', '2026-01-02', '2026-01-03']);

      const catalog = await getCatalog(env, 'gsc');
      expect(catalog).not.toBeNull();
      expect(catalog.earliest).toBe('2026-01-01');
      expect(catalog.latest).toBe('2026-01-03');
      expect(catalog.totalDays).toBe(3);
      expect(catalog.gaps).toHaveLength(0);
    });

    it('should detect gaps in date coverage', async () => {
      const { updateCatalog } = await import('../../src/storage/data-catalog.mjs');

      const catalog = await updateCatalog(env, 'gsc', [
        '2026-01-01', '2026-01-02',
        // Gap: 2026-01-03, 2026-01-04 missing
        '2026-01-05', '2026-01-06'
      ]);

      expect(catalog.gaps).toHaveLength(1);
      expect(catalog.gaps[0].start).toBe('2026-01-03');
      expect(catalog.gaps[0].end).toBe('2026-01-04');
      expect(catalog.gaps[0].days).toBe(2);
    });

    it('should merge new dates with existing catalog', async () => {
      const { updateCatalog, getCatalog } = await import('../../src/storage/data-catalog.mjs');

      await updateCatalog(env, 'gsc', ['2026-01-01', '2026-01-02', '2026-01-03']);
      await updateCatalog(env, 'gsc', ['2026-01-04', '2026-01-05']);

      const catalog = await getCatalog(env, 'gsc');
      expect(catalog.totalDays).toBe(5);
      expect(catalog.earliest).toBe('2026-01-01');
      expect(catalog.latest).toBe('2026-01-05');
      expect(catalog.gaps).toHaveLength(0);
    });
  });

  describe('recordExtraction / getLastExtraction', () => {
    it('should record and retrieve extraction timestamps', async () => {
      const { recordExtraction, getLastExtraction } = await import('../../src/storage/data-catalog.mjs');

      const ts = '2026-02-07T09:00:00.000Z';
      await recordExtraction(env, 'gsc', ts);

      const result = await getLastExtraction(env, 'gsc');
      expect(result).toBe(ts);
    });

    it('should return null for sources with no extraction history', async () => {
      const { getLastExtraction } = await import('../../src/storage/data-catalog.mjs');
      const result = await getLastExtraction(env, 'bing');
      expect(result).toBeNull();
    });
  });

  describe('determineExtractionRange', () => {
    it('should return backfill mode when no data exists', async () => {
      const { determineExtractionRange } = await import('../../src/storage/data-catalog.mjs');
      const range = await determineExtractionRange(env, 'gsc');

      expect(range.mode).toBe('backfill');
      expect(range.startDate).toBeTruthy();
      expect(range.endDate).toBeTruthy();
      expect(range.reason).toContain('full historical backfill');
    });

    it('should return delta mode when recent data exists', async () => {
      const { determineExtractionRange, updateCatalog } = await import('../../src/storage/data-catalog.mjs');

      // Simulate having data up to 3 days ago
      const dates = [];
      for (let i = 30; i >= 3; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        dates.push(d.toISOString().split('T')[0]);
      }
      await updateCatalog(env, 'gsc', dates);

      const range = await determineExtractionRange(env, 'gsc');
      expect(range.mode).toBe('delta');
      expect(range.reason).toContain('Incremental');
    });

    it('should return none when data is up to date', async () => {
      const { determineExtractionRange, updateCatalog } = await import('../../src/storage/data-catalog.mjs');

      // Data up to today minus lag (2 days for GSC)
      const dates = [];
      for (let i = 30; i >= 2; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        dates.push(d.toISOString().split('T')[0]);
      }
      await updateCatalog(env, 'gsc', dates);

      const range = await determineExtractionRange(env, 'gsc');
      expect(range.mode).toBe('none');
    });
  });

  describe('getAllCatalogs / getDataStatus', () => {
    it('should return status for all sources', async () => {
      const { getDataStatus } = await import('../../src/storage/data-catalog.mjs');
      const status = await getDataStatus(env);

      expect(status.sources).toHaveProperty('gsc');
      expect(status.sources).toHaveProperty('bing');
      expect(status.sources).toHaveProperty('cloudflare');
      expect(status.backfill).toBeDefined();
      expect(status.backfill.state).toBe('idle');
    });
  });

  describe('backfill status', () => {
    it('should track backfill state transitions', async () => {
      const { getBackfillStatus, updateBackfillStatus } = await import('../../src/storage/data-catalog.mjs');

      let status = await getBackfillStatus(env);
      expect(status.state).toBe('idle');

      await updateBackfillStatus(env, { state: 'running', progress: 25 });
      status = await getBackfillStatus(env);
      expect(status.state).toBe('running');
      expect(status.progress).toBe(25);

      await updateBackfillStatus(env, { state: 'complete', progress: 100 });
      status = await getBackfillStatus(env);
      expect(status.state).toBe('complete');
    });
  });

  describe('R2 listing', () => {
    it('should list stored dates from R2', async () => {
      const { listStoredDates } = await import('../../src/storage/data-catalog.mjs');

      // Seed R2 with some daily files
      env.R2_ANALYTICS._store['gsc/daily/2026-01-15.json'] = '{}';
      env.R2_ANALYTICS._store['gsc/daily/2026-01-16.json'] = '{}';
      env.R2_ANALYTICS._store['gsc/daily/2026-01-17.json'] = '{}';

      const dates = await listStoredDates(env.R2_ANALYTICS, 'gsc');
      expect(dates).toEqual(['2026-01-15', '2026-01-16', '2026-01-17']);
    });

    it('should list rollup files', async () => {
      const { listRollups } = await import('../../src/storage/data-catalog.mjs');

      env.R2_ANALYTICS._store['gsc/rollups/weekly/2026-W01.json'] = '{}';
      env.R2_ANALYTICS._store['gsc/rollups/weekly/2026-W02.json'] = '{}';

      const rollups = await listRollups(env.R2_ANALYTICS, 'gsc', 'weekly');
      expect(rollups).toEqual(['2026-W01', '2026-W02']);
    });
  });

  describe('helper functions', () => {
    it('should generate date ranges', async () => {
      const { generateDateRange } = await import('../../src/storage/data-catalog.mjs');
      const dates = generateDateRange('2026-01-01', '2026-01-05');
      expect(dates).toEqual([
        '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'
      ]);
    });

    it('should add days to dates', async () => {
      const { addDays } = await import('../../src/storage/data-catalog.mjs');
      expect(addDays('2026-01-30', 3)).toBe('2026-02-02');
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    });

    it('should count days between dates', async () => {
      const { daysBetween } = await import('../../src/storage/data-catalog.mjs');
      expect(daysBetween('2026-01-01', '2026-01-07')).toBe(7);
      expect(daysBetween('2026-01-01', '2026-01-01')).toBe(1);
    });

    it('should detect gaps correctly', async () => {
      const { detectGaps } = await import('../../src/storage/data-catalog.mjs');

      const noGaps = detectGaps(['2026-01-01', '2026-01-02', '2026-01-03']);
      expect(noGaps).toHaveLength(0);

      const withGaps = detectGaps(['2026-01-01', '2026-01-05', '2026-01-10']);
      expect(withGaps).toHaveLength(2);
      expect(withGaps[0].days).toBe(3);
      expect(withGaps[1].days).toBe(4);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// DELTA MERGER TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Delta Merger', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.clearAllMocks();
  });

  describe('mergeWithHistory', () => {
    it('should return delta-only data when no R2 bucket', async () => {
      const { mergeWithHistory } = await import('../../src/storage/delta-merger.mjs');
      const noR2Env = { ...env, R2_ANALYTICS: null };
      const delta = { gsc: { queries: [{ query: 'test' }] } };

      const result = await mergeWithHistory(noR2Env, delta);
      expect(result).toBe(delta);
    });

    it('should merge GSC daily totals from history with fresh data', async () => {
      const { mergeWithHistory } = await import('../../src/storage/delta-merger.mjs');

      // Seed R2 with historical daily files
      const historicalDate = new Date();
      historicalDate.setDate(historicalDate.getDate() - 5);
      const dateStr = historicalDate.toISOString().split('T')[0];

      env.R2_ANALYTICS._store[`gsc/daily/${dateStr}.json`] = JSON.stringify({
        date: dateStr,
        clicks: 10,
        impressions: 500,
        ctr: 0.02,
        position: 15.5
      });

      const freshData = {
        gsc: {
          dailyTotals: [{
            date: new Date().toISOString().split('T')[0],
            clicks: 5,
            impressions: 200,
            ctr: 0.025,
            position: 12.3
          }],
          queries: [{ query: 'fresh-query', impressions: 100, clicks: 5 }],
          pages: [{ page: '/fresh-page', impressions: 80, clicks: 3 }]
        },
        bing: null,
        cloudflare: null
      };

      const result = await mergeWithHistory(env, freshData);
      expect(result.gsc.mergedFromHistory).toBe(true);
      // Should include both historical and fresh daily totals
      expect(result.gsc.dailyTotals.length).toBeGreaterThanOrEqual(1);
    });

    it('should merge Bing date series', async () => {
      const { mergeWithHistory } = await import('../../src/storage/delta-merger.mjs');

      // Historical Bing data
      const histDate = new Date();
      histDate.setDate(histDate.getDate() - 3);
      const dateKey = histDate.toISOString().split('T')[0];

      env.R2_ANALYTICS._store[`bing/daily/${dateKey}.json`] = JSON.stringify({
        dateSeries: [
          { date: dateKey, clicks: 8, impressions: 300 }
        ],
        queries: [{ query: 'old-query', clicks: 5, impressions: 200 }]
      });

      const freshData = {
        gsc: null,
        bing: {
          dateSeries: [
            { date: new Date().toISOString().split('T')[0], clicks: 3, impressions: 150 }
          ],
          queries: [{ query: 'new-query', clicks: 2, impressions: 100 }]
        },
        cloudflare: null
      };

      const result = await mergeWithHistory(env, freshData);
      expect(result.bing.mergedFromHistory).toBe(true);
      expect(result.bing.dateSeries.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('loadHistoricalWindow', () => {
    it('should return null when no R2 bucket', async () => {
      const { loadHistoricalWindow } = await import('../../src/storage/delta-merger.mjs');
      const result = await loadHistoricalWindow({ ...env, R2_ANALYTICS: null });
      expect(result).toBeNull();
    });

    it('should reconstruct data from R2 files', async () => {
      const { loadHistoricalWindow } = await import('../../src/storage/delta-merger.mjs');

      // Seed multiple daily files
      for (let i = 1; i <= 5; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const dk = d.toISOString().split('T')[0];

        env.R2_ANALYTICS._store[`gsc/daily/${dk}.json`] = JSON.stringify({
          date: dk, clicks: i * 10, impressions: i * 100, ctr: 0.01, position: 10
        });
      }

      const result = await loadHistoricalWindow(env, 7);
      expect(result.gsc).not.toBeNull();
      expect(result.gsc.fromHistory).toBe(true);
      expect(result.gsc.dailyTotals.length).toBe(5);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// BACKFILL MANAGER TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Backfill Manager', () => {
  describe('buildChunkPlan', () => {
    it('should split a date range into 30-day chunks', async () => {
      const { buildChunkPlan } = await import('../../src/extractors/backfill-manager.mjs');

      const chunks = buildChunkPlan('2025-01-01', '2025-03-31', 30);

      expect(chunks.length).toBe(3);
      expect(chunks[0].start).toBe('2025-01-01');
      expect(chunks[0].end).toBe('2025-01-30');
      expect(chunks[1].start).toBe('2025-01-31');
      expect(chunks[2].end).toBe('2025-03-31');
    });

    it('should handle a single chunk when range is smaller than chunk size', async () => {
      const { buildChunkPlan } = await import('../../src/extractors/backfill-manager.mjs');

      const chunks = buildChunkPlan('2025-01-01', '2025-01-15', 30);
      expect(chunks.length).toBe(1);
      expect(chunks[0].start).toBe('2025-01-01');
      expect(chunks[0].end).toBe('2025-01-15');
    });

    it('should handle exact chunk boundaries', async () => {
      const { buildChunkPlan } = await import('../../src/extractors/backfill-manager.mjs');

      const chunks = buildChunkPlan('2025-01-01', '2025-01-30', 30);
      expect(chunks.length).toBe(1);
      expect(chunks[0].end).toBe('2025-01-30');
    });
  });

  describe('runBackfillIteration', () => {
    it('should skip when already complete', async () => {
      const { runBackfillIteration } = await import('../../src/extractors/backfill-manager.mjs');
      const env = createMockEnv();

      // Pre-set complete status
      env.KV_ANALYTICS._store['backfill:status'] = JSON.stringify({ state: 'complete', progress: 100 });

      const result = await runBackfillIteration(env);
      expect(result.done).toBe(true);
      expect(result.progress).toBe(100);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// DATA LIFECYCLE TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Data Lifecycle', () => {
  describe('ISO Week helpers', () => {
    it('should compute ISO week keys correctly', async () => {
      const { getISOWeekKey } = await import('../../src/storage/data-lifecycle.mjs');

      // Jan 1, 2026 is a Thursday → Week 1
      const week = getISOWeekKey('2026-01-01');
      expect(week).toMatch(/^2026-W01$/);
    });

    it('should parse ISO week keys back to dates', async () => {
      const { parseISOWeek } = await import('../../src/storage/data-lifecycle.mjs');

      const date = parseISOWeek('2026-W01');
      expect(date).toBeInstanceOf(Date);
      expect(date.getFullYear()).toBe(2026);
    });

    it('should return null for invalid week keys', async () => {
      const { parseISOWeek } = await import('../../src/storage/data-lifecycle.mjs');
      expect(parseISOWeek('invalid')).toBeNull();
      expect(parseISOWeek('2026-W')).toBeNull();
    });

    it('should group dates by week', async () => {
      const { groupByWeek } = await import('../../src/storage/data-lifecycle.mjs');

      const dates = [
        '2026-01-05', '2026-01-06', '2026-01-07', // Same week
        '2026-01-12', '2026-01-13'                  // Next week
      ];

      const groups = groupByWeek(dates);
      const keys = Object.keys(groups);
      expect(keys.length).toBe(2);
    });
  });

  describe('runLifecycle', () => {
    it('should return error when no R2 bucket', async () => {
      const { runLifecycle } = await import('../../src/storage/data-lifecycle.mjs');
      const env = createMockEnv();
      env.R2_ANALYTICS = null;

      const result = await runLifecycle(env);
      expect(result.skipped).toBe(true);
    });

    it('should handle dry run without making changes', async () => {
      const { runLifecycle } = await import('../../src/storage/data-lifecycle.mjs');
      const env = createMockEnv();

      const result = await runLifecycle(env, { dryRun: true });
      expect(result.dryRun).toBe(true);
      expect(result.purged.files).toBe(0);
    });

    it('should run lifecycle with empty R2', async () => {
      const { runLifecycle } = await import('../../src/storage/data-lifecycle.mjs');
      const env = createMockEnv();

      const result = await runLifecycle(env);
      expect(result.weeklyRollups.created).toBe(0);
      expect(result.monthlyRollups.created).toBe(0);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('getStorageReport', () => {
    it('should return storage report for all sources', async () => {
      const { getStorageReport } = await import('../../src/storage/data-lifecycle.mjs');
      const env = createMockEnv();

      // Seed some data
      env.R2_ANALYTICS._store['gsc/daily/2026-01-01.json'] = '{}';
      env.R2_ANALYTICS._store['gsc/daily/2026-01-02.json'] = '{}';
      env.R2_ANALYTICS._store['gsc/rollups/weekly/2025-W40.json'] = '{}';

      const report = await getStorageReport(env);
      expect(report.sources.gsc.hotTier.files).toBe(2);
      expect(report.sources.gsc.warmTier.rollups).toBe(1);
      expect(report.sources.bing.hotTier.files).toBe(0);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// GSC INDEXING TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('GSC URL Inspection', () => {
  describe('detectIndexingChanges', () => {
    it('should detect pages that became deindexed', async () => {
      const { detectIndexingChanges } = await import('../../src/extractors/gsc-indexing.mjs');

      const currentReport = {
        timestamp: '2026-02-07T09:00:00Z',
        results: [
          { url: 'https://test.com/page1', verdict: 'FAIL', indexingState: 'Not indexed', inspectedAt: '2026-02-07' },
          { url: 'https://test.com/page2', verdict: 'PASS', indexingState: 'Indexed', inspectedAt: '2026-02-07' }
        ]
      };

      const previousReports = [{
        timestamp: '2026-02-06T09:00:00Z',
        results: [
          { url: 'https://test.com/page1', verdict: 'PASS', indexingState: 'Indexed' },
          { url: 'https://test.com/page2', verdict: 'PASS', indexingState: 'Indexed' }
        ]
      }];

      const changes = detectIndexingChanges(currentReport, previousReports);
      expect(changes).toHaveLength(1);
      expect(changes[0].url).toBe('https://test.com/page1');
      expect(changes[0].change).toBe('PASS → FAIL');
      expect(changes[0].severity).toBe('critical');
    });

    it('should return empty array when no changes', async () => {
      const { detectIndexingChanges } = await import('../../src/extractors/gsc-indexing.mjs');

      const current = {
        results: [
          { url: 'https://test.com/page1', verdict: 'PASS', indexingState: 'Indexed' }
        ]
      };

      const previous = [{
        results: [
          { url: 'https://test.com/page1', verdict: 'PASS', indexingState: 'Indexed' }
        ]
      }];

      const changes = detectIndexingChanges(current, previous);
      expect(changes).toHaveLength(0);
    });

    it('should handle missing previous data gracefully', async () => {
      const { detectIndexingChanges } = await import('../../src/extractors/gsc-indexing.mjs');

      const changes = detectIndexingChanges({ results: [] }, []);
      expect(changes).toHaveLength(0);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// CLOUDFLARE ERRORS TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Cloudflare Error Tracking', () => {
  it('should return null when credentials missing', async () => {
    const { extractCloudflareErrors } = await import('../../src/extractors/cloudflare-errors.mjs');

    const result = await extractCloudflareErrors({});
    expect(result).toBeNull();
  });

  it('should skip when zone ID is missing', async () => {
    const { extractCloudflareErrors } = await import('../../src/extractors/cloudflare-errors.mjs');

    const result = await extractCloudflareErrors({ CLOUDFLARE_API_TOKEN: 'token' });
    expect(result).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// GSC DATE RANGE OVERRIDES
// ═══════════════════════════════════════════════════════════════════════════

describe('GSC Date Range', () => {
  it('should support explicit start and end date overrides', async () => {
    // We can't easily test the private getDateRange function directly,
    // but we can verify the extractGoogleSearchConsole accepts these options
    const { extractGoogleSearchConsole } = await import('../../src/extractors/gsc.mjs');

    // This will fail auth, but it should accept the options without throwing TypeError
    const env = createMockEnv();
    env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY = JSON.stringify({
      client_email: 'test@test.iam.gserviceaccount.com',
      private_key: 'invalid-key'
    });

    try {
      await extractGoogleSearchConsole(env, {
        startDate: '2024-06-01',
        endDate: '2024-06-30'
      });
    } catch (error) {
      // Expected to fail on auth, but should NOT fail on date range parsing
      expect(error.message).not.toContain('startDate');
      expect(error.message).not.toContain('endDate');
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// INTEGRATION: CATALOG + LIFECYCLE
// ═══════════════════════════════════════════════════════════════════════════

describe('Catalog + Lifecycle Integration', () => {
  it('should rebuild catalog from R2 data', async () => {
    const { rebuildCatalog } = await import('../../src/storage/data-catalog.mjs');
    const env = createMockEnv();

    // Seed R2
    env.R2_ANALYTICS._store['gsc/daily/2026-01-10.json'] = '{}';
    env.R2_ANALYTICS._store['gsc/daily/2026-01-11.json'] = '{}';
    env.R2_ANALYTICS._store['gsc/daily/2026-01-12.json'] = '{}';

    const catalog = await rebuildCatalog(env, env.R2_ANALYTICS, 'gsc');
    expect(catalog).not.toBeNull();
    expect(catalog.totalDays).toBe(3);
    expect(catalog.earliest).toBe('2026-01-10');
    expect(catalog.latest).toBe('2026-01-12');
  });

  it('should return null when rebuilding catalog for empty source', async () => {
    const { rebuildCatalog } = await import('../../src/storage/data-catalog.mjs');
    const env = createMockEnv();

    const catalog = await rebuildCatalog(env, env.R2_ANALYTICS, 'bing');
    expect(catalog).toBeNull();
  });

  it('should report completeness correctly', async () => {
    const { checkCompleteness } = await import('../../src/storage/data-catalog.mjs');
    const env = createMockEnv();

    // 5 days of data out of 7 expected
    env.R2_ANALYTICS._store['gsc/daily/2025-06-01.json'] = '{}';
    env.R2_ANALYTICS._store['gsc/daily/2025-06-02.json'] = '{}';
    env.R2_ANALYTICS._store['gsc/daily/2025-06-03.json'] = '{}';
    env.R2_ANALYTICS._store['gsc/daily/2025-06-05.json'] = '{}';
    env.R2_ANALYTICS._store['gsc/daily/2025-06-07.json'] = '{}';

    const result = await checkCompleteness(env, env.R2_ANALYTICS, 'gsc', '2025-06-01', '2025-06-07');
    expect(result.totalStored).toBe(5);
    expect(result.missingDates).toContain('2025-06-04');
    expect(result.missingDates).toContain('2025-06-06');
    expect(result.completeness).toBeCloseTo(71.4, 0);
  });
});
