import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  logPlatformApiUsage,
  isWithinPlatformBudget,
  getPlatformApiSummary
} from '../../src/database/platform-api-tracker.mjs';

// ── D1 Mock ──────────────────────────────────────────────────────────────

function makeD1(rows = [], firstRow = null) {
  const stmt = {
    bind: vi.fn(function () { return this; }),
    run: vi.fn(async () => ({ success: true })),
    first: vi.fn(async () => firstRow),
    all: vi.fn(async () => ({ results: rows })),
  };
  return {
    prepare: vi.fn(() => stmt),
    _stmt: stmt,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('platform-api-tracker.mjs', () => {

  describe('logPlatformApiUsage()', () => {
    it('inserts a row into D1 with all fields', async () => {
      const db = makeD1();
      await logPlatformApiUsage(db, 'user@test.com', 'ai_welcome', 'anthropic', {
        tokensUsed: 500,
        costEstimateUsd: 0.005,
        context: 'first_connect'
      });

      expect(db.prepare).toHaveBeenCalledOnce();
      expect(db._stmt.bind).toHaveBeenCalledWith(
        expect.any(String),  // id (UUID)
        'user@test.com',
        'ai_welcome',
        'anthropic',
        500,
        0.005,
        'first_connect',
        expect.any(Number)   // timestamp
      );
      expect(db._stmt.run).toHaveBeenCalledOnce();
    });

    it('defaults to 0 tokens, 0 cost, "unknown" context when details omitted', async () => {
      const db = makeD1();
      await logPlatformApiUsage(db, 'u@t.com', 'pagespeed', 'pagespeed');

      const args = db._stmt.bind.mock.calls[0];
      expect(args[4]).toBe(0);          // tokensUsed
      expect(args[5]).toBe(0);          // costEstimateUsd
      expect(args[6]).toBe('unknown');  // context
    });

    it('does not throw when D1 fails (non-fatal)', async () => {
      const db = makeD1();
      db._stmt.run.mockRejectedValueOnce(new Error('D1 offline'));
      // Should not throw
      await logPlatformApiUsage(db, 'x@x.com', 'ai_enrichment', 'openai');
    });
  });

  describe('isWithinPlatformBudget()', () => {
    it('returns true when under $0.50 daily limit', async () => {
      const db = makeD1([], { daily_cost: 0.10 });
      const result = await isWithinPlatformBudget(db, 'cheap@user.com');
      expect(result).toBe(true);
    });

    it('returns false when at or above $0.50', async () => {
      const db = makeD1([], { daily_cost: 0.55 });
      const result = await isWithinPlatformBudget(db, 'spendy@user.com');
      expect(result).toBe(false);
    });

    it('returns true when daily_cost is exactly 0', async () => {
      const db = makeD1([], { daily_cost: 0 });
      const result = await isWithinPlatformBudget(db, 'new@user.com');
      expect(result).toBe(true);
    });

    it('returns true when no rows (null result)', async () => {
      const db = makeD1([], null);
      const result = await isWithinPlatformBudget(db, 'first@user.com');
      expect(result).toBe(true);
    });

    it('fails open when D1 throws (returns true)', async () => {
      const db = makeD1();
      db._stmt.first.mockRejectedValueOnce(new Error('D1 crash'));
      const result = await isWithinPlatformBudget(db, 'err@user.com');
      expect(result).toBe(true);
    });

    it('passes correct time window (24h ago) to query', async () => {
      const db = makeD1([], { daily_cost: 0 });
      const before = Date.now() - 86400000;
      await isWithinPlatformBudget(db, 'time@user.com');

      const args = db._stmt.bind.mock.calls[0];
      expect(args[0]).toBe('time@user.com');
      // The timestamp should be approximately 24h ago
      expect(args[1]).toBeGreaterThanOrEqual(before - 100);
      expect(args[1]).toBeLessThanOrEqual(Date.now() - 86400000 + 100);
    });
  });

  describe('getPlatformApiSummary()', () => {
    it('returns results from D1 for default 30-day window', async () => {
      const mockRows = [
        { api_type: 'ai_welcome', provider: 'anthropic', total_cost: 0.15, call_count: 30 },
        { api_type: 'pagespeed', provider: 'pagespeed', total_cost: 0, call_count: 25 }
      ];
      const db = makeD1(mockRows);
      const result = await getPlatformApiSummary(db);

      expect(result).toEqual(mockRows);
      expect(db.prepare).toHaveBeenCalledOnce();
      expect(db._stmt.bind).toHaveBeenCalledWith(expect.any(Number));
    });

    it('accepts custom days parameter', async () => {
      const db = makeD1([]);
      const before = Date.now() - (7 * 86400000);
      await getPlatformApiSummary(db, 7);

      const ts = db._stmt.bind.mock.calls[0][0];
      expect(ts).toBeGreaterThanOrEqual(before - 100);
    });

    it('returns empty array on D1 failure', async () => {
      const db = makeD1();
      db._stmt.all.mockRejectedValueOnce(new Error('fail'));
      const result = await getPlatformApiSummary(db);
      expect(result).toEqual([]);
    });
  });
});
