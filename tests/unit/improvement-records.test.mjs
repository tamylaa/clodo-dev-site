import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createImprovementRecord,
  processContentChanges,
  getImprovementRecord,
  listImprovementRecords,
  getImprovementsByUrl,
  measureImprovementRecords,
} from '../../src/feedback/improvement-records.mjs';

// ── Test Helpers ────────────────────────────────────────────────────────

function createMockEnv(kvData = {}) {
  const store = new Map(Object.entries(kvData).map(([k, v]) => [k, JSON.stringify(v)]));

  return {
    KV_HISTORY: {
      async get(key, type) {
        const v = store.get(key);
        if (v === undefined) return null;
        if (type === 'json') return JSON.parse(v);
        return v;
      },
      async put(key, value, opts) {
        store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
      },
      async delete(key) {
        store.delete(key);
      },
      async list({ prefix = '', limit = 100 } = {}) {
        const keys = [];
        for (const k of store.keys()) {
          if (k.startsWith(prefix)) keys.push({ name: k });
        }
        return { keys: keys.slice(0, limit) };
      },
      __getStore() { return store; },
    },
  };
}

function sampleContentChange(overrides = {}) {
  return {
    changeType: 'modified',
    entityType: 'product',
    id: 42,
    handle: 'leather-wallet',
    url: 'https://example.com/products/leather-wallet',
    title: 'Premium Leather Wallet',
    modifications: [
      { field: 'title', from: 'Leather Wallet', to: 'Premium Leather Wallet', severity: 'high' },
      { field: 'content', wordCountFrom: 50, wordCountTo: 200, wordDiff: 150, wordDiffPercent: 300, severity: 'high' },
    ],
    ...overrides,
  };
}

function sampleConsolidatedData(overrides = {}) {
  return {
    gsc: {
      pages: [
        { page: 'https://example.com/products/leather-wallet', clicks: 45, impressions: 1200, ctr: 0.0375, position: 12.3 },
        { page: 'https://example.com/products/canvas-bag', clicks: 20, impressions: 800, ctr: 0.025, position: 18.5 },
      ],
      queryPageMap: [
        { query: 'leather wallet', page: 'https://example.com/products/leather-wallet', clicks: 30, impressions: 900, ctr: 0.033, position: 10.2 },
        { query: 'premium wallet', page: 'https://example.com/products/leather-wallet', clicks: 15, impressions: 300, ctr: 0.05, position: 8.1 },
        { query: 'canvas bag', page: 'https://example.com/products/canvas-bag', clicks: 20, impressions: 800, ctr: 0.025, position: 18.5 },
      ],
    },
    ...overrides,
  };
}

function sampleContentDiff(changes = null) {
  return {
    changes: changes || [
      sampleContentChange(),
      sampleContentChange({
        changeType: 'added',
        entityType: 'page',
        id: 99,
        handle: 'shipping-policy',
        url: 'https://example.com/pages/shipping-policy',
        title: 'Shipping Policy',
        modifications: [],
        details: { wordCount: 450, titleLength: 15 },
      }),
      sampleContentChange({
        changeType: 'modified',
        entityType: 'product',
        id: 100,
        handle: 'socks',
        url: 'https://example.com/products/socks',
        title: 'Cotton Socks',
        modifications: [
          { field: 'tags', added: ['summer'], removed: [], severity: 'low' },
        ],
      }),
    ],
    summary: {
      totalChanges: 3,
      highSeverityCount: 1,
      byType: { modified: 2, added: 1 },
      byEntity: { product: 2, page: 1 },
    },
  };
}

// ── Tests ───────────────────────────────────────────────────────────────

describe('Improvement Records', () => {
  describe('createImprovementRecord', () => {
    it('creates a record with correct structure', async () => {
      const env = createMockEnv();
      const change = sampleContentChange();
      const data = sampleConsolidatedData();

      const record = await createImprovementRecord(change, data, env);

      expect(record.id).toMatch(/^impr-\d{4}-\d{2}-\d{2}-product-42$/);
      expect(record.status).toBe('tracking');
      expect(record.contentChange.changeType).toBe('modified');
      expect(record.contentChange.entityType).toBe('product');
      expect(record.contentChange.handle).toBe('leather-wallet');
      expect(record.contentChange.url).toBe('https://example.com/products/leather-wallet');
      expect(record.contentChange.modifications).toHaveLength(2);
      expect(record.severity).toBe('high');
      expect(record.measurementSchedule).toHaveLength(3);
      expect(record.measurementSchedule[0].daysAfter).toBe(7);
      expect(record.measurementSchedule[0].status).toBe('pending');
      expect(record.impacts).toEqual([]);
    });

    it('captures GSC baseline for the affected URL', async () => {
      const env = createMockEnv();
      const change = sampleContentChange();
      const data = sampleConsolidatedData();

      const record = await createImprovementRecord(change, data, env);

      expect(record.baseline.pageMetrics).toEqual({
        clicks: 45,
        impressions: 1200,
        ctr: 0.0375,
        position: 12.3,
      });
      expect(record.baseline.keywordMetrics).toHaveLength(2);
      expect(record.baseline.keywordMetrics[0].query).toBe('leather wallet');
    });

    it('handles URL with no GSC data', async () => {
      const env = createMockEnv();
      const change = sampleContentChange({ url: 'https://example.com/products/unknown' });
      const data = sampleConsolidatedData();

      const record = await createImprovementRecord(change, data, env);

      expect(record.baseline.pageMetrics).toBeNull();
      expect(record.baseline.keywordMetrics).toEqual([]);
    });

    it('handles null consolidated data', async () => {
      const env = createMockEnv();
      const change = sampleContentChange();

      const record = await createImprovementRecord(change, null, env);

      expect(record.baseline.pageMetrics).toBeNull();
      expect(record.baseline.keywordMetrics).toEqual([]);
    });

    it('persists record to KV', async () => {
      const env = createMockEnv();
      const change = sampleContentChange();
      const data = sampleConsolidatedData();

      const record = await createImprovementRecord(change, data, env);

      const stored = await env.KV_HISTORY.get(`improvement:${record.id}`, 'json');
      expect(stored.id).toBe(record.id);
      expect(stored.contentChange.handle).toBe('leather-wallet');
    });

    it('updates URL index', async () => {
      const env = createMockEnv();
      const change = sampleContentChange();
      const data = sampleConsolidatedData();

      const record = await createImprovementRecord(change, data, env);

      const indexKey = 'improvement-index:example.com:products:leather-wallet';
      const index = await env.KV_HISTORY.get(indexKey, 'json');
      expect(index).toContain(record.id);
    });

    it('links recommendation when provided', async () => {
      const env = createMockEnv();
      const change = sampleContentChange();
      const data = sampleConsolidatedData();

      const record = await createImprovementRecord(change, data, env, {
        linkedRecommendationId: 'rec-123',
      });

      expect(record.linkedRecommendationId).toBe('rec-123');
    });

    it('assigns correct severity for added items', async () => {
      const env = createMockEnv();
      const change = sampleContentChange({ changeType: 'added', modifications: [] });

      const record = await createImprovementRecord(change, null, env);
      expect(record.severity).toBe('high');
    });

    it('assigns correct severity for deleted items', async () => {
      const env = createMockEnv();
      const change = sampleContentChange({ changeType: 'deleted', modifications: [] });

      const record = await createImprovementRecord(change, null, env);
      expect(record.severity).toBe('high');
    });

    it('works without KV (graceful degradation)', async () => {
      const change = sampleContentChange();
      const record = await createImprovementRecord(change, null, {});

      expect(record.id).toBeDefined();
      expect(record.status).toBe('tracking');
    });
  });

  describe('processContentChanges', () => {
    it('creates records for high/medium changes, skips low', async () => {
      const env = createMockEnv();
      const diff = sampleContentDiff();
      const data = sampleConsolidatedData();

      const result = await processContentChanges(diff, data, env);

      // High-severity product change + high-severity page addition = 2 created
      // Low-severity tag change = 1 skipped
      expect(result.created).toBe(2);
      expect(result.skipped).toBe(1);
      expect(result.records).toHaveLength(2);
    });

    it('returns zero for empty diff', async () => {
      const env = createMockEnv();
      const result = await processContentChanges(null, null, env);
      expect(result.created).toBe(0);
      expect(result.records).toEqual([]);
    });

    it('returns zero for diff with no changes', async () => {
      const env = createMockEnv();
      const result = await processContentChanges({ changes: [] }, null, env);
      expect(result.created).toBe(0);
    });

    it('links to completed recommendations by URL', async () => {
      const env = createMockEnv();
      const diff = sampleContentDiff([sampleContentChange()]);
      const data = sampleConsolidatedData();

      const result = await processContentChanges(diff, data, env, {
        completedRecommendations: [
          { id: 'rec-456', affectedPages: ['https://example.com/products/leather-wallet'] },
        ],
      });

      expect(result.records[0].linkedRecommendationId).toBe('rec-456');
    });

    it('handles recommendation with url field instead of affectedPages', async () => {
      const env = createMockEnv();
      const diff = sampleContentDiff([sampleContentChange()]);
      const data = sampleConsolidatedData();

      const result = await processContentChanges(diff, data, env, {
        completedRecommendations: [
          { id: 'rec-789', url: 'https://example.com/products/leather-wallet' },
        ],
      });

      expect(result.records[0].linkedRecommendationId).toBe('rec-789');
    });
  });

  describe('getImprovementRecord', () => {
    it('retrieves a stored record', async () => {
      const record = { id: 'impr-test', status: 'tracking' };
      const env = createMockEnv({ 'improvement:impr-test': record });

      const result = await getImprovementRecord('impr-test', env);
      expect(result.id).toBe('impr-test');
    });

    it('returns null for non-existent record', async () => {
      const env = createMockEnv();
      const result = await getImprovementRecord('impr-nonexist', env);
      expect(result).toBeNull();
    });

    it('returns null without KV', async () => {
      const result = await getImprovementRecord('impr-test', {});
      expect(result).toBeNull();
    });
  });

  describe('listImprovementRecords', () => {
    it('lists all records', async () => {
      const env = createMockEnv({
        'improvement:impr-1': { id: 'impr-1', status: 'tracking', contentChange: { entityType: 'product' } },
        'improvement:impr-2': { id: 'impr-2', status: 'measured', contentChange: { entityType: 'page' } },
      });

      const records = await listImprovementRecords(env);
      expect(records).toHaveLength(2);
    });

    it('filters by entity type', async () => {
      const env = createMockEnv({
        'improvement:impr-1': { id: 'impr-1', status: 'tracking', contentChange: { entityType: 'product' } },
        'improvement:impr-2': { id: 'impr-2', status: 'tracking', contentChange: { entityType: 'page' } },
      });

      const records = await listImprovementRecords(env, { entityType: 'product' });
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe('impr-1');
    });

    it('filters by status', async () => {
      const env = createMockEnv({
        'improvement:impr-1': { id: 'impr-1', status: 'tracking', contentChange: {} },
        'improvement:impr-2': { id: 'impr-2', status: 'measured', contentChange: {} },
      });

      const records = await listImprovementRecords(env, { status: 'measured' });
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe('impr-2');
    });

    it('skips index and impact keys', async () => {
      const env = createMockEnv({
        'improvement:impr-1': { id: 'impr-1', status: 'tracking', contentChange: {} },
        'improvement-index:example.com': ['impr-1'],
        'improvement-impact:impr-1': { recordId: 'impr-1' },
      });

      const records = await listImprovementRecords(env);
      expect(records).toHaveLength(1);
    });

    it('returns empty for no env', async () => {
      const records = await listImprovementRecords({});
      expect(records).toEqual([]);
    });
  });

  describe('getImprovementsByUrl', () => {
    it('retrieves records by URL index', async () => {
      const env = createMockEnv({
        'improvement-index:example.com:products:wallet': ['impr-1', 'impr-2'],
        'improvement:impr-1': { id: 'impr-1', contentChange: { url: 'https://example.com/products/wallet' } },
        'improvement:impr-2': { id: 'impr-2', contentChange: { url: 'https://example.com/products/wallet' } },
      });

      const records = await getImprovementsByUrl('https://example.com/products/wallet', env);
      expect(records).toHaveLength(2);
    });

    it('returns empty for URL with no records', async () => {
      const env = createMockEnv();
      const records = await getImprovementsByUrl('https://example.com/unknown', env);
      expect(records).toEqual([]);
    });
  });

  describe('measureImprovementRecords', () => {
    it('measures due records and updates them', async () => {
      const pastDate = new Date(Date.now() - 8 * 86400 * 1000).toISOString(); // 8 days ago
      const record = {
        id: 'impr-test',
        status: 'tracking',
        contentChange: {
          url: 'https://example.com/products/leather-wallet',
          entityType: 'product',
          changeType: 'modified',
        },
        severity: 'high',
        baseline: {
          capturedAt: pastDate,
          pageMetrics: { clicks: 45, impressions: 1200, ctr: 0.0375, position: 12.3 },
          keywordMetrics: [
            { query: 'leather wallet', clicks: 30, impressions: 900, ctr: 0.033, position: 10.2 },
          ],
        },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: pastDate, status: 'pending' },
          { daysAfter: 14, scheduledAt: new Date(Date.now() + 6 * 86400 * 1000).toISOString(), status: 'pending' },
          { daysAfter: 28, scheduledAt: new Date(Date.now() + 20 * 86400 * 1000).toISOString(), status: 'pending' },
        ],
        impacts: [],
      };

      const env = createMockEnv({ 'improvement:impr-test': record });

      // Improved GSC data (more clicks, better position)
      const data = sampleConsolidatedData({
        gsc: {
          pages: [
            { page: 'https://example.com/products/leather-wallet', clicks: 65, impressions: 1500, ctr: 0.043, position: 9.8 },
          ],
          queryPageMap: [
            { query: 'leather wallet', page: 'https://example.com/products/leather-wallet', clicks: 45, impressions: 1100, ctr: 0.041, position: 8.0 },
          ],
        },
      });

      const result = await measureImprovementRecords(data, env);

      expect(result.measured).toBe(1);
      expect(result.impacts).toHaveLength(1);
      expect(result.impacts[0].recordId).toBe('impr-test');
      expect(result.impacts[0].daysAfter).toBe(7);
      expect(result.impacts[0].success).toBe(true);

      // Verify the record was updated in KV
      const updated = await env.KV_HISTORY.get('improvement:impr-test', 'json');
      expect(updated.measurementSchedule[0].status).toBe('completed');
      expect(updated.impacts).toHaveLength(1);
    });

    it('skips future measurements', async () => {
      const futureDate = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-future',
        status: 'tracking',
        contentChange: { url: 'https://example.com/products/test', entityType: 'product', changeType: 'modified' },
        baseline: { pageMetrics: { clicks: 10, impressions: 100, ctr: 0.1, position: 15 } },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: futureDate, status: 'pending' },
        ],
        impacts: [],
      };

      const env = createMockEnv({ 'improvement:impr-future': record });
      const result = await measureImprovementRecords(sampleConsolidatedData(), env);

      expect(result.measured).toBe(0);
    });

    it('marks record as measured when all schedules complete', async () => {
      const past = new Date(Date.now() - 1 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-final',
        status: 'tracking',
        contentChange: {
          url: 'https://example.com/products/leather-wallet',
          entityType: 'product',
          changeType: 'modified',
        },
        severity: 'high',
        baseline: {
          pageMetrics: { clicks: 45, impressions: 1200, ctr: 0.0375, position: 12.3 },
          keywordMetrics: [],
        },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: past, status: 'completed', impact: { success: true } },
          { daysAfter: 14, scheduledAt: past, status: 'completed', impact: { success: true } },
          { daysAfter: 28, scheduledAt: past, status: 'pending' },
        ],
        impacts: [
          { daysAfter: 7, success: true, confidence: 0.7 },
          { daysAfter: 14, success: true, confidence: 0.85 },
        ],
      };

      const env = createMockEnv({ 'improvement:impr-final': record });
      const data = sampleConsolidatedData();

      const result = await measureImprovementRecords(data, env);

      expect(result.measured).toBe(1);

      const updated = await env.KV_HISTORY.get('improvement:impr-final', 'json');
      expect(updated.status).toBe('measured');
      expect(updated.verdict).toBeDefined(); // 'positive', 'negative', or 'inconclusive'
    });

    it('handles record with no baseline', async () => {
      const past = new Date(Date.now() - 8 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-nobase',
        status: 'tracking',
        contentChange: { url: 'https://example.com/missing', entityType: 'page', changeType: 'added' },
        severity: 'high',
        baseline: { pageMetrics: null, keywordMetrics: [] },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: past, status: 'pending' },
        ],
        impacts: [],
      };

      const env = createMockEnv({ 'improvement:impr-nobase': record });
      const result = await measureImprovementRecords(sampleConsolidatedData(), env);

      expect(result.measured).toBe(1);
      expect(result.impacts[0].success).toBeNull();
      expect(result.impacts[0].reason).toBe('no-baseline');
    });

    it('handles page not found in current GSC data', async () => {
      const past = new Date(Date.now() - 8 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-gone',
        status: 'tracking',
        contentChange: { url: 'https://example.com/products/discontinued', entityType: 'product', changeType: 'deleted' },
        severity: 'high',
        baseline: { pageMetrics: { clicks: 20, impressions: 500, ctr: 0.04, position: 15 }, keywordMetrics: [] },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: past, status: 'pending' },
        ],
        impacts: [],
      };

      const env = createMockEnv({ 'improvement:impr-gone': record });
      const result = await measureImprovementRecords(sampleConsolidatedData(), env);

      expect(result.measured).toBe(1);
      expect(result.impacts[0].success).toBeNull();
      expect(result.impacts[0].reason).toBe('page-not-in-gsc');
    });

    it('returns empty for no KV', async () => {
      const result = await measureImprovementRecords(sampleConsolidatedData(), {});
      expect(result.measured).toBe(0);
      expect(result.impacts).toEqual([]);
    });

    it('stores impact summary when record is fully measured', async () => {
      const past = new Date(Date.now() - 1 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-complete',
        status: 'tracking',
        contentChange: {
          url: 'https://example.com/products/leather-wallet',
          entityType: 'product',
          changeType: 'modified',
          modifications: [{ field: 'title' }, { field: 'content' }],
        },
        severity: 'high',
        baseline: {
          pageMetrics: { clicks: 45, impressions: 1200, ctr: 0.0375, position: 12.3 },
          keywordMetrics: [],
        },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: past, status: 'completed' },
          { daysAfter: 14, scheduledAt: past, status: 'completed' },
          { daysAfter: 28, scheduledAt: past, status: 'pending' },
        ],
        impacts: [
          { daysAfter: 7, success: true, confidence: 0.7 },
          { daysAfter: 14, success: true, confidence: 0.85 },
        ],
      };

      const env = createMockEnv({ 'improvement:impr-complete': record });
      await measureImprovementRecords(sampleConsolidatedData(), env);

      // Should have stored an impact summary
      const impactKey = 'improvement-impact:impr-complete';
      const impact = await env.KV_HISTORY.get(impactKey, 'json');
      expect(impact).not.toBeNull();
      expect(impact.recordId).toBe('impr-complete');
      expect(impact.verdict).toBeDefined();
      expect(impact.modifications).toEqual(['title', 'content']);
    });
  });

  describe('Impact evaluation', () => {
    it('detects positive impact from clicks + position improvement', async () => {
      const past = new Date(Date.now() - 15 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-positive',
        status: 'tracking',
        contentChange: { url: 'https://example.com/products/leather-wallet', entityType: 'product', changeType: 'modified' },
        severity: 'high',
        baseline: {
          pageMetrics: { clicks: 40, impressions: 1000, ctr: 0.04, position: 15 },
          keywordMetrics: [],
        },
        measurementSchedule: [
          { daysAfter: 14, scheduledAt: past, status: 'pending' },
        ],
        impacts: [],
      };

      const env = createMockEnv({ 'improvement:impr-positive': record });
      const data = {
        gsc: {
          pages: [{ page: 'https://example.com/products/leather-wallet', clicks: 60, impressions: 1500, ctr: 0.04, position: 10 }],
          queryPageMap: [],
        },
      };

      const result = await measureImprovementRecords(data, env);
      expect(result.impacts[0].success).toBe(true);
      expect(result.impacts[0].confidence).toBeGreaterThan(0);
      expect(result.impacts[0].deltas.clicks).toBe(20);
      expect(result.impacts[0].deltas.position).toBe(5); // 15 - 10 = 5 (improved)
    });

    it('detects negative impact from drops', async () => {
      const past = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-negative',
        status: 'tracking',
        contentChange: { url: 'https://example.com/products/leather-wallet', entityType: 'product', changeType: 'modified' },
        severity: 'high',
        baseline: {
          pageMetrics: { clicks: 40, impressions: 1000, ctr: 0.04, position: 10 },
          keywordMetrics: [],
        },
        measurementSchedule: [
          { daysAfter: 28, scheduledAt: past, status: 'pending' },
        ],
        impacts: [],
      };

      const env = createMockEnv({ 'improvement:impr-negative': record });
      const data = {
        gsc: {
          pages: [{ page: 'https://example.com/products/leather-wallet', clicks: 15, impressions: 500, ctr: 0.03, position: 25 }],
          queryPageMap: [],
        },
      };

      const result = await measureImprovementRecords(data, env);
      expect(result.impacts[0].success).toBe(false);
    });
  });

  describe('verdict computation', () => {
    it('uses 28-day measurement as primary', async () => {
      const past = new Date(Date.now() - 1 * 86400 * 1000).toISOString();
      const record = {
        id: 'impr-verdict',
        status: 'tracking',
        contentChange: { url: 'https://example.com/products/leather-wallet', entityType: 'product', changeType: 'modified' },
        severity: 'high',
        baseline: { pageMetrics: { clicks: 40, impressions: 1000, ctr: 0.04, position: 10 }, keywordMetrics: [] },
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: past, status: 'completed' },
          { daysAfter: 14, scheduledAt: past, status: 'completed' },
          { daysAfter: 28, scheduledAt: past, status: 'pending' },
        ],
        impacts: [
          { daysAfter: 7, success: true, confidence: 0.6 },
          { daysAfter: 14, success: true, confidence: 0.7 },
        ],
      };

      const env = createMockEnv({ 'improvement:impr-verdict': record });
      // Positive 28-day reading
      const data = {
        gsc: {
          pages: [{ page: 'https://example.com/products/leather-wallet', clicks: 80, impressions: 2000, ctr: 0.04, position: 5 }],
          queryPageMap: [],
        },
      };

      await measureImprovementRecords(data, env);
      const updated = await env.KV_HISTORY.get('improvement:impr-verdict', 'json');
      expect(updated.verdict).toBe('positive');
    });
  });
});
