import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock all dynamic imports ────────────────────────────────────────────

const mockExtractData = vi.fn().mockResolvedValue({
  gsc: { dailyTotals: [{ date: '2026-02-20' }] },
  bing: {},
  cloudflare: {},
});
const mockMergeWithHistory = vi.fn().mockImplementation(async (_env, raw) => raw);
const mockDetermineExtractionRange = vi.fn().mockResolvedValue({ mode: 'normal', reason: 'within window' });
const mockRecordExtraction = vi.fn().mockResolvedValue(undefined);
const mockUpdateCatalog = vi.fn().mockResolvedValue(undefined);
const mockRunBackfillIteration = vi.fn().mockResolvedValue({ progress: 100, message: 'done' });
const mockInspectURLs = vi.fn().mockResolvedValue({ inspected: 5, summary: { indexed: 4, notIndexed: 1 } });
const mockLoadIndexingHistory = vi.fn().mockResolvedValue([]);
const mockDetectIndexingChanges = vi.fn().mockReturnValue([]);
const mockRunLifecycleFn = vi.fn().mockResolvedValue({ rolledUp: 3, purged: 1 });
const mockExtractShopifyData = vi.fn().mockResolvedValue(null);
const mockCaptureSnapshot = vi.fn().mockResolvedValue({ id: 'snap-1' });
const mockGetPreviousSnapshot = vi.fn().mockResolvedValue(null);
const mockGetSnapshot = vi.fn().mockResolvedValue(null);
const mockDiffSnapshots = vi.fn().mockReturnValue({ summary: { totalChanges: 0 } });
const mockProcessContentChanges = vi.fn().mockResolvedValue({ created: 0, skipped: 0 });
const mockCreateActionTracker = vi.fn().mockReturnValue({
  getActiveRecommendations: vi.fn().mockResolvedValue([]),
});

vi.mock('../../src/workers/extract.mjs', () => ({ extractData: (...a) => mockExtractData(...a) }));
vi.mock('../../src/storage/delta-merger.mjs', () => ({ mergeWithHistory: (...a) => mockMergeWithHistory(...a) }));
vi.mock('../../src/storage/data-catalog.mjs', () => ({
  determineExtractionRange: (...a) => mockDetermineExtractionRange(...a),
  recordExtraction: (...a) => mockRecordExtraction(...a),
  updateCatalog: (...a) => mockUpdateCatalog(...a),
}));
vi.mock('../../src/extractors/backfill-manager.mjs', () => ({
  runBackfillIteration: (...a) => mockRunBackfillIteration(...a),
}));
vi.mock('../../src/extractors/gsc-indexing.mjs', () => ({
  inspectURLs: (...a) => mockInspectURLs(...a),
  loadIndexingHistory: (...a) => mockLoadIndexingHistory(...a),
  detectIndexingChanges: (...a) => mockDetectIndexingChanges(...a),
}));
vi.mock('../../src/storage/data-lifecycle.mjs', () => ({
  runLifecycle: (...a) => mockRunLifecycleFn(...a),
}));
vi.mock('../../src/extractors/shopify.mjs', () => ({
  extractShopifyData: (...a) => mockExtractShopifyData(...a),
}));
vi.mock('../../src/storage/shopify-snapshots.mjs', () => ({
  captureSnapshot: (...a) => mockCaptureSnapshot(...a),
  getPreviousSnapshot: (...a) => mockGetPreviousSnapshot(...a),
  getSnapshot: (...a) => mockGetSnapshot(...a),
}));
vi.mock('../../src/analysis/content-differ.mjs', () => ({
  diffSnapshots: (...a) => mockDiffSnapshots(...a),
}));
vi.mock('../../src/feedback/improvement-records.mjs', () => ({
  processContentChanges: (...a) => mockProcessContentChanges(...a),
}));
vi.mock('../../src/ai/action-tracker.mjs', () => ({
  createActionTracker: (...a) => mockCreateActionTracker(...a),
}));

import {
  runExtraction,
  runQuickExtraction,
  runIndexingInspection,
  runLifecycle,
  runBackfill,
  runShopifyExtraction,
  runImprovementTracking,
} from '../../src/ai/orchestrator-extraction.mjs';

// ── Helpers ─────────────────────────────────────────────────────────────

function createMockCtx() {
  return {
    env: {
      KV_ANALYTICS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
    },
    siteUrl: 'https://example.com',
    tenant: 'test-tenant',
    kvGet: vi.fn().mockResolvedValue(null),
    kvPut: vi.fn().mockResolvedValue(undefined),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  // Re-establish default mock implementations after reset
  mockExtractData.mockResolvedValue({
    gsc: { dailyTotals: [{ date: '2026-02-20' }] },
    bing: {},
    cloudflare: {},
  });
  mockMergeWithHistory.mockImplementation(async (_env, raw) => raw);
  mockDetermineExtractionRange.mockResolvedValue({ mode: 'normal', reason: 'within window' });
  mockRecordExtraction.mockResolvedValue(undefined);
  mockUpdateCatalog.mockResolvedValue(undefined);
  mockRunBackfillIteration.mockResolvedValue({ progress: 100, message: 'done' });
  mockInspectURLs.mockResolvedValue({ inspected: 5, summary: { indexed: 4, notIndexed: 1 } });
  mockLoadIndexingHistory.mockResolvedValue([]);
  mockDetectIndexingChanges.mockReturnValue([]);
  mockRunLifecycleFn.mockResolvedValue({ rolledUp: 3, purged: 1 });
  mockExtractShopifyData.mockResolvedValue(null);
  mockCaptureSnapshot.mockResolvedValue({ id: 'snap-1' });
  mockGetPreviousSnapshot.mockResolvedValue(null);
  mockGetSnapshot.mockResolvedValue(null);
  mockDiffSnapshots.mockReturnValue({ summary: { totalChanges: 0 } });
  mockProcessContentChanges.mockResolvedValue({ created: 0, skipped: 0 });
  mockCreateActionTracker.mockReturnValue({
    getActiveRecommendations: vi.fn().mockResolvedValue([]),
  });
});

// ── runExtraction ─────────────────────────────────────────────────────

describe('runExtraction', () => {
  it('extracts data and merges with history', async () => {
    const ctx = createMockCtx();
    const result = await runExtraction(ctx, {});
    expect(mockExtractData).toHaveBeenCalledWith(ctx.env, { incremental: true });
    expect(mockMergeWithHistory).toHaveBeenCalled();
    expect(result).toBeTruthy();
    expect(result.gsc).toBeTruthy();
  });

  it('records extraction for GSC, Bing, Cloudflare', async () => {
    const ctx = createMockCtx();
    await runExtraction(ctx, {});
    expect(mockRecordExtraction).toHaveBeenCalledWith(ctx.env, 'gsc');
    expect(mockRecordExtraction).toHaveBeenCalledWith(ctx.env, 'bing');
    expect(mockRecordExtraction).toHaveBeenCalledWith(ctx.env, 'cloudflare');
  });

  it('updates catalog with dates from dailyTotals', async () => {
    const ctx = createMockCtx();
    await runExtraction(ctx, {});
    expect(mockUpdateCatalog).toHaveBeenCalledWith(ctx.env, 'gsc', ['2026-02-20']);
  });

  it('triggers backfill when mode is backfill', async () => {
    mockDetermineExtractionRange.mockResolvedValueOnce({ mode: 'backfill', reason: 'first run' });
    const ctx = createMockCtx();
    await runExtraction(ctx, {});
    expect(mockRunBackfillIteration).toHaveBeenCalledWith(ctx.env);
  });

  it('skips backfill when mode is normal', async () => {
    mockDetermineExtractionRange.mockResolvedValueOnce({ mode: 'normal', reason: 'within window' });
    const ctx = createMockCtx();
    await runExtraction(ctx, {});
    expect(mockRunBackfillIteration).not.toHaveBeenCalled();
  });

  it('attaches Shopify data when available', async () => {
    mockExtractShopifyData.mockResolvedValueOnce({ products: [{ id: 1 }] });
    const ctx = createMockCtx();
    const result = await runExtraction(ctx, {});
    expect(result.shopify).toBeTruthy();
  });
});

// ── runQuickExtraction ────────────────────────────────────────────────

describe('runQuickExtraction', () => {
  it('extracts data without backfill check', async () => {
    const ctx = createMockCtx();
    const result = await runQuickExtraction(ctx, {});
    expect(mockExtractData).toHaveBeenCalledWith(ctx.env, { incremental: true });
    expect(mockMergeWithHistory).toHaveBeenCalled();
    // Should NOT call determineExtractionRange
    expect(mockDetermineExtractionRange).not.toHaveBeenCalled();
    expect(result).toBeTruthy();
  });

  it('records extraction and updates catalog', async () => {
    const ctx = createMockCtx();
    await runQuickExtraction(ctx, {});
    expect(mockRecordExtraction).toHaveBeenCalledWith(ctx.env, 'gsc');
    expect(mockUpdateCatalog).toHaveBeenCalledWith(ctx.env, 'gsc', ['2026-02-20']);
  });

  it('falls back to today when no dailyTotals', async () => {
    mockExtractData.mockResolvedValueOnce({ gsc: {} });
    const ctx = createMockCtx();
    await runQuickExtraction(ctx, {});
    // Should use today's date as fallback
    expect(mockUpdateCatalog).toHaveBeenCalledWith(ctx.env, 'gsc', expect.arrayContaining([expect.any(String)]));
  });
});

// ── runIndexingInspection ─────────────────────────────────────────────

describe('runIndexingInspection', () => {
  it('inspects URLs and returns report', async () => {
    const ctx = createMockCtx();
    const result = await runIndexingInspection(ctx, { gsc: {} });
    expect(mockInspectURLs).toHaveBeenCalledWith(ctx.env, { consolidatedData: { gsc: {} }, budget: 50 });
    expect(result.inspected).toBe(5);
    expect(result.summary.indexed).toBe(4);
  });

  it('detects indexing changes when history exists', async () => {
    mockLoadIndexingHistory.mockResolvedValueOnce([{ inspected: 3 }]);
    mockDetectIndexingChanges.mockReturnValueOnce([{ url: 'https://example.com/lost', change: 'deindexed' }]);
    const ctx = createMockCtx();
    const result = await runIndexingInspection(ctx, {});
    expect(result.changes).toHaveLength(1);
  });

  it('returns null when inspection fails', async () => {
    mockInspectURLs.mockRejectedValueOnce(new Error('API error'));
    const ctx = createMockCtx();
    const result = await runIndexingInspection(ctx, {});
    expect(result).toBeNull();
  });

  it('returns report without changes when no history', async () => {
    const ctx = createMockCtx();
    const result = await runIndexingInspection(ctx, {});
    expect(result.changes).toBeUndefined();
  });
});

// ── runLifecycle ──────────────────────────────────────────────────────

describe('runLifecycle', () => {
  it('delegates to data-lifecycle module', async () => {
    const ctx = createMockCtx();
    const params = { maxAge: 90 };
    const result = await runLifecycle(ctx, params);
    expect(mockRunLifecycleFn).toHaveBeenCalledWith(ctx.env, params);
    expect(result).toEqual({ rolledUp: 3, purged: 1 });
  });

  it('returns null on error', async () => {
    mockRunLifecycleFn.mockRejectedValueOnce(new Error('lifecycle fail'));
    const ctx = createMockCtx();
    const result = await runLifecycle(ctx, {});
    expect(result).toBeNull();
  });
});

// ── runBackfill ───────────────────────────────────────────────────────

describe('runBackfill', () => {
  it('delegates to backfill-manager', async () => {
    const ctx = createMockCtx();
    const result = await runBackfill(ctx, { days: 30 });
    expect(mockRunBackfillIteration).toHaveBeenCalledWith(ctx.env, { days: 30 });
    expect(result).toEqual({ progress: 100, message: 'done' });
  });

  it('returns null on error', async () => {
    mockRunBackfillIteration.mockRejectedValueOnce(new Error('backfill fail'));
    const ctx = createMockCtx();
    const result = await runBackfill(ctx, {});
    expect(result).toBeNull();
  });
});

// ── runShopifyExtraction ──────────────────────────────────────────────

describe('runShopifyExtraction', () => {
  it('returns null when Shopify is not configured', async () => {
    mockExtractShopifyData.mockResolvedValueOnce(null);
    const ctx = createMockCtx();
    const result = await runShopifyExtraction(ctx);
    expect(result).toBeNull();
  });

  it('captures snapshot when Shopify data exists', async () => {
    mockExtractShopifyData.mockResolvedValueOnce({ products: [{ id: 1 }], collections: [] });
    const ctx = createMockCtx();
    const result = await runShopifyExtraction(ctx);
    expect(result).toBeTruthy();
    expect(result.shopifyData.products).toHaveLength(1);
    expect(mockCaptureSnapshot).toHaveBeenCalled();
  });

  it('computes content diff when previous snapshot exists', async () => {
    mockExtractShopifyData.mockResolvedValueOnce({ products: [{ id: 1 }] });
    mockCaptureSnapshot.mockResolvedValueOnce({ id: 'snap-2' });
    mockGetSnapshot.mockResolvedValueOnce({ products: [{ id: 1 }] });
    mockGetPreviousSnapshot.mockResolvedValueOnce({ products: [{ id: 0 }] });
    mockDiffSnapshots.mockReturnValueOnce({ summary: { totalChanges: 2, highSeverityCount: 1 } });
    const ctx = createMockCtx();
    const result = await runShopifyExtraction(ctx);
    expect(result.contentDiff.summary.totalChanges).toBe(2);
    expect(mockDiffSnapshots).toHaveBeenCalled();
  });

  it('stores extraction status in KV', async () => {
    mockExtractShopifyData.mockResolvedValueOnce({ products: [{ id: 1 }], collections: [], pages: [], blogPosts: [] });
    const ctx = createMockCtx();
    await runShopifyExtraction(ctx);
    expect(ctx.kvPut).toHaveBeenCalledWith(
      'extraction:last:shopify',
      expect.stringContaining('"products":1'),
    );
  });

  it('returns null on error', async () => {
    mockExtractShopifyData.mockRejectedValueOnce(new Error('Shopify API down'));
    const ctx = createMockCtx();
    const result = await runShopifyExtraction(ctx);
    expect(result).toBeNull();
  });
});

// ── runImprovementTracking ────────────────────────────────────────────

describe('runImprovementTracking', () => {
  it('returns null when no content diff exists', async () => {
    const ctx = createMockCtx();
    const result = await runImprovementTracking(ctx, {}, {});
    expect(result).toBeNull();
  });

  it('returns null when content diff has no changes', async () => {
    const ctx = createMockCtx();
    const result = await runImprovementTracking(ctx, { shopifyContentDiff: { changes: [] } }, {});
    expect(result).toBeNull();
  });

  it('processes content changes when diff has changes', async () => {
    mockProcessContentChanges.mockResolvedValueOnce({ created: 2, skipped: 1 });
    const ctx = createMockCtx();
    const extractedData = {
      shopifyContentDiff: {
        changes: [{ type: 'title_changed', url: 'https://example.com/p1' }]
      }
    };
    const result = await runImprovementTracking(ctx, extractedData, { gsc: {} });
    expect(result.created).toBe(2);
    expect(mockProcessContentChanges).toHaveBeenCalled();
  });

  it('returns null on error', async () => {
    mockProcessContentChanges.mockRejectedValueOnce(new Error('tracking fail'));
    const ctx = createMockCtx();
    const extractedData = {
      shopifyContentDiff: { changes: [{ type: 'change' }] }
    };
    const result = await runImprovementTracking(ctx, extractedData, {});
    expect(result).toBeNull();
  });
});
