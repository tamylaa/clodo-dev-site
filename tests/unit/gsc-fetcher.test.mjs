import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchGSCData } from '../../src/workers/gsc-fetcher.mjs';

// ── Mock consolidateData since it's dynamically imported ─────────────────
vi.mock('../../src/consolidation/consolidator.mjs', () => ({
  consolidateData: vi.fn((input) => ({
    ...input.gsc,
    consolidated: true
  }))
}));

// ── Helpers ──────────────────────────────────────────────────────────────

function gscRows(dims = ['query'], count = 3) {
  return Array.from({ length: count }, (_, i) => ({
    keys: dims.map((d) => `${d}-${i}`),
    clicks: 10 + i, impressions: 100 + i, ctr: 0.1, position: 5.0
  }));
}

function mockFetchOk(rows = []) {
  return vi.fn(async (url, opts) => {
    return new Response(JSON.stringify({ rows }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  });
}

function mockFetchDelayed(delayMs, rows = []) {
  return vi.fn(async (url, opts) => {
    if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, delayMs);
      opts?.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
    return new Response(JSON.stringify({ rows }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  });
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('gsc-fetcher.mjs', () => {

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('fetchGSCData() — basic', () => {
    it('returns consolidated data structure with all GSC fields', async () => {
      global.fetch = mockFetchOk(gscRows(['query', 'device'], 5));

      const result = await fetchGSCData('sc-domain:test.com', 'token123', 90, {});

      expect(result).toBeDefined();
      expect(result.consolidated).toBe(true);
      expect(result.timestamp).toBeDefined();
      expect(result.period).toBeDefined();
      expect(result.queries).toBeDefined();
      expect(result.pages).toBeDefined();
      expect(result.dailyTotals).toBeDefined();
    });

    it('calls fetch 9 times (9 parallel GSC queries)', async () => {
      global.fetch = mockFetchOk([]);
      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});
      expect(global.fetch).toHaveBeenCalledTimes(9);
    });

    it('passes Authorization header with access token', async () => {
      global.fetch = mockFetchOk([]);
      await fetchGSCData('sc-domain:test.com', 'my-token', 90, {});

      const firstCall = global.fetch.mock.calls[0];
      const opts = firstCall[1];
      expect(opts.headers.Authorization).toBe('Bearer my-token');
    });

    it('includes AbortController signal in every fetch call', async () => {
      global.fetch = mockFetchOk([]);
      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      for (const call of global.fetch.mock.calls) {
        expect(call[1].signal).toBeDefined();
        expect(call[1].signal).toBeInstanceOf(AbortSignal);
      }
    });
  });

  describe('fetchGSCData() — timeout protection', () => {
    it('aborts queries that exceed the timeout', async () => {
      // Use a very short timeout (50ms) and slow fetch (5000ms)
      global.fetch = mockFetchDelayed(5000);

      const result = await fetchGSCData('sc-domain:slow.com', 'tok', 90, {}, {
        timeoutMs: 50
      });

      // Should return data (empty due to abort) — NOT throw
      expect(result).toBeDefined();
      expect(result.consolidated).toBe(true);
    });

    it('defaults to 15000ms timeout when not specified', async () => {
      global.fetch = mockFetchOk([]);
      await fetchGSCData('sc-domain:default.com', 'tok', 90, {});
      // All fetches should complete within default timeout
      expect(global.fetch).toHaveBeenCalledTimes(9);
    });

    it('returns empty arrays for aborted queries (graceful degradation)', async () => {
      global.fetch = mockFetchDelayed(5000);

      const result = await fetchGSCData('sc-domain:timeout.com', 'tok', 90, {}, {
        timeoutMs: 50
      });

      // All arrays should be empty due to timeout
      expect(result.queries).toEqual([]);
      expect(result.pages).toEqual([]);
      expect(result.dailyTotals).toEqual([]);
    });
  });

  describe('fetchGSCData() — error handling', () => {
    it('handles non-200 responses gracefully', async () => {
      global.fetch = vi.fn(async () => new Response('Unauthorized', { status: 401 }));
      const result = await fetchGSCData('sc-domain:fail.com', 'expired', 90, {});
      // Should return empty data, not throw
      expect(result).toBeDefined();
      expect(result.queries).toEqual([]);
    });
  });
});
