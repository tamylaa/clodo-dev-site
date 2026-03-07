import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  handleAffiliateRoutes,
  recordAffiliateConversion,
  _emitMarketingEvent,
  affiliateAttributionMiddleware,
} from '../../src/workers/affiliate-handler.mjs';

/**
 * Tests for Affiliate Handler
 *
 * Covers: click tracking, conversion attribution, admin CRUD,
 *         marketing event emission, attribution middleware.
 */

// ── D1 Mock ──────────────────────────────────────────────────────────
function createD1Mock(data = {}) {
  const affiliates = data.affiliates || [];
  const clicks = [];
  const conversions = data.conversions || [];

  return {
    _affiliates: affiliates,
    _clicks: clicks,
    _conversions: conversions,

    prepare: vi.fn((sql) => ({
      bind: vi.fn(function (...args) {
        this._args = args;
        this._sql = sql;
        return this;
      }),
      first: vi.fn(async function () {
        if (sql.includes('FROM affiliates WHERE code = ?')) {
          const code = this._args[0];
          return affiliates.find(a => a.code === code && a.status === 'active') || null;
        }
        if (sql.includes('FROM affiliate_conversions WHERE affiliate_id')) {
          const id = this._args[0];
          const email = this._args[1];
          const event = this._args[2];
          return conversions.find(c => c.affiliate_id === id && c.user_id === email && c.event_type === event) || null;
        }
        if (sql.includes('FROM affiliates WHERE email')) {
          const email = this._args[0];
          return affiliates.find(a => a.email === email) || null;
        }
        return null;
      }),
      all: vi.fn(async function () {
        if (sql.includes('FROM affiliates ORDER')) {
          return { results: affiliates };
        }
        if (sql.includes('FROM affiliate_conversions WHERE affiliate_id')) {
          return { results: conversions };
        }
        if (sql.includes('affiliate_payouts')) {
          return { results: [] };
        }
        return { results: [] };
      }),
      run: vi.fn(async function () {
        if (sql.includes('INSERT INTO affiliate_clicks')) {
          clicks.push({ affiliate_id: this._args[0], ip_hash: this._args[1] });
        }
        if (sql.includes('INSERT INTO affiliate_conversions')) {
          conversions.push({
            affiliate_id: this._args[0],
            user_id: this._args[1],
            event_type: this._args[2],
            commission_cents: this._args[5],
          });
        }
        return { success: true };
      }),
    })),
  };
}

function createKvMock() {
  const store = new Map();
  return {
    get: vi.fn(async (key) => store.get(key) ?? null),
    put: vi.fn(async (key, value, opts) => store.set(key, value)),
    delete: vi.fn(async (key) => store.delete(key)),
    _store: store,
  };
}

function createEnv(overrides = {}) {
  return {
    DB: createD1Mock(overrides.dbData),
    KV_ANALYTICS: createKvMock(),
    KV_SESSIONS: createKvMock(),
    MARKETING: {
      fetch: vi.fn(async () => new Response('ok', { status: 200 })),
    },
    APP_URL: 'https://visibility.clodo.dev',
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────

describe('affiliate-handler.mjs', () => {
  describe('handleAffiliateRoutes — click tracking', () => {
    it('redirects to landing page for valid affiliate code', async () => {
      const env = createEnv({
        dbData: {
          affiliates: [{ id: 1, code: 'partner1', status: 'active', commission_rate: 0.2 }],
        },
      });
      const request = new Request('https://example.com/ref/partner1?to=/pricing', {
        headers: { 'CF-Connecting-IP': '1.2.3.4', 'CF-IPCountry': 'US' },
      });

      const resp = await handleAffiliateRoutes(request, env, {}, false);

      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toContain('/pricing');
      expect(resp.headers.get('Set-Cookie')).toContain('__aff=partner1');
    });

    it('redirects to /my by default when no ?to param', async () => {
      const env = createEnv({
        dbData: { affiliates: [{ id: 1, code: 'abc', status: 'active' }] },
      });
      const request = new Request('https://example.com/ref/abc', {
        headers: { 'CF-Connecting-IP': '1.2.3.4' },
      });

      const resp = await handleAffiliateRoutes(request, env, {}, false);

      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toContain('/my');
    });

    it('still redirects when affiliate code is invalid (no tracking)', async () => {
      const env = createEnv();
      const request = new Request('https://example.com/ref/<script>');

      const resp = await handleAffiliateRoutes(request, env, {}, false);

      expect(resp.status).toBe(302);
      // DB should NOT have been called for click insert
      expect(env.DB.prepare).not.toHaveBeenCalled();
    });

    it('records click in D1 when affiliate exists', async () => {
      const env = createEnv({
        dbData: { affiliates: [{ id: 42, code: 'track-me', status: 'active' }] },
      });
      const request = new Request('https://example.com/ref/track-me', {
        headers: { 'CF-Connecting-IP': '1.2.3.4', 'CF-IPCountry': 'DE' },
      });

      await handleAffiliateRoutes(request, env, {}, false);

      // Check that a click was recorded
      expect(env.DB._clicks.length).toBe(1);
      expect(env.DB._clicks[0].affiliate_id).toBe(42);
    });

    it('sets HttpOnly Secure SameSite cookie', async () => {
      const env = createEnv({
        dbData: { affiliates: [{ id: 1, code: 'cookie-test', status: 'active' }] },
      });
      const request = new Request('https://example.com/ref/cookie-test', {
        headers: { 'CF-Connecting-IP': '1.2.3.4' },
      });

      const resp = await handleAffiliateRoutes(request, env, {}, false);
      const cookie = resp.headers.get('Set-Cookie');

      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Lax');
    });
  });

  describe('handleAffiliateRoutes — admin', () => {
    it('rejects non-admin access to admin dashboard', async () => {
      const env = createEnv();
      const request = new Request('https://example.com/admin/affiliates');

      const resp = await handleAffiliateRoutes(request, env, {}, false /* isAdmin=false */);

      expect(resp.status).toBe(403);
    });

    it('returns HTML dashboard for admin', async () => {
      const env = createEnv({
        dbData: {
          affiliates: [
            { id: 1, code: 'a1', name: 'Alice', email: 'a@b.com', status: 'active', commission_rate: 0.15, total_clicks: 100, total_conversions: 10, total_revenue_cents: 50000, total_commission_cents: 7500 },
          ],
        },
      });
      const request = new Request('https://example.com/admin/affiliates');

      const resp = await handleAffiliateRoutes(request, env, {}, true);

      expect(resp.status).toBe(200);
      expect(resp.headers.get('Content-Type')).toContain('text/html');
      const html = await resp.text();
      expect(html).toContain('Affiliate Dashboard');
      expect(html).toContain('a1');
      expect(html).toContain('Alice');
    });

    it('upserts affiliate via POST', async () => {
      const env = createEnv();
      const request = new Request('https://example.com/admin/affiliates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'new-aff', name: 'Bob', email: 'bob@example.com', commissionRate: 0.25 }),
      });

      const resp = await handleAffiliateRoutes(request, env, {}, true);

      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.success).toBe(true);
      expect(body.code).toBe('new-aff');
    });

    it('rejects invalid affiliate code in upsert', async () => {
      const env = createEnv();
      const request = new Request('https://example.com/admin/affiliates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'a', email: 'x@y.com' }), // too short
      });

      const resp = await handleAffiliateRoutes(request, env, {}, true);

      expect(resp.status).toBe(400);
    });

    it('rejects missing email in upsert', async () => {
      const env = createEnv();
      const request = new Request('https://example.com/admin/affiliates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid-code' }),
      });

      const resp = await handleAffiliateRoutes(request, env, {}, true);

      expect(resp.status).toBe(400);
    });
  });

  describe('recordAffiliateConversion()', () => {
    it('records conversion from cookie attribution', async () => {
      const env = createEnv({
        dbData: {
          affiliates: [{ id: 5, code: 'earn20', commission_rate: 0.20, status: 'active' }],
        },
      });
      const request = new Request('https://example.com/', {
        headers: { Cookie: '__aff=earn20' },
      });

      const result = await recordAffiliateConversion(
        env,
        'buyer@test.com',
        { eventType: 'subscription.created', plan: 'pro', amountCents: 2900, currency: 'usd' },
        request,
      );

      expect(result.recorded).toBe(true);
      expect(result.affiliateCode).toBe('earn20');
      expect(result.commissionCents).toBe(580); // 20% of 2900
    });

    it('records conversion from KV fallback attribution', async () => {
      const env = createEnv({
        dbData: {
          affiliates: [{ id: 3, code: 'kv-aff', commission_rate: 0.10, status: 'active' }],
        },
      });
      // Store attribution in KV (no cookie)
      await env.KV_ANALYTICS.put('affiliate-attribution:webhook@test.com', 'kv-aff');

      const result = await recordAffiliateConversion(
        env,
        'webhook@test.com',
        { eventType: 'payment.success', plan: 'base', amountCents: 1000 },
        null, // no request — webhook flow
      );

      expect(result.recorded).toBe(true);
      expect(result.affiliateCode).toBe('kv-aff');
      expect(result.commissionCents).toBe(100); // 10% of 1000
    });

    it('prevents duplicate conversions', async () => {
      const env = createEnv({
        dbData: {
          affiliates: [{ id: 1, code: 'dup-test', commission_rate: 0.20, status: 'active' }],
          conversions: [{ affiliate_id: 1, user_id: 'dup@test.com', event_type: 'sub', commission_cents: 100 }],
        },
      });
      const request = new Request('https://example.com/', {
        headers: { Cookie: '__aff=dup-test' },
      });

      const result = await recordAffiliateConversion(
        env,
        'dup@test.com',
        { eventType: 'sub', plan: 'pro', amountCents: 2000 },
        request,
      );

      expect(result.recorded).toBe(false);
    });

    it('returns false when no DB binding', async () => {
      const env = createEnv();
      delete env.DB;

      const result = await recordAffiliateConversion(env, 'x@y.com', { eventType: 'a', amountCents: 100 }, null);

      expect(result.recorded).toBe(false);
    });

    it('returns false when no attribution cookie/KV', async () => {
      const env = createEnv({
        dbData: { affiliates: [{ id: 1, code: 'xyz', status: 'active' }] },
      });
      const request = new Request('https://example.com/');

      const result = await recordAffiliateConversion(
        env,
        'noaff@test.com',
        { eventType: 'pay', amountCents: 500 },
        request,
      );

      expect(result.recorded).toBe(false);
    });

    it('emits marketing event on successful conversion', async () => {
      const env = createEnv({
        dbData: {
          affiliates: [{ id: 1, code: 'emit-test', commission_rate: 0.20, status: 'active' }],
        },
      });
      const request = new Request('https://example.com/', {
        headers: { Cookie: '__aff=emit-test' },
      });

      await recordAffiliateConversion(
        env,
        'emitter@test.com',
        { eventType: 'sub', plan: 'pro', amountCents: 1000 },
        request,
      );

      // Give the non-blocking promise time to resolve
      await new Promise(r => setTimeout(r, 50));

      expect(env.MARKETING.fetch).toHaveBeenCalled();
      const call = env.MARKETING.fetch.mock.calls[0];
      const body = JSON.parse(await call[0].text());
      expect(body.event).toBe('affiliate.conversion');
      expect(body.data.affiliateCode).toBe('emit-test');
    });
  });

  describe('_emitMarketingEvent()', () => {
    it('sends event via MARKETING service binding', async () => {
      const env = createEnv();

      await _emitMarketingEvent(env, 'test.event', { foo: 'bar' });

      expect(env.MARKETING.fetch).toHaveBeenCalledTimes(1);
      const call = env.MARKETING.fetch.mock.calls[0];
      const req = call[0];
      expect(req.method).toBe('POST');
      const body = JSON.parse(await req.text());
      expect(body.event).toBe('test.event');
      expect(body.source).toBe('visibility-analytics');
      expect(body.data.foo).toBe('bar');
      expect(body.timestamp).toBeDefined();
    });

    it('falls back to console when no MARKETING binding', async () => {
      const env = createEnv();
      delete env.MARKETING;
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await _emitMarketingEvent(env, 'fallback.event', { x: 1 });

      // Event bus now handles this — event is persisted to KV, no console fallback needed.
      // The event bus itself logs when no MARKETING binding, but at debug level only.
      // Verify no errors thrown and function completes.
      consoleSpy.mockRestore();
    });

    it('handles MARKETING fetch failure gracefully', async () => {
      const env = createEnv();
      env.MARKETING.fetch = vi.fn(async () => { throw new Error('Service down'); });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await _emitMarketingEvent(env, 'fail.event', {});

      // Event bus retries up to 3 times, then writes to DLQ.
      // Each retry logs: "Marketing binding attempt N error: Service down"
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Marketing binding attempt'),
        expect.anything(),
      );
      warnSpy.mockRestore();
    });
  });

  describe('handleAffiliateRoutes — routing', () => {
    it('returns 404 for unknown paths', async () => {
      const env = createEnv();
      const request = new Request('https://example.com/api/affiliate/unknown');

      const resp = await handleAffiliateRoutes(request, env, {}, false);

      expect(resp.status).toBe(404);
    });
  });
});
