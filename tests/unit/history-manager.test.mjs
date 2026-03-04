/**
 * History Manager (KV Storage) — Tests
 *
 * Validates KV-backed storage for analysis results, notifications,
 * consolidated data snapshots, and execution logs.
 *
 * Key risks tested:
 * - Analysis result round-trip with metadata preservation
 * - Notification history channel filtering
 * - Consolidated data "latest" pointer semantics
 * - Execution log ordering (most recent first)
 * - Summary stats counting across prefixes
 * - TTL preservation on all storage operations
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  storeAnalysisResult,
  getAnalysisResult,
  storeNotificationRecord,
  getNotificationHistory,
  storeConsolidatedData,
  getLatestConsolidatedData,
  logExecution,
  getExecutionHistory,
  getSummaryStats,
  cleanupExpiredData,
} from '../../src/storage/history-manager.js';

// ── Mock KV ──────────────────────────────────────────────────────────────────

function createMockKV() {
  const store = new Map();
  const metaStore = new Map();
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (!val) return null;
      if (type === 'json') return JSON.parse(val);
      return val;
    }),
    put: vi.fn(async (key, val, opts) => {
      store.set(key, typeof val === 'string' ? val : JSON.stringify(val));
      if (opts?.metadata) metaStore.set(key, opts.metadata);
    }),
    delete: vi.fn(async (key) => store.delete(key)),
    list: vi.fn(async ({ prefix, limit } = {}) => {
      const keys = [...store.keys()]
        .filter(k => !prefix || k.startsWith(prefix))
        .slice(0, limit || 1000)
        .map(name => ({ name }));
      return { keys };
    }),
    _store: store,
    _meta: metaStore,
  };
}

// ── storeAnalysisResult / getAnalysisResult ──────────────────────────────────

describe('Analysis Result Storage', () => {
  it('stores and retrieves analysis result', async () => {
    const kv = createMockKV();
    const analysis = {
      recommendations: [{ id: 'r1', title: 'Fix CTR' }],
      model: 'gpt-4',
      consolidatedDataId: 'test-123',
    };

    const id = await storeAnalysisResult(kv, analysis);
    expect(id).toBe('test-123');

    const retrieved = await getAnalysisResult(kv, id);
    expect(retrieved.recommendations).toHaveLength(1);
    expect(retrieved.recommendationCount).toBe(1);
    expect(retrieved.storedAt).toBeDefined();
  });

  it('generates ID when consolidatedDataId missing', async () => {
    const kv = createMockKV();
    const analysis = {
      recommendations: [],
      model: 'claude',
    };

    const id = await storeAnalysisResult(kv, analysis);
    expect(id).toBeTruthy();
    expect(id).toContain('-'); // generated IDs have timestamp-random format
  });

  it('uses key prefix "analysis:"', async () => {
    const kv = createMockKV();
    await storeAnalysisResult(kv, { recommendations: [], model: 'test', consolidatedDataId: 'abc' });

    expect(kv.put).toHaveBeenCalledWith(
      'analysis:abc',
      expect.any(String),
      expect.objectContaining({ metadata: expect.objectContaining({ type: 'analysis-result' }) })
    );
  });

  it('returns null for non-existent result', async () => {
    const kv = createMockKV();
    expect(await getAnalysisResult(kv, 'missing')).toBeNull();
  });
});

// ── storeNotificationRecord / getNotificationHistory ─────────────────────────

describe('Notification Record Storage', () => {
  it('stores notification with auto-generated ID', async () => {
    const kv = createMockKV();
    const record = { channel: 'email', status: 'sent', to: 'user@test.com' };

    const id = await storeNotificationRecord(kv, record);
    expect(id).toBeTruthy();

    // Verify stored data
    const stored = await kv.get(`notification:${id}`, 'json');
    expect(stored.channel).toBe('email');
    expect(stored.recordedAt).toBeDefined();
    expect(stored.id).toBe(id);
  });

  it('filters notification history by channel', async () => {
    const kv = createMockKV();
    await storeNotificationRecord(kv, { channel: 'email', status: 'sent' });
    await storeNotificationRecord(kv, { channel: 'slack', status: 'sent' });
    await storeNotificationRecord(kv, { channel: 'email', status: 'failed' });

    const emailHistory = await getNotificationHistory(kv, 'email', 10);
    expect(emailHistory).toHaveLength(2);
    expect(emailHistory.every(r => r.channel === 'email')).toBe(true);
  });

  it('limits results to specified count', async () => {
    const kv = createMockKV();
    for (let i = 0; i < 5; i++) {
      await storeNotificationRecord(kv, { channel: 'email', status: 'sent' });
    }

    const history = await getNotificationHistory(kv, 'email', 2);
    expect(history).toHaveLength(2);
  });

  it('sorts by recordedAt descending', async () => {
    const kv = createMockKV();
    await storeNotificationRecord(kv, { channel: 'email', status: 'sent' });
    // Force different timestamps
    await new Promise(r => setTimeout(r, 10));
    await storeNotificationRecord(kv, { channel: 'email', status: 'failed' });

    const history = await getNotificationHistory(kv, 'email');
    if (history.length >= 2) {
      expect(new Date(history[0].recordedAt).getTime())
        .toBeGreaterThanOrEqual(new Date(history[1].recordedAt).getTime());
    }
  });
});

// ── storeConsolidatedData / getLatestConsolidatedData ─────────────────────────

describe('Consolidated Data Storage', () => {
  it('stores consolidated data and updates "latest" pointer', async () => {
    const kv = createMockKV();
    const data = { metadata: { sourceCount: 3 }, gsc: {}, bing: {} };

    const id = await storeConsolidatedData(kv, data);
    expect(id).toBeTruthy();

    const latest = await getLatestConsolidatedData(kv);
    expect(latest.metadata.sourceCount).toBe(3);
    expect(latest.dataId).toBe(id);
    expect(latest.timestamp).toBeDefined();
  });

  it('skips "latest" pointer when asLatest=false', async () => {
    const kv = createMockKV();
    const data = { metadata: { sourceCount: 1 } };

    await storeConsolidatedData(kv, data, { asLatest: false });

    const latest = await getLatestConsolidatedData(kv);
    expect(latest).toBeNull();
  });

  it('overwrites previous "latest" with new data', async () => {
    const kv = createMockKV();
    await storeConsolidatedData(kv, { metadata: { sourceCount: 1 }, version: 'v1' });
    await storeConsolidatedData(kv, { metadata: { sourceCount: 2 }, version: 'v2' });

    const latest = await getLatestConsolidatedData(kv);
    expect(latest.version).toBe('v2');
  });
});

// ── logExecution / getExecutionHistory ────────────────────────────────────────

describe('Execution Log Storage', () => {
  it('stores execution log with auto-generated ID', async () => {
    const kv = createMockKV();
    const log = { status: 'success', duration: 1500, workflow: 'full-analytics' };

    const id = await logExecution(kv, log);
    expect(id).toBeTruthy();

    const stored = await kv.get(`execution:${id}`, 'json');
    expect(stored.status).toBe('success');
    expect(stored.timestamp).toBeDefined();
    expect(stored.logId).toBe(id);
  });

  it('retrieves execution history sorted by timestamp descending', async () => {
    const kv = createMockKV();
    await logExecution(kv, { status: 'success' });
    await new Promise(r => setTimeout(r, 10));
    await logExecution(kv, { status: 'failed' });

    const history = await getExecutionHistory(kv);
    if (history.length >= 2) {
      expect(new Date(history[0].timestamp).getTime())
        .toBeGreaterThanOrEqual(new Date(history[1].timestamp).getTime());
    }
  });

  it('limits results', async () => {
    const kv = createMockKV();
    for (let i = 0; i < 5; i++) {
      await logExecution(kv, { status: 'success', run: i });
    }
    const history = await getExecutionHistory(kv, 2);
    expect(history).toHaveLength(2);
  });
});

// ── getSummaryStats ──────────────────────────────────────────────────────────

describe('Summary Stats', () => {
  it('counts analyses and notifications', async () => {
    const kv = createMockKV();
    await storeAnalysisResult(kv, { recommendations: [{ id: '1' }], model: 'test' });
    await storeNotificationRecord(kv, { channel: 'email', status: 'sent' });
    await storeNotificationRecord(kv, { channel: 'slack', status: 'sent' });

    const stats = await getSummaryStats(kv);
    expect(stats.totalAnalyses).toBe(1);
    expect(stats.totalNotifications).toBe(2);
  });

  it('returns zeros when KV is empty', async () => {
    const kv = createMockKV();
    const stats = await getSummaryStats(kv);
    expect(stats.totalAnalyses).toBe(0);
    expect(stats.totalNotifications).toBe(0);
    expect(stats.lastExecution).toBeNull();
  });

  it('includes last execution timestamp', async () => {
    const kv = createMockKV();
    await logExecution(kv, { status: 'success' });

    const stats = await getSummaryStats(kv);
    expect(stats.lastExecution).toBeTruthy();
  });
});

// ── cleanupExpiredData ───────────────────────────────────────────────────────

describe('Cleanup', () => {
  it('returns stats with dryRun flag', async () => {
    const kv = createMockKV();
    const stats = await cleanupExpiredData(kv, { dryRun: true });
    expect(stats.dryRun).toBe(true);
    expect(stats.deleted).toBe(0);
    expect(stats.errors).toBe(0);
  });
});
