import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AIMeter } from '../../src/tenancy/ai-meter.mjs';

// ─── Mock KV ──────────────────────────────────────────────────────────────

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (val === undefined) return null;
      return type === 'json' ? (typeof val === 'string' ? JSON.parse(val) : val) : val;
    }),
    put: vi.fn(async (key, val) => {
      store[key] = typeof val === 'string' ? val : JSON.stringify(val);
    }),
    delete: vi.fn(async () => {}),
    _store: store
  };
}

function createMockTenant(siteId, tier, kvData = {}) {
  const kv = createMockKV(kvData);
  return {
    siteId,
    config: { shopify: { planTier: tier } },
    kvGet: (k, t) => kv.get(`${siteId}:${k}`, t),
    kvPut: (k, v, o) => kv.put(`${siteId}:${k}`, v, o),
    _kv: kv
  };
}

describe('AIMeter', () => {
  describe('Tier quotas', () => {
    it('starter tier has 50 calls/month', async () => {
      const tenant = createMockTenant('site-1', 'starter');
      const meter = new AIMeter(tenant);
      const summary = await meter.getSummary();
      expect(summary.callsLimit).toBe(50);
      expect(summary.calls).toBe(0);
      expect(summary.remaining).toBe(50);
    });

    it('growth tier has 500 calls/month', async () => {
      const tenant = createMockTenant('site-1', 'growth');
      const meter = new AIMeter(tenant);
      const summary = await meter.getSummary();
      expect(summary.callsLimit).toBe(500);
    });

    it('pro tier has 2000 calls/month', async () => {
      const tenant = createMockTenant('site-1', 'pro');
      const meter = new AIMeter(tenant);
      const summary = await meter.getSummary();
      expect(summary.callsLimit).toBe(2000);
    });

    it('enterprise tier has unlimited calls', async () => {
      const tenant = createMockTenant('site-1', 'enterprise');
      const meter = new AIMeter(tenant);
      const summary = await meter.getSummary();
      expect(summary.callsLimit).toBe('unlimited');
    });
  });

  describe('canCall', () => {
    it('returns true when under quota', async () => {
      const tenant = createMockTenant('site-1', 'starter');
      const meter = new AIMeter(tenant);
      expect(await meter.canCall()).toBe(true);
    });

    it('returns false when over quota', async () => {
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const usageKey = `site-1:usage:ai:${monthKey}`;
      const tenant = createMockTenant('site-1', 'starter', {
        [usageKey]: JSON.stringify({ calls: 50, tokens: 10000 })
      });
      const meter = new AIMeter(tenant);
      expect(await meter.canCall()).toBe(false);
    });

    it('always returns true for enterprise tier', async () => {
      const tenant = createMockTenant('site-1', 'enterprise');
      const meter = new AIMeter(tenant);
      expect(await meter.canCall()).toBe(true);
    });
  });

  describe('record', () => {
    it('increments usage counters', async () => {
      const tenant = createMockTenant('site-1', 'pro');
      const meter = new AIMeter(tenant);
      await meter.record(3, 1500);
      expect(tenant._kv.put).toHaveBeenCalled();

      // Verify the stored data
      const putCall = tenant._kv.put.mock.calls[0];
      const stored = JSON.parse(putCall[1]);
      expect(stored.calls).toBe(3);
      expect(stored.tokens).toBe(1500);
    });

    it('accumulates usage across multiple records', async () => {
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const usageKey = `site-1:usage:ai:${monthKey}`;
      const tenant = createMockTenant('site-1', 'pro', {
        [usageKey]: JSON.stringify({ calls: 10, tokens: 5000 })
      });
      const meter = new AIMeter(tenant);
      await meter.record(5, 2000);

      const putCall = tenant._kv.put.mock.calls[0];
      const stored = JSON.parse(putCall[1]);
      expect(stored.calls).toBe(15);
      expect(stored.tokens).toBe(7000);
    });
  });

  describe('getSummary', () => {
    it('returns correct summary with usage', async () => {
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const usageKey = `site-1:usage:ai:${monthKey}`;
      const tenant = createMockTenant('site-1', 'growth', {
        [usageKey]: JSON.stringify({ calls: 123, tokens: 50000 })
      });
      const meter = new AIMeter(tenant);
      const summary = await meter.getSummary();
      expect(summary.calls).toBe(123);
      expect(summary.callsLimit).toBe(500);
      expect(summary.remaining).toBe(377);
      expect(summary.tokens).toBe(50000);
    });
  });
});
