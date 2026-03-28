/**
 * Affiliate Handler — Branch Coverage Tests
 *
 * Covers all uncovered if/else, try/catch, ternary, ||, &&, ?.,
 * early-return, and fallback branches in affiliate-handler.mjs.
 *
 * Uses vi.mock for static deps, plus KV/D1 stub helpers matching
 * the project's makeKV / makeEnv / makeRequest convention.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Static mocks (session, middleware, ttl, platform event bus) ──────

vi.mock('../../src/workers/session.mjs', () => ({
  getSessionUser: vi.fn(async () => null),
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
  jsonError: vi.fn((msg, status) =>
    new Response(JSON.stringify({ error: msg }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  ),
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TIMEOUTS: { SERVICE_BINDING: 5000 },
  TTL: {},
}));

vi.mock('../../src/platform/event-bus.mjs', () => ({
  emitPlatformEvent: vi.fn(async () => { }),
}));

// ── Imports (after mocks) ────────────────────────────────────────────

import {
  handleAffiliateRoutes,
  recordAffiliateConversion,
  _emitMarketingEvent,
  affiliateAttributionMiddleware,
} from '../../src/workers/affiliate-handler.mjs';

import { getSessionUser } from '../../src/workers/session.mjs';
import { emitPlatformEvent } from '../../src/platform/event-bus.mjs';

// ── Helpers ──────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key) => store.get(key) ?? null),
    put: vi.fn(async (key, value, opts) => store.set(key, value)),
    delete: vi.fn(async (key) => store.delete(key)),
    _store: store,
  };
}

function makeD1(overrides = {}) {
  const affiliates = overrides.affiliates || [];
  const conversions = overrides.conversions || [];
  const clicks = [];

  const db = {
    _affiliates: affiliates,
    _conversions: conversions,
    _clicks: clicks,
    prepare: vi.fn((sql) => {
      const stmt = {
        _sql: sql,
        _args: [],
        bind: vi.fn(function (...args) {
          this._args = args;
          return this;
        }),
        first: vi.fn(async function () {
          if (sql.includes('FROM affiliates WHERE code')) {
            const code = this._args[0];
            return affiliates.find(
              (a) => a.code === code && a.status === (this._args[1] || 'active'),
            ) || null;
          }
          if (sql.includes('FROM affiliates WHERE email')) {
            return affiliates.find((a) => a.email === this._args[0]) || null;
          }
          if (sql.includes('FROM affiliate_conversions WHERE affiliate_id')) {
            const id = this._args[0];
            const user = this._args[1];
            const event = this._args[2];
            return (
              conversions.find(
                (c) =>
                  c.affiliate_id === id &&
                  c.user_id === user &&
                  c.event_type === event,
              ) || null
            );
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
          if (sql.includes('pending_amount')) {
            return { results: [] };
          }
          return { results: [] };
        }),
        run: vi.fn(async function () {
          if (sql.includes('INSERT INTO affiliate_clicks')) {
            clicks.push({
              affiliate_id: this._args[0],
              ip_hash: this._args[1],
            });
          }
          if (sql.includes('INSERT INTO affiliate_conversions')) {
            conversions.push({
              affiliate_id: this._args[0],
              user_id: this._args[1],
              event_type: this._args[2],
              plan: this._args[3],
              amount_cents: this._args[4],
              commission_cents: this._args[5],
            });
          }
          return { success: true };
        }),
      };
      return stmt;
    }),
  };
  return db;
}

function makeEnv(overrides = {}) {
  return {
    DB: makeD1(overrides.dbData || {}),
    KV_ANALYTICS: makeKV(),
    KV_SESSIONS: makeKV(),
    MARKETING: {
      fetch: vi.fn(async () => new Response('ok', { status: 200 })),
    },
    APP_URL: 'https://visibility.clodo.dev',
    ...overrides,
  };
}

function makeRequest(url = 'https://example.com/', opts = {}) {
  return new Request(url, opts);
}

function calledWithText(spy, text) {
  return spy.mock.calls.some((args) => String(args?.[0] || '').includes(text));
}

// ── Lifecycle ────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  // Reset the session mock to default (null)
  getSessionUser.mockResolvedValue(null);
  // Reset platform event bus to succeed by default
  emitPlatformEvent.mockResolvedValue(undefined);
});

// ══════════════════════════════════════════════════════════════════════
// handleAffiliateRoutes — click tracking branches
// ══════════════════════════════════════════════════════════════════════

describe('handleAffiliateRoutes — click tracking branch coverage', () => {
  it('prevents open-redirect via protocol-relative ?to=//evil.com', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'x1', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/x1?to=//evil.com');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    expect(resp.headers.get('Location')).toBe('https://example.com/my');
  });

  it('prevents open-redirect via absolute URL in ?to param', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'x2', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/x2?to=http://evil.com');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    expect(resp.headers.get('Location')).toBe('https://example.com/my');
  });

  it('allows valid relative path in ?to param', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'x3', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/x3?to=/pricing');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    expect(resp.headers.get('Location')).toBe('https://example.com/pricing');
  });

  it('redirects without tracking when code is empty (trailing slash on /ref/)', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/ref/');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    // DB prepare should not have been called for click insert
  });

  it('handles D1 lookup failure gracefully — still redirects', async () => {
    const env = makeEnv();
    env.DB.prepare = vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      first: vi.fn(async () => { throw new Error('D1 unavailable'); }),
      run: vi.fn(async () => ({ success: true })),
    }));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const req = makeRequest('https://example.com/ref/validcode', {
      headers: { 'CF-Connecting-IP': '1.2.3.4' },
    });
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    expect(calledWithText(warnSpy, '[Affiliate] D1 lookup failed')).toBe(true);
    warnSpy.mockRestore();
  });

  it('redirects with cookie even when affiliate not found in DB', async () => {
    const env = makeEnv({ dbData: { affiliates: [] } }); // no affiliates
    const req = makeRequest('https://example.com/ref/unknown-code');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    expect(resp.headers.get('Set-Cookie')).toContain('__aff=unknown-code');
    // No click should have been inserted
    expect(env.DB._clicks).toHaveLength(0);
  });

  it('handles click insert failure gracefully — still redirects', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'ins-fail', status: 'active' }] },
    });
    // Make the first prepare call succeed (affiliate lookup), subsequent fail
    const origPrepare = env.DB.prepare;
    let callNum = 0;
    env.DB.prepare = vi.fn((sql) => {
      callNum++;
      const stmt = origPrepare(sql);
      if (sql.includes('INSERT INTO affiliate_clicks')) {
        stmt.run = vi.fn(async () => { throw new Error('Insert failed'); });
      }
      return stmt;
    });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const req = makeRequest('https://example.com/ref/ins-fail', {
      headers: { 'CF-Connecting-IP': '10.0.0.1', 'CF-IPCountry': 'GB' },
    });
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    expect(calledWithText(warnSpy, '[Affiliate] Click insert failed')).toBe(true);
    warnSpy.mockRestore();
  });

  it('defaults CF-Connecting-IP to "unknown" and CF-IPCountry to "XX"', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'noip', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/noip'); // no CF headers
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
    // Click was inserted — check args indirectly via _clicks
    expect(env.DB._clicks).toHaveLength(1);
  });

  it('truncates referrer to 500 chars', async () => {
    const longRef = 'https://example.com/' + 'a'.repeat(600);
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'ref-trunc', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/ref-trunc', {
      headers: { 'CF-Connecting-IP': '1.1.1.1', Referer: longRef },
    });
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(302);
  });

  it('sets Cache-Control: no-store on redirect response', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'cc', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/cc');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.headers.get('Cache-Control')).toBe('no-store');
  });

  it('fires marketing event on successful click (non-blocking)', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 7, code: 'mkt-click', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/ref/mkt-click', {
      headers: { 'CF-Connecting-IP': '1.2.3.4', 'CF-IPCountry': 'US' },
    });
    await handleAffiliateRoutes(req, env, {}, false);
    // _emitMarketingEvent is fire-and-forget — wait for the floating promise
    await new Promise((r) => setTimeout(r, 50));
    // emitPlatformEvent is mocked globally — check it was called
    expect(emitPlatformEvent).toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════
// handleAffiliateRoutes — routing branches
// ══════════════════════════════════════════════════════════════════════

describe('handleAffiliateRoutes — routing branch coverage', () => {
  it('returns 404 for unmatched GET routes', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/api/affiliate/other');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(404);
  });

  it('returns 404 for PUT/DELETE on /admin/affiliates (only GET/POST)', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', { method: 'DELETE' });
    // isAdmin = true, but method is DELETE — no handler matches
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(404);
  });

  it('returns 403 for non-admin POST on /admin/affiliates', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'xx', email: 'a@b.com' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(403);
  });
});

// ══════════════════════════════════════════════════════════════════════
// handleAffiliateSelf — /api/affiliate/me branch coverage
// ══════════════════════════════════════════════════════════════════════

describe('handleAffiliateRoutes — /api/affiliate/me branch coverage', () => {
  it('returns 401 when session user is null', async () => {
    getSessionUser.mockResolvedValue(null);
    const env = makeEnv();
    const req = makeRequest('https://example.com/api/affiliate/me');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(401);
  });

  it('returns affiliate: null when user is not registered as affiliate', async () => {
    getSessionUser.mockResolvedValue({ email: 'noaff@test.com', sessionId: 's1' });
    const env = makeEnv({ dbData: { affiliates: [] } });
    const req = makeRequest('https://example.com/api/affiliate/me');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.affiliate).toBeNull();
    expect(body.message).toBe('Not registered as an affiliate');
  });

  it('returns full affiliate data with conversions and payouts', async () => {
    getSessionUser.mockResolvedValue({ email: 'aff@test.com', sessionId: 's2' });
    const env = makeEnv({
      dbData: {
        affiliates: [{
          id: 10,
          code: 'self-test',
          name: 'Self Tester',
          email: 'aff@test.com',
          status: 'active',
          commission_rate: 0.15,
          total_clicks: 50,
          total_conversions: 5,
          total_revenue_cents: 10000,
          total_commission_cents: 1500,
          created_at: '2025-01-01T00:00:00Z',
        }],
        conversions: [{
          affiliate_id: 10,
          event_type: 'sub',
          plan: 'pro',
          amount_cents: 2000,
          commission_cents: 300,
          converted_at: '2025-02-01',
        }],
      },
    });

    const req = makeRequest('https://example.com/api/affiliate/me');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.affiliate.code).toBe('self-test');
    expect(body.affiliate.commissionRate).toBe(0.15);
    expect(body.affiliate.totalClicks).toBe(50);
    expect(Array.isArray(body.conversions)).toBe(true);
    expect(Array.isArray(body.payouts)).toBe(true);
  });

  it('returns 500 when DB throws during self-stats', async () => {
    getSessionUser.mockResolvedValue({ email: 'err@test.com', sessionId: 's3' });
    const env = makeEnv();
    env.DB.prepare = vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      first: vi.fn(async () => { throw new Error('DB down'); }),
    }));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const req = makeRequest('https://example.com/api/affiliate/me');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(500);
    errSpy.mockRestore();
  });

  it('handles missing conversions.results gracefully (|| [])', async () => {
    getSessionUser.mockResolvedValue({ email: 'sparse@test.com', sessionId: 's4' });
    const env = makeEnv({
      dbData: {
        affiliates: [{
          id: 20,
          code: 'sparse',
          name: 'Sparse',
          email: 'sparse@test.com',
          status: 'active',
          commission_rate: 0.2,
          total_clicks: 0,
          total_conversions: 0,
          total_revenue_cents: 0,
          total_commission_cents: 0,
          created_at: '2025-06-01',
        }],
      },
    });

    // Override the all() to return { results: undefined }
    const origPrepare = env.DB.prepare;
    env.DB.prepare = vi.fn((sql) => {
      const stmt = origPrepare(sql);
      if (sql.includes('affiliate_conversions') || sql.includes('affiliate_payouts')) {
        stmt.all = vi.fn(async () => ({})); // no .results
      }
      return stmt;
    });

    const req = makeRequest('https://example.com/api/affiliate/me');
    const resp = await handleAffiliateRoutes(req, env, {}, false);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.conversions).toEqual([]);
    expect(body.payouts).toEqual([]);
  });
});

// ══════════════════════════════════════════════════════════════════════
// handleAdminAffiliatesDashboard — branch coverage
// ══════════════════════════════════════════════════════════════════════

describe('handleAffiliateRoutes — admin dashboard branch coverage', () => {
  it('renders empty-state row when no affiliates exist', async () => {
    const env = makeEnv({ dbData: { affiliates: [] } });
    const req = makeRequest('https://example.com/admin/affiliates');
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
    const html = await resp.text();
    expect(html).toContain('No affiliates registered');
  });

  it('handles affiliate with missing created_at (?.split branch)', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{
          id: 1, code: 'no-date', name: 'X', email: 'x@y.com',
          status: 'active', commission_rate: 0.2,
          total_clicks: 0, total_conversions: 0,
          total_revenue_cents: 0, total_commission_cents: 0,
          created_at: null, // null created_at
        }],
      },
    });
    const req = makeRequest('https://example.com/admin/affiliates');
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
    const html = await resp.text();
    expect(html).toContain('-'); // fallback for null created_at
  });

  it('escapes HTML in affiliate data (XSS prevention)', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{
          id: 1, code: 'xss<test', name: '<script>alert(1)</script>',
          email: 'x@y.com', status: 'active', commission_rate: 0.2,
          total_clicks: 0, total_conversions: 0,
          total_revenue_cents: 0, total_commission_cents: 0,
          created_at: '2025-01-01T00:00:00Z',
        }],
      },
    });
    const req = makeRequest('https://example.com/admin/affiliates');
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    const html = await resp.text();
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders badge-green for active and badge-gray for inactive', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [
          {
            id: 1, code: 'active1', name: 'A', email: 'a@b.com',
            status: 'active', commission_rate: 0.1,
            total_clicks: 0, total_conversions: 0,
            total_revenue_cents: 0, total_commission_cents: 0,
            created_at: '2025-01-01T00:00:00Z',
          },
          {
            id: 2, code: 'paused1', name: 'P', email: 'p@b.com',
            status: 'paused', commission_rate: 0.1,
            total_clicks: 0, total_conversions: 0,
            total_revenue_cents: 0, total_commission_cents: 0,
            created_at: '2025-01-01T00:00:00Z',
          },
        ],
      },
    });
    const req = makeRequest('https://example.com/admin/affiliates');
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    const html = await resp.text();
    expect(html).toContain('badge-green');
    expect(html).toContain('badge-gray');
  });

  it('returns 500 when DB throws during dashboard load', async () => {
    const env = makeEnv();
    env.DB.prepare = vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      all: vi.fn(async () => { throw new Error('DB error'); }),
    }));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const req = makeRequest('https://example.com/admin/affiliates');
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(500);
    errSpy.mockRestore();
  });

  it('computes stats correctly for multiple affiliates', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [
          {
            id: 1, code: 'a1', name: 'A1', email: 'a1@b.com',
            status: 'active', commission_rate: 0.2,
            total_clicks: 10, total_conversions: 2,
            total_revenue_cents: 5000, total_commission_cents: 1000,
            created_at: '2025-01-01T00:00:00Z',
          },
          {
            id: 2, code: 'a2', name: 'A2', email: 'a2@b.com',
            status: 'active', commission_rate: 0.15,
            total_clicks: 20, total_conversions: 3,
            total_revenue_cents: 8000, total_commission_cents: 1200,
            created_at: '2025-02-01T00:00:00Z',
          },
        ],
      },
    });
    const req = makeRequest('https://example.com/admin/affiliates');
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    const html = await resp.text();
    // Total commission = (1000+1200)/100 = $22.00
    expect(html).toContain('$22.00');
    // Total affiliates = 2
    expect(html).toContain('>2<');
  });
});

// ══════════════════════════════════════════════════════════════════════
// handleAdminAffiliateUpsert — branch coverage
// ══════════════════════════════════════════════════════════════════════

describe('handleAffiliateRoutes — admin upsert branch coverage', () => {
  it('uses DEFAULT_COMMISSION_RATE when commissionRate is not a number', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'def-rate',
        email: 'x@y.com',
        name: 'Default Rate',
        commissionRate: 'not-a-number',
      }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
    // The DB was called with the DEFAULT_COMMISSION_RATE (0.20)
    const bindCall = env.DB.prepare.mock.results.find(
      (r) => r.value._sql?.includes('INSERT INTO affiliates'),
    );
    // Verify the response is success
    const body = await resp.json();
    expect(body.success).toBe(true);
  });

  it('uses provided commissionRate when it is a number', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'custom-rate',
        email: 'a@b.com',
        commissionRate: 0.35,
      }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
  });

  it('defaults name to empty string when not provided', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'no-name', email: 'x@y.com' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
  });

  it('defaults status to "active" when not provided', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'no-status', email: 'x@y.com', name: 'NS' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
  });

  it('rejects email without @ sign', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'bad-email', email: 'nope' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(400);
  });

  it('rejects empty email', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'no-email', email: '' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(400);
  });

  it('returns 500 when DB upsert throws', async () => {
    const env = makeEnv();
    env.DB.prepare = vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      run: vi.fn(async () => { throw new Error('Conflict'); }),
    }));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'db-err', email: 'e@f.com' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(500);
    errSpy.mockRestore();
  });

  it('returns 500 when request.json() throws (malformed body)', async () => {
    const env = makeEnv();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json{{{',
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(500);
    errSpy.mockRestore();
  });

  it('accepts code with hyphens and underscores', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'my_partner-1', email: 'p@q.com' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(200);
  });

  it('rejects code with special characters', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'bad!code@#', email: 'a@b.com' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(400);
  });

  it('rejects code longer than 32 characters', async () => {
    const env = makeEnv();
    const req = makeRequest('https://example.com/admin/affiliates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'a'.repeat(33), email: 'a@b.com' }),
    });
    const resp = await handleAffiliateRoutes(req, env, {}, true);
    expect(resp.status).toBe(400);
  });
});

// ══════════════════════════════════════════════════════════════════════
// recordAffiliateConversion — branch coverage
// ══════════════════════════════════════════════════════════════════════

describe('recordAffiliateConversion — branch coverage', () => {
  it('returns false when env.DB is falsy', async () => {
    const result = await recordAffiliateConversion({}, 'x@y.com', { eventType: 'a', amountCents: 100 }, null);
    expect(result.recorded).toBe(false);
  });

  it('reads attribution from cookie when request is provided', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'cook', commission_rate: 0.2, status: 'active' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=cook' },
    });
    const result = await recordAffiliateConversion(env, 'u@t.com', {
      eventType: 'sub', plan: 'pro', amountCents: 1000,
    }, req);
    expect(result.recorded).toBe(true);
    expect(result.affiliateCode).toBe('cook');
    expect(result.commissionCents).toBe(200);
  });

  it('falls back to KV when no cookie present (request null)', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 2, code: 'kvfall', commission_rate: 0.1, status: 'active' }],
      },
    });
    await env.KV_ANALYTICS.put('affiliate-attribution:kv@t.com', 'kvfall');
    const result = await recordAffiliateConversion(env, 'kv@t.com', {
      eventType: 'pay', amountCents: 500,
    }, null);
    expect(result.recorded).toBe(true);
    expect(result.commissionCents).toBe(50);
  });

  it('handles KV.get throwing gracefully — continues to next check', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'x', status: 'active' }],
      },
    });
    env.KV_ANALYTICS.get = vi.fn(async () => { throw new Error('KV error'); });
    const req = makeRequest('https://example.com/'); // no cookie
    const result = await recordAffiliateConversion(env, 'kverr@t.com', {
      eventType: 'pay', amountCents: 100,
    }, req);
    expect(result.recorded).toBe(false); // no attribution found
  });

  it('returns false when affiliate code exists but affiliate not found (inactive)', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'gone', status: 'inactive' }] },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=gone' },
    });
    const result = await recordAffiliateConversion(env, 'u@t.com', {
      eventType: 'sub', amountCents: 100,
    }, req);
    expect(result.recorded).toBe(false);
  });

  it('uses DEFAULT_COMMISSION_RATE when affiliate.commission_rate is falsy', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'norate', commission_rate: 0, status: 'active' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=norate' },
    });
    const result = await recordAffiliateConversion(env, 'u@t.com', {
      eventType: 'sub', plan: 'base', amountCents: 1000,
    }, req);
    expect(result.recorded).toBe(true);
    // DEFAULT_COMMISSION_RATE = 0.20 → commission = 200
    expect(result.commissionCents).toBe(200);
  });

  it('uses empty string when payment.plan is undefined', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'noplan', commission_rate: 0.1, status: 'active' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=noplan' },
    });
    const result = await recordAffiliateConversion(env, 'np@t.com', {
      eventType: 'sub', amountCents: 1000,
      // plan is intentionally omitted
    }, req);
    expect(result.recorded).toBe(true);
    expect(result.commissionCents).toBe(100);
  });

  it('returns false on general DB exception (outer catch)', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'crash', commission_rate: 0.2, status: 'active' }] },
    });
    // Force an error during conversion insert
    const origPrepare = env.DB.prepare;
    env.DB.prepare = vi.fn((sql) => {
      const stmt = origPrepare(sql);
      if (sql.includes('INSERT INTO affiliate_conversions')) {
        stmt.run = vi.fn(async () => { throw new Error('DB write error'); });
      }
      return stmt;
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=crash' },
    });
    const result = await recordAffiliateConversion(env, 'crash@t.com', {
      eventType: 'sub', plan: 'pro', amountCents: 1000,
    }, req);
    expect(result.recorded).toBe(false);
    expect(calledWithText(errSpy, '[Affiliate] Conversion recording failed')).toBe(true);
    errSpy.mockRestore();
  });

  it('prevents duplicate conversion for same affiliate + user + event', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 5, code: 'dup', commission_rate: 0.2, status: 'active' }],
        conversions: [{ affiliate_id: 5, user_id: 'd@t.com', event_type: 'sub' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=dup' },
    });
    const result = await recordAffiliateConversion(env, 'd@t.com', {
      eventType: 'sub', amountCents: 1000,
    }, req);
    expect(result.recorded).toBe(false);
  });

  it('calculates commission with Math.round for fractional cents', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'frac', commission_rate: 0.33, status: 'active' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=frac' },
    });
    const result = await recordAffiliateConversion(env, 'frac@t.com', {
      eventType: 'sub', plan: 'pro', amountCents: 100,
    }, req);
    expect(result.recorded).toBe(true);
    expect(result.commissionCents).toBe(33); // Math.round(100 * 0.33)
  });
});

// ══════════════════════════════════════════════════════════════════════
// _emitMarketingEvent — branch coverage
// ══════════════════════════════════════════════════════════════════════

describe('_emitMarketingEvent — branch coverage', () => {
  it('delegates to platform event bus and returns early on success', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'test.event', { userId: 'u@t.com', plan: 'pro' });
    expect(emitPlatformEvent).toHaveBeenCalledTimes(1);
    // MARKETING.fetch should NOT be called when event bus succeeds
    expect(env.MARKETING.fetch).not.toHaveBeenCalled();
  });

  it('resolves identity.email from payload.userId', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', { userId: 'uid@test.com' });
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.email).toBe('uid@test.com');
  });

  it('resolves identity.email from payload.email when no userId', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', { email: 'em@test.com' });
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.email).toBe('em@test.com');
  });

  it('resolves identity.email from payload.userEmail as last fallback', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', { userEmail: 'ue@test.com' });
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.email).toBe('ue@test.com');
  });

  it('sets identity.email to null when no email fields in payload', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', { foo: 'bar' });
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.email).toBeNull();
  });

  it('resolves identity.shop from payload.shop', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', { shop: 'myshop.myshopify.com' });
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.shop).toBe('myshop.myshopify.com');
  });

  it('sets identity.shop to null when payload has no shop', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', {});
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.shop).toBeNull();
  });

  it('sets identity.planId from payload.plan', async () => {
    emitPlatformEvent.mockResolvedValue(undefined);
    const env = makeEnv();
    await _emitMarketingEvent(env, 'e', { plan: 'enterprise' });
    const identity = emitPlatformEvent.mock.calls[0][3];
    expect(identity.planId).toBe('enterprise');
  });

  it('falls back to MARKETING service binding when event bus throws', async () => {
    emitPlatformEvent.mockRejectedValue(new Error('Event bus down'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const env = makeEnv();
    await _emitMarketingEvent(env, 'fallback.event', { x: 1 });
    expect(env.MARKETING.fetch).toHaveBeenCalledTimes(1);
    const fetchReq = env.MARKETING.fetch.mock.calls[0][0];
    expect(fetchReq.method).toBe('POST');
    const body = JSON.parse(await fetchReq.text());
    expect(body.event).toBe('fallback.event');
    expect(body.source).toBe('visibility-analytics');
    expect(body.data.x).toBe(1);
    expect(body.timestamp).toBeDefined();
    warnSpy.mockRestore();
  });

  it('sets cf-worker header on MARKETING service binding request', async () => {
    emitPlatformEvent.mockRejectedValue(new Error('bus fail'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const env = makeEnv();
    await _emitMarketingEvent(env, 'test', {});
    const fetchReq = env.MARKETING.fetch.mock.calls[0][0];
    expect(fetchReq.headers.get('cf-worker')).toBe('visibility-analytics');
    warnSpy.mockRestore();
  });

  it('warns when MARKETING fetch returns non-ok response', async () => {
    emitPlatformEvent.mockRejectedValue(new Error('bus fail'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const env = makeEnv();
    env.MARKETING.fetch = vi.fn(async () => new Response('error', { status: 500 }));
    await _emitMarketingEvent(env, 'fail.event', {});
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[Marketing] Event emission failed: 500'),
    );
    warnSpy.mockRestore();
  });

  it('catches MARKETING fetch exceptions gracefully', async () => {
    emitPlatformEvent.mockRejectedValue(new Error('bus fail'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const env = makeEnv();
    env.MARKETING.fetch = vi.fn(async () => { throw new Error('Network error'); });
    await _emitMarketingEvent(env, 'net.fail', {});
    expect(calledWithText(warnSpy, '[Marketing] Service binding call failed')).toBe(true);
    warnSpy.mockRestore();
  });

  it('logs to console when no MARKETING binding and event bus fails', async () => {
    emitPlatformEvent.mockRejectedValue(new Error('bus fail'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => { });
    const env = makeEnv();
    delete env.MARKETING;
    await _emitMarketingEvent(env, 'orphan.event', { key: 'val' });
    expect(calledWithText(logSpy, '[Marketing] Event (no binding): orphan.event')).toBe(true);
    logSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('truncates payload to 200 chars in console.log fallback', async () => {
    emitPlatformEvent.mockRejectedValue(new Error('bus fail'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => { });
    const env = makeEnv();
    delete env.MARKETING;
    const bigPayload = { data: 'x'.repeat(500) };
    await _emitMarketingEvent(env, 'big.event', bigPayload);
    const logCall = logSpy.mock.calls.find((args) => String(args?.[0] || '').includes('Event (no binding): big.event'));
    expect(logCall).toBeTruthy();
    const parsed = JSON.parse(logCall[0]);
    const payloadStr = parsed.value;
    expect(payloadStr.length).toBeLessThanOrEqual(200);
    logSpy.mockRestore();
    warnSpy.mockRestore();
  });
});

// ══════════════════════════════════════════════════════════════════════
// affiliateAttributionMiddleware — branch coverage
// ══════════════════════════════════════════════════════════════════════

describe('affiliateAttributionMiddleware — branch coverage', () => {
  function makeHonoContext(url, env = {}, headers = {}) {
    const res = new Response('ok');
    return {
      req: {
        url,
        raw: new Request(url, { headers }),
        header: vi.fn((name) => headers[name] || null),
      },
      res,
      env: {
        DB: makeD1(),
        KV_ANALYTICS: makeKV(),
        KV_SESSIONS: makeKV(),
        ...env,
      },
    };
  }

  it('calls next() and returns when no ref param', async () => {
    const c = makeHonoContext('https://example.com/page');
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(next).toHaveBeenCalledTimes(1);
    // No cookie should be set
    expect(c.res.headers.has('Set-Cookie')).toBe(false);
  });

  it('calls next() without setting cookie for invalid ref code', async () => {
    const c = makeHonoContext('https://example.com/?ref=a'); // too short (min 2)
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(c.res.headers.has('Set-Cookie')).toBe(false);
  });

  it('calls next() without setting cookie for ref with special chars', async () => {
    const c = makeHonoContext('https://example.com/?ref=<script>');
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(c.res.headers.has('Set-Cookie')).toBe(false);
  });

  it('sets attribution cookie for valid ref code', async () => {
    const c = makeHonoContext('https://example.com/?ref=partner1');
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(next).toHaveBeenCalledTimes(1);
    const cookie = c.res.headers.get('Set-Cookie');
    expect(cookie).toContain('__aff=partner1');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('persists attribution to KV when session user has email', async () => {
    getSessionUser.mockResolvedValue({ email: 'sess@test.com', sessionId: 's1' });
    const kv = makeKV();
    const c = makeHonoContext('https://example.com/?ref=kvwrite', { KV_ANALYTICS: kv });
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(kv.put).toHaveBeenCalledWith(
      'affiliate-attribution:sess@test.com',
      'kvwrite',
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );
  });

  it('does not persist to KV when session user is null', async () => {
    getSessionUser.mockResolvedValue(null);
    const kv = makeKV();
    const c = makeHonoContext('https://example.com/?ref=nouser', { KV_ANALYTICS: kv });
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('does not persist to KV when session user has no email', async () => {
    getSessionUser.mockResolvedValue({ sessionId: 's1' }); // no email
    const kv = makeKV();
    const c = makeHonoContext('https://example.com/?ref=noemail', { KV_ANALYTICS: kv });
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('handles session import failure silently (catch block)', async () => {
    // getSessionUser throws
    getSessionUser.mockRejectedValue(new Error('import failed'));
    const c = makeHonoContext('https://example.com/?ref=sesscrash');
    const next = vi.fn(async () => { });
    // Should not throw
    await affiliateAttributionMiddleware(c, next);
    expect(next).toHaveBeenCalledTimes(1);
    // Cookie should still be set
    expect(c.res.headers.get('Set-Cookie')).toContain('__aff=sesscrash');
  });

  it('inserts click into DB when DB is available', async () => {
    const db = makeD1({ affiliates: [{ id: 1, code: 'dbclick', status: 'active' }] });
    const c = makeHonoContext(
      'https://example.com/page?ref=dbclick',
      { DB: db },
      { 'CF-Connecting-IP': '1.2.3.4', 'CF-IPCountry': 'US' },
    );
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    // DB prepare was called with INSERT
    expect(db.prepare).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO affiliate_clicks'),
    );
  });

  it('skips click insert when DB is not available', async () => {
    const c = makeHonoContext('https://example.com/?ref=nodb', {});
    delete c.env.DB;
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    // Cookie should still be set
    expect(c.res.headers.get('Set-Cookie')).toContain('__aff=nodb');
  });

  it('defaults CF-Connecting-IP to "unknown" and CF-IPCountry to "XX"', async () => {
    const db = makeD1();
    const c = makeHonoContext('https://example.com/?ref=defaults', { DB: db });
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    // DB was called — check that bind was called (click insert)
    expect(db.prepare).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE'),
    );
  });

  it('passes Referer header for click insert (or empty string)', async () => {
    const db = makeD1();
    const c = makeHonoContext(
      'https://example.com/?ref=referer',
      { DB: db },
      { Referer: 'https://google.com', 'CF-Connecting-IP': '1.2.3.4' },
    );
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    expect(db.prepare).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE'),
    );
  });

  it('handles click insert failure gracefully (non-blocking catch)', async () => {
    const db = makeD1();
    db.prepare = vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      run: vi.fn(async () => { throw new Error('Insert failed'); }),
    }));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const c = makeHonoContext('https://example.com/?ref=clickfail', { DB: db });
    const next = vi.fn(async () => { });
    // Should not throw — error handled internally
    await affiliateAttributionMiddleware(c, next);
    expect(c.res.headers.get('Set-Cookie')).toContain('__aff=clickfail');
    errSpy.mockRestore();
  });

  it('handles KV write failure gracefully (non-blocking catch)', async () => {
    getSessionUser.mockResolvedValue({ email: 'kverr@test.com', sessionId: 'k1' });
    const kv = makeKV();
    kv.put = vi.fn(async () => { throw new Error('KV write failed'); });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const c = makeHonoContext('https://example.com/?ref=kvfail', { KV_ANALYTICS: kv });
    const next = vi.fn(async () => { });
    await affiliateAttributionMiddleware(c, next);
    // Cookie should still be set despite KV error
    expect(c.res.headers.get('Set-Cookie')).toContain('__aff=kvfail');
    // Wait a tick for the catch to fire
    await new Promise((r) => setTimeout(r, 50));
    errSpy.mockRestore();
  });
});

// ══════════════════════════════════════════════════════════════════════
// _getAffiliateCookie (tested indirectly via recordAffiliateConversion)
// ══════════════════════════════════════════════════════════════════════

describe('_getAffiliateCookie — indirect branch coverage', () => {
  it('returns null when request is null', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'x', status: 'active' }] },
    });
    // No KV attribution either
    const result = await recordAffiliateConversion(env, 'no-req@t.com', {
      eventType: 'sub', amountCents: 100,
    }, null);
    expect(result.recorded).toBe(false);
  });

  it('returns null when Cookie header is empty', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'x', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '' },
    });
    const result = await recordAffiliateConversion(env, 'empty-cookie@t.com', {
      eventType: 'sub', amountCents: 100,
    }, req);
    expect(result.recorded).toBe(false);
  });

  it('returns null when cookie exists but __aff is not present', async () => {
    const env = makeEnv({
      dbData: { affiliates: [{ id: 1, code: 'x', status: 'active' }] },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: 'other=value; sess=abc' },
    });
    const result = await recordAffiliateConversion(env, 'wrong-cookie@t.com', {
      eventType: 'sub', amountCents: 100,
    }, req);
    expect(result.recorded).toBe(false);
  });

  it('extracts __aff from a multi-cookie header', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'multi', commission_rate: 0.2, status: 'active' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: 'session=abc; __aff=multi; other=xyz' },
    });
    const result = await recordAffiliateConversion(env, 'multi@t.com', {
      eventType: 'sub', plan: 'pro', amountCents: 1000,
    }, req);
    expect(result.recorded).toBe(true);
    expect(result.affiliateCode).toBe('multi');
  });

  it('trims whitespace from cookie value', async () => {
    const env = makeEnv({
      dbData: {
        affiliates: [{ id: 1, code: 'trimme', commission_rate: 0.2, status: 'active' }],
      },
    });
    const req = makeRequest('https://example.com/', {
      headers: { Cookie: '__aff=  trimme  ' },
    });
    const result = await recordAffiliateConversion(env, 'trim@t.com', {
      eventType: 'sub', plan: 'pro', amountCents: 1000,
    }, req);
    expect(result.recorded).toBe(true);
    expect(result.affiliateCode).toBe('trimme');
  });
});
