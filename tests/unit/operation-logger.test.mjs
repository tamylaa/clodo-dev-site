/**
 * Tests for src/utils/operation-logger.mjs — Operation logger & health
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { logOperation, getHealthSummary } from '../../src/utils/operation-logger.mjs';

// ── Mock KV ──

function createMockKV() {
  const store = {};
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (!val) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, value, opts) => {
      store[key] = typeof value === 'string' ? value : JSON.stringify(value);
    }),
    _store: store,
  };
}

describe('Operation Logger', () => {
  let kv;

  beforeEach(() => {
    kv = createMockKV();
  });

  describe('logOperation', () => {
    it('writes an entry to the ops-log key', async () => {
      await logOperation(kv, 'gsc-fetch', 'ok', 1234);

      expect(kv.put).toHaveBeenCalledTimes(1);
      const [key, value] = kv.put.mock.calls[0];
      expect(key).toBe('ops-log');
      const entries = JSON.parse(value);
      expect(entries).toHaveLength(1);
      expect(entries[0].op).toBe('gsc-fetch');
      expect(entries[0].status).toBe('ok');
      expect(entries[0].durationMs).toBe(1234);
      expect(entries[0].ts).toBeDefined();
    });

    it('appends to existing entries', async () => {
      await logOperation(kv, 'op1', 'ok', 100);
      await logOperation(kv, 'op2', 'error', 200, { error: 'fail' });

      const entries = JSON.parse(kv._store['ops-log']);
      expect(entries).toHaveLength(2);
      expect(entries[1].error).toBe('fail');
    });

    it('uses prefix for multi-tenant scoping', async () => {
      await logOperation(kv, 'test-op', 'ok', 50, {}, 'site1:');

      expect(kv.put.mock.calls[0][0]).toBe('site1:ops-log');
    });

    it('includes optional metadata (provider, tokens, cost)', async () => {
      await logOperation(kv, 'ai-complete', 'ok', 500, {
        provider: 'anthropic',
        tokens: { input: 100, output: 50 },
        cost: 0.001,
      });

      const entries = JSON.parse(kv._store['ops-log']);
      expect(entries[0].provider).toBe('anthropic');
      expect(entries[0].tokens).toEqual({ input: 100, output: 50 });
      expect(entries[0].cost).toBe(0.001);
    });

    it('truncates long error messages to 200 chars', async () => {
      const longError = 'x'.repeat(500);
      await logOperation(kv, 'fail-op', 'error', 100, { error: longError });

      const entries = JSON.parse(kv._store['ops-log']);
      expect(entries[0].error.length).toBe(200);
    });

    it('does not throw when KV is null', async () => {
      // Should be a no-op
      await expect(logOperation(null, 'test', 'ok', 100)).resolves.toBeUndefined();
    });

    it('trims entries to MAX_LOG_ENTRIES', async () => {
      // Pre-populate with 200 entries
      const existing = Array.from({ length: 200 }, (_, i) => ({
        op: `op-${i}`, status: 'ok', durationMs: 10, ts: new Date().toISOString()
      }));
      kv._store['ops-log'] = JSON.stringify(existing);

      await logOperation(kv, 'new-op', 'ok', 100);

      const entries = JSON.parse(kv._store['ops-log']);
      expect(entries.length).toBeLessThanOrEqual(200);
      expect(entries[entries.length - 1].op).toBe('new-op');
    });
  });

  describe('getHealthSummary', () => {
    it('returns "unknown" when no entries exist', async () => {
      const result = await getHealthSummary(kv);
      expect(result.status).toBe('unknown');
    });

    it('returns "healthy" when all ops succeed', async () => {
      const now = new Date();
      const entries = Array.from({ length: 10 }, () => ({
        op: 'gsc-fetch', status: 'ok', durationMs: 500, ts: now.toISOString()
      }));
      kv._store['ops-log'] = JSON.stringify(entries);

      const result = await getHealthSummary(kv);
      expect(result.status).toBe('healthy');
      expect(result.errorRate).toBe(0);
      expect(result.totalOps).toBe(10);
    });

    it('returns "degraded" when error rate > 50%', async () => {
      const now = new Date();
      const entries = [
        { op: 'ai', status: 'ok', durationMs: 100, ts: now.toISOString() },
        { op: 'ai', status: 'error', durationMs: 100, ts: now.toISOString() },
        { op: 'ai', status: 'error', durationMs: 100, ts: now.toISOString() },
        { op: 'ai', status: 'timeout', durationMs: 100, ts: now.toISOString() },
      ];
      kv._store['ops-log'] = JSON.stringify(entries);

      const result = await getHealthSummary(kv);
      expect(result.status).toBe('degraded');
      expect(result.errorRate).toBe(75);
    });

    it('excludes entries older than 24 hours', async () => {
      const old = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
      const recent = new Date().toISOString();
      const entries = [
        { op: 'old-op', status: 'error', durationMs: 100, ts: old },
        { op: 'new-op', status: 'ok', durationMs: 100, ts: recent },
      ];
      kv._store['ops-log'] = JSON.stringify(entries);

      const result = await getHealthSummary(kv);
      expect(result.totalOps).toBe(1);
      expect(result.operations['old-op']).toBeUndefined();
    });

    it('computes avgMs per operation', async () => {
      const now = new Date().toISOString();
      const entries = [
        { op: 'gsc', status: 'ok', durationMs: 100, ts: now },
        { op: 'gsc', status: 'ok', durationMs: 300, ts: now },
        { op: 'gsc', status: 'ok', durationMs: 200, ts: now },
      ];
      kv._store['ops-log'] = JSON.stringify(entries);

      const result = await getHealthSummary(kv);
      expect(result.operations.gsc.avgMs).toBe(200);
      expect(result.operations.gsc.total).toBe(3);
    });

    it('returns unknown when KV get returns null', async () => {
      kv.get.mockResolvedValue(null);
      const result = await getHealthSummary(kv);
      expect(result.status).toBe('unknown');
    });

    it('returns "unknown" when KV is null', async () => {
      const result = await getHealthSummary(null);
      expect(result.status).toBe('unknown');
    });
  });
});
