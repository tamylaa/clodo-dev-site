import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock resilientFetch since gsc-fetcher now uses it ────────────────────
vi.mock('../../src/utils/resilient-fetch.mjs', () => ({
  resilientFetch: vi.fn(),
}));

vi.mock('../../src/consolidation/consolidator.mjs', () => ({
  consolidateData: vi.fn((input) => ({
    ...input.gsc,
    consolidated: true
  }))
}));

// Mock circuit breaker to pass through (tests isolate gsc-fetcher, not breaker)
const mockGetCircuitBreaker = vi.fn(() => ({
  execute: (fn) => fn(),
  state: 'CLOSED',
}));

vi.mock('../../src/utils/circuit-breaker.mjs', () => ({
  getCircuitBreaker: mockGetCircuitBreaker,
}));

// Mock SLI collector to no-op
vi.mock('../../src/observability/sli-slo.mjs', () => ({
  sli: { recordServiceLatency: vi.fn(), recordCircuitTrip: vi.fn() },
}));

const { resilientFetch } = await import('../../src/utils/resilient-fetch.mjs');
const { fetchGSCData } = await import('../../src/extractors/gsc-fetcher.mjs');

// ── Helpers ──────────────────────────────────────────────────────────────

function gscRows(dims = ['query'], count = 3) {
  return Array.from({ length: count }, (_, i) => ({
    keys: dims.map((d) => `${d}-${i}`),
    clicks: 10 + i, impressions: 100 + i, ctr: 0.1, position: 5.0
  }));
}

function okResp(rows = []) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ rows }),
  };
}

function errorResp(status = 401) {
  return {
    ok: false,
    status,
    statusText: 'Unauthorized',
    json: () => Promise.resolve({}),
  };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('gsc-fetcher.mjs', () => {

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('fetchGSCData() — basic', () => {
    it('returns consolidated data structure with all GSC fields', async () => {
      resilientFetch.mockResolvedValue(okResp(gscRows(['query', 'device'], 5)));

      const result = await fetchGSCData('sc-domain:test.com', 'token123', 90, {});

      expect(result).toBeDefined();
      expect(result.consolidated).toBe(true);
      expect(result.timestamp).toBeDefined();
      expect(result.period).toBeDefined();
      expect(result.queries).toBeDefined();
      expect(result.pages).toBeDefined();
      expect(result.dailyTotals).toBeDefined();
    });

    it('calls resilientFetch 9 times (9 parallel GSC queries)', async () => {
      resilientFetch.mockResolvedValue(okResp([]));
      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});
      expect(resilientFetch).toHaveBeenCalledTimes(9);
    });

    it('passes Authorization header with access token', async () => {
      resilientFetch.mockResolvedValue(okResp([]));
      await fetchGSCData('sc-domain:test.com', 'my-token', 90, {});

      const firstCall = resilientFetch.mock.calls[0];
      const opts = firstCall[1];
      expect(opts.headers.Authorization).toBe('Bearer my-token');
    });

    it('includes abort signal in every fetch call', async () => {
      resilientFetch.mockResolvedValue(okResp([]));
      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      for (const call of resilientFetch.mock.calls) {
        expect(call[1].signal).toBeDefined();
      }
    });
  });

  describe('fetchGSCData() — _meta tracking', () => {
    it('sets _meta.complete=true when all queries succeed', async () => {
      resilientFetch.mockResolvedValue(okResp([]));

      const result = await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      expect(result._meta).toBeDefined();
      expect(result._meta.complete).toBe(true);
      expect(result._meta.missingDimensions).toEqual([]);
      expect(result._meta.queryCount).toBe(9);
    });

    it('tracks failed queries in _meta.missingDimensions', async () => {
      // First 5 succeed, last 4 fail
      for (let i = 0; i < 5; i++) resilientFetch.mockResolvedValueOnce(okResp([]));
      for (let i = 0; i < 4; i++) resilientFetch.mockRejectedValueOnce(new Error('timeout'));

      const result = await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      expect(result._meta.complete).toBe(false);
      expect(result._meta.missingDimensions.length).toBe(4);
    });

    it('includes fetchedAt and budgetRemainingMs', async () => {
      resilientFetch.mockResolvedValue(okResp([]));

      const result = await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      expect(result._meta.fetchedAt).toBeDefined();
      expect(typeof result._meta.budgetRemainingMs).toBe('number');
    });
  });

  describe('fetchGSCData() — resilience options', () => {
    it('uses retry options (maxAttempts: 2, baseDelayMs: 1000)', async () => {
      resilientFetch.mockResolvedValue(okResp([]));
      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      for (const call of resilientFetch.mock.calls) {
        expect(call[2].maxAttempts).toBe(2);
        expect(call[2].baseDelayMs).toBe(1000);
      }
    });

    it('uses labeled fetch calls for debugging', async () => {
      resilientFetch.mockResolvedValue(okResp([]));
      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      for (const call of resilientFetch.mock.calls) {
        expect(call[2].label).toMatch(/^GSC:/);
      }
    });

    it('scopes circuit breakers by site and dimension to avoid cross-query blast radius', async () => {
      resilientFetch.mockResolvedValue(okResp([]));

      await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      expect(mockGetCircuitBreaker).toHaveBeenCalledTimes(9);
      const names = mockGetCircuitBreaker.mock.calls.map((call) => call[0]);
      expect(names.every((name) => name.startsWith('gsc-api:sc-domain-test-com:'))).toBe(true);
      expect(new Set(names).size).toBe(9);
      expect(names).toContain('gsc-api:sc-domain-test-com:queryxpage');
      expect(names).toContain('gsc-api:sc-domain-test-com:date');
    });
  });

  describe('fetchGSCData() — error handling', () => {
    it('handles non-200 responses gracefully (returns empty arrays)', async () => {
      resilientFetch.mockResolvedValue(errorResp(401));
      const result = await fetchGSCData('sc-domain:fail.com', 'expired', 90, {});
      expect(result).toBeDefined();
      expect(result.queries).toEqual([]);
    });

    it('still returns data when some queries fail', async () => {
      resilientFetch
        .mockResolvedValueOnce(okResp(gscRows(['query', 'page'], 3)))
        .mockRejectedValueOnce(new Error('network error'))
        .mockResolvedValue(okResp([]));

      const result = await fetchGSCData('sc-domain:partial.com', 'tok', 90, {});
      expect(result.queryPageMap.length).toBeGreaterThan(0);
      expect(result._meta.complete).toBe(false);
    });

    it('uses a direct probe when circuit is open and recovers data', async () => {
      const resetSpy = vi.fn();
      mockGetCircuitBreaker.mockImplementation(() => ({
        execute: async () => {
          const err = new Error('Circuit "gsc-api" is OPEN — fast-failing');
          err.name = 'CircuitOpenError';
          throw err;
        },
        reset: resetSpy,
        state: 'OPEN',
      }));

      resilientFetch.mockResolvedValue(okResp([]));

      const result = await fetchGSCData('sc-domain:test.com', 'tok', 90, {});

      expect(result._meta.complete).toBe(true);
      expect(resetSpy).toHaveBeenCalled();
      // One probe attempt per query dimension when breaker fast-fails.
      expect(resilientFetch).toHaveBeenCalledTimes(9);
      expect(
        resilientFetch.mock.calls.every((call) => String(call?.[2]?.label || '').startsWith('GSC:probe:'))
      ).toBe(true);
    });
  });
});
