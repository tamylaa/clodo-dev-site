import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getCatalog, updateCatalog, recordExtraction, getLastExtraction,
  getAllLastExtractions, getBackfillStatus, updateBackfillStatus,
  getSourceBackfillProgress, updateSourceBackfillProgress,
  listStoredDates, listRollups, checkCompleteness,
  determineExtractionRange, rebuildCatalog, rebuildAllCatalogs,
  getDataStatus, SOURCES, SOURCE_LIMITS,
  generateDateRange, addDays, daysBetween, detectGaps
} from '../../src/storage/data-catalog.mjs';

// ─── Mock KV + R2 ──────────────────────────────────────────────────────────

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, val) => { store[key] = typeof val === 'string' ? val : JSON.stringify(val); }),
    delete: vi.fn(async () => {}),
    _store: store
  };
}

function createMockR2(files = {}) {
  return {
    list: vi.fn(async ({ prefix, cursor, limit }) => {
      const objects = Object.keys(files)
        .filter(k => k.startsWith(prefix || ''))
        .map(key => ({ key }));
      return { objects, truncated: false, cursor: null };
    }),
    get: vi.fn(async (key) => {
      if (!files[key]) return null;
      return { json: async () => files[key] };
    }),
    put: vi.fn(async () => {}),
    delete: vi.fn(async () => {})
  };
}

// ─── Pure Helper Tests ────────────────────────────────────────────────────

describe('Data Catalog — Pure Helpers', () => {
  describe('addDays', () => {
    it('adds positive days', () => {
      expect(addDays('2026-01-10', 5)).toBe('2026-01-15');
    });
    it('subtracts days with negative', () => {
      expect(addDays('2026-01-10', -3)).toBe('2026-01-07');
    });
    it('crosses month boundary', () => {
      expect(addDays('2026-01-30', 3)).toBe('2026-02-02');
    });
    it('handles zero', () => {
      expect(addDays('2026-06-15', 0)).toBe('2026-06-15');
    });
  });

  describe('daysBetween', () => {
    it('counts days inclusive', () => {
      expect(daysBetween('2026-01-01', '2026-01-01')).toBe(1);
    });
    it('counts multi-day range', () => {
      expect(daysBetween('2026-01-01', '2026-01-10')).toBe(10);
    });
    it('handles month crossings', () => {
      expect(daysBetween('2026-01-28', '2026-02-04')).toBe(8);
    });
  });

  describe('generateDateRange', () => {
    it('generates single-day range', () => {
      expect(generateDateRange('2026-01-01', '2026-01-01')).toEqual(['2026-01-01']);
    });
    it('generates multi-day range', () => {
      const range = generateDateRange('2026-01-01', '2026-01-04');
      expect(range).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
    });
    it('returns empty for inverted range', () => {
      expect(generateDateRange('2026-01-10', '2026-01-05')).toEqual([]);
    });
  });

  describe('detectGaps', () => {
    it('returns empty for consecutive dates', () => {
      expect(detectGaps(['2026-01-01', '2026-01-02', '2026-01-03'])).toEqual([]);
    });
    it('detects single gap', () => {
      const gaps = detectGaps(['2026-01-01', '2026-01-04']);
      expect(gaps).toHaveLength(1);
      expect(gaps[0].days).toBe(2);
      expect(gaps[0].start).toBe('2026-01-02');
      expect(gaps[0].end).toBe('2026-01-03');
    });
    it('detects multiple gaps', () => {
      const gaps = detectGaps(['2026-01-01', '2026-01-05', '2026-01-10']);
      expect(gaps).toHaveLength(2);
    });
    it('returns empty for single date', () => {
      expect(detectGaps(['2026-01-01'])).toEqual([]);
    });
    it('returns empty for empty array', () => {
      expect(detectGaps([])).toEqual([]);
    });
  });

  describe('SOURCES', () => {
    it('contains expected sources', () => {
      expect(SOURCES).toContain('gsc');
      expect(SOURCES).toContain('bing');
      expect(SOURCES).toContain('cloudflare');
    });
  });

  describe('SOURCE_LIMITS', () => {
    it('has correct GSC limits', () => {
      expect(SOURCE_LIMITS.gsc.maxHistoryDays).toBe(480);
      expect(SOURCE_LIMITS.gsc.dataLagDays).toBe(2);
    });
    it('has correct Bing limits', () => {
      expect(SOURCE_LIMITS.bing.maxHistoryDays).toBe(180);
    });
    it('has correct Cloudflare limits', () => {
      expect(SOURCE_LIMITS.cloudflare.maxHistoryDays).toBe(30);
      expect(SOURCE_LIMITS.cloudflare.dataLagDays).toBe(0);
    });
  });
});

// ─── KV Operations ─────────────────────────────────────────────────────────

describe('Data Catalog — KV Operations', () => {
  let env;
  beforeEach(() => {
    env = { KV_ANALYTICS: createMockKV() };
  });

  describe('getCatalog / updateCatalog', () => {
    it('returns null for non-existent catalog', async () => {
      const result = await getCatalog(env, 'gsc');
      expect(result).toBeNull();
    });

    it('creates and retrieves catalog', async () => {
      await updateCatalog(env, 'gsc', ['2026-01-01', '2026-01-02', '2026-01-03']);
      const catalog = await getCatalog(env, 'gsc');
      expect(catalog).not.toBeNull();
      expect(catalog.earliest).toBe('2026-01-01');
      expect(catalog.latest).toBe('2026-01-03');
      expect(catalog.totalDays).toBe(3);
      expect(catalog.gaps).toEqual([]);
    });

    it('merges new dates with existing catalog', async () => {
      await updateCatalog(env, 'gsc', ['2026-01-01', '2026-01-02']);
      await updateCatalog(env, 'gsc', ['2026-01-03', '2026-01-04']);
      const catalog = await getCatalog(env, 'gsc');
      expect(catalog.totalDays).toBe(4);
      expect(catalog.latest).toBe('2026-01-04');
    });

    it('detects gaps when dates are non-contiguous', async () => {
      await updateCatalog(env, 'gsc', ['2026-01-01', '2026-01-05']);
      const catalog = await getCatalog(env, 'gsc');
      expect(catalog.gaps.length).toBeGreaterThan(0);
      expect(catalog.gaps[0].days).toBe(3);
    });
  });

  describe('recordExtraction / getLastExtraction', () => {
    it('records and retrieves extraction timestamp', async () => {
      const ts = '2026-01-15T10:00:00.000Z';
      await recordExtraction(env, 'gsc', ts);
      const result = await getLastExtraction(env, 'gsc');
      expect(result).toBe(ts);
    });

    it('returns null when no extraction recorded', async () => {
      const result = await getLastExtraction(env, 'gsc');
      expect(result).toBeNull();
    });
  });

  describe('getAllLastExtractions', () => {
    it('returns all source timestamps', async () => {
      await recordExtraction(env, 'gsc', '2026-01-15T10:00:00Z');
      const results = await getAllLastExtractions(env);
      expect(results).toHaveProperty('gsc');
      expect(results).toHaveProperty('bing');
      expect(results).toHaveProperty('cloudflare');
    });
  });

  describe('backfill status', () => {
    it('returns idle by default', async () => {
      const status = await getBackfillStatus(env);
      expect(status.state).toBe('idle');
      expect(status.progress).toBe(0);
    });

    it('updates backfill status', async () => {
      await updateBackfillStatus(env, { state: 'running', progress: 50 });
      const status = await getBackfillStatus(env);
      expect(status.state).toBe('running');
      expect(status.progress).toBe(50);
    });

    it('preserves existing fields on partial update', async () => {
      await updateBackfillStatus(env, { state: 'running', started: '2026-01-01' });
      await updateBackfillStatus(env, { progress: 75 });
      const status = await getBackfillStatus(env);
      expect(status.state).toBe('running');
      expect(status.progress).toBe(75);
      expect(status.started).toBe('2026-01-01');
    });
  });

  describe('source backfill progress', () => {
    it('returns default for new source', async () => {
      const progress = await getSourceBackfillProgress(env, 'gsc');
      expect(progress.completedChunks).toEqual([]);
      expect(progress.nextStartDate).toBeNull();
    });

    it('updates source progress', async () => {
      await updateSourceBackfillProgress(env, 'gsc', {
        completedChunks: ['2025-01-01', '2025-02-01'],
        nextStartDate: '2025-03-01'
      });
      const progress = await getSourceBackfillProgress(env, 'gsc');
      expect(progress.completedChunks).toHaveLength(2);
      expect(progress.nextStartDate).toBe('2025-03-01');
    });
  });
});

// ─── R2 Operations ──────────────────────────────────────────────────────────

describe('Data Catalog — R2 Operations', () => {
  describe('listStoredDates', () => {
    it('lists daily dates from R2', async () => {
      const r2 = createMockR2({
        'gsc/daily/2026-01-01.json': {},
        'gsc/daily/2026-01-02.json': {},
        'gsc/daily/2026-01-03.json': {}
      });
      const dates = await listStoredDates(r2, 'gsc');
      expect(dates).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
    });

    it('returns empty for no data', async () => {
      const r2 = createMockR2({});
      const dates = await listStoredDates(r2, 'gsc');
      expect(dates).toEqual([]);
    });

    it('supports custom type prefix', async () => {
      const r2 = createMockR2({
        'gsc/queries/2026-01-01.json': {},
        'gsc/queries/2026-01-02.json': {}
      });
      const dates = await listStoredDates(r2, 'gsc', 'queries');
      expect(dates).toEqual(['2026-01-01', '2026-01-02']);
    });
  });

  describe('listRollups', () => {
    it('lists weekly rollups', async () => {
      const r2 = createMockR2({
        'gsc/rollups/weekly/2025-W40.json': {},
        'gsc/rollups/weekly/2025-W41.json': {}
      });
      const periods = await listRollups(r2, 'gsc', 'weekly');
      expect(periods).toEqual(['2025-W40', '2025-W41']);
    });

    it('lists monthly rollups', async () => {
      const r2 = createMockR2({
        'gsc/rollups/monthly/2025-01.json': {},
        'gsc/rollups/monthly/2025-02.json': {}
      });
      const periods = await listRollups(r2, 'gsc', 'monthly');
      expect(periods).toEqual(['2025-01', '2025-02']);
    });
  });

  describe('checkCompleteness', () => {
    it('returns 100% for complete date range', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const r2 = createMockR2({
        'gsc/daily/2025-01-01.json': {},
        'gsc/daily/2025-01-02.json': {},
        'gsc/daily/2025-01-03.json': {}
      });
      const result = await checkCompleteness(env, r2, 'gsc', '2025-01-01', '2025-01-03');
      expect(result.completeness).toBe(100);
      expect(result.missingDates).toEqual([]);
    });

    it('detects missing dates', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const r2 = createMockR2({
        'gsc/daily/2025-01-01.json': {},
        'gsc/daily/2025-01-03.json': {}
      });
      const result = await checkCompleteness(env, r2, 'gsc', '2025-01-01', '2025-01-03');
      expect(result.completeness).toBeLessThan(100);
      expect(result.missingDates).toContain('2025-01-02');
    });
  });

  describe('determineExtractionRange', () => {
    it('returns backfill when no catalog exists', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const result = await determineExtractionRange(env, 'gsc');
      expect(result.mode).toBe('backfill');
      expect(result.startDate).toBeDefined();
      expect(result.endDate).toBeDefined();
    });

    it('returns none for unknown source', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const result = await determineExtractionRange(env, 'unknown');
      expect(result.mode).toBe('none');
    });
  });

  describe('rebuildCatalog', () => {
    it('rebuilds catalog from R2 files', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const r2 = createMockR2({
        'gsc/daily/2025-01-01.json': {},
        'gsc/daily/2025-01-02.json': {},
        'gsc/daily/2025-01-05.json': {}
      });
      const catalog = await rebuildCatalog(env, r2, 'gsc');
      expect(catalog).not.toBeNull();
      expect(catalog.earliest).toBe('2025-01-01');
      expect(catalog.latest).toBe('2025-01-05');
      expect(catalog.totalDays).toBe(3);
      expect(catalog.gaps.length).toBeGreaterThan(0);
    });

    it('returns null when no data', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const r2 = createMockR2({});
      const result = await rebuildCatalog(env, r2, 'gsc');
      expect(result).toBeNull();
    });
  });

  describe('rebuildAllCatalogs', () => {
    it('rebuilds all source catalogs', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const r2 = createMockR2({
        'gsc/daily/2025-01-01.json': {},
        'bing/daily/2025-01-01.json': {}
      });
      const results = await rebuildAllCatalogs(env, r2);
      expect(results).toHaveProperty('gsc');
      expect(results).toHaveProperty('bing');
      expect(results).toHaveProperty('cloudflare');
    });
  });

  describe('getDataStatus', () => {
    it('returns full status summary', async () => {
      const env = { KV_ANALYTICS: createMockKV() };
      const status = await getDataStatus(env);
      expect(status.sources).toHaveProperty('gsc');
      expect(status.sources).toHaveProperty('bing');
      expect(status.sources).toHaveProperty('cloudflare');
      expect(status.backfill).toHaveProperty('state');
      expect(status.generatedAt).toBeDefined();
    });
  });
});
