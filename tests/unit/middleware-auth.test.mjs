/**
 * Middleware & Auth — Tests
 *
 * Validates auth helpers, rate limiting, CORS, and response utilities.
 * Covers: token verification, same-origin checks, service binding detection,
 * KV-backed rate limiter (race conditions, fail-open, window expiry).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  verifyAdminToken,
  verifyTestKey,
  isAuthorizedAPIRequest,
  isServiceBindingOrAdmin,
  enforceProductionMutationGuard,
  checkRateLimit,
  corsHeaders,
  withCors,
  jsonError,
} from '../../src/workers/middleware.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function createRequest(url = 'https://visibility.clodo.dev/api/test', headers = {}) {
  return new Request(url, {
    headers: new Headers(headers),
  });
}

function createEnv(overrides = {}) {
  return {
    ADMIN_TOKEN: 'secret-admin-token-123',
    TEST_KEY: 'test-key-456',
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
    },
    ...overrides,
  };
}

async function simulateProtectedRouteStatus(request, env) {
  const authorized = await isAuthorizedAPIRequest(request, env);
  if (!authorized) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, request);
  }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ── verifyAdminToken ─────────────────────────────────────────────────────────

describe('verifyAdminToken', () => {
  const env = createEnv();

  it('returns true for valid Bearer token', () => {
    expect(verifyAdminToken('Bearer secret-admin-token-123', env)).toBe(true);
  });

  it('returns false for wrong token', () => {
    expect(verifyAdminToken('Bearer wrong-token', env)).toBe(false);
  });

  it('returns false for missing Bearer prefix', () => {
    expect(verifyAdminToken('secret-admin-token-123', env)).toBe(false);
  });

  it('returns false for null input', () => {
    expect(verifyAdminToken(null, env)).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(verifyAdminToken('', env)).toBe(false);
  });

  it('returns false for "Bearer " with no token', () => {
    expect(verifyAdminToken('Bearer ', env)).toBe(false);
  });

  it('is case-sensitive on Bearer keyword', () => {
    expect(verifyAdminToken('bearer secret-admin-token-123', env)).toBe(false);
    expect(verifyAdminToken('BEARER secret-admin-token-123', env)).toBe(false);
  });

  it('handles env with no ADMIN_TOKEN (undefined)', () => {
    expect(verifyAdminToken('Bearer anything', { ADMIN_TOKEN: undefined })).toBe(false);
  });
});

// ── verifyTestKey ────────────────────────────────────────────────────────────

describe('verifyTestKey', () => {
  it('returns true when test key matches', () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'x-test-key': 'test-key-456' });
    expect(verifyTestKey(req, createEnv())).toBe(true);
  });

  it('returns false when test key is wrong', () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'x-test-key': 'wrong' });
    expect(verifyTestKey(req, createEnv())).toBe(false);
  });

  it('returns true when no TEST_KEY configured (short-circuit)', () => {
    const req = createRequest('https://visibility.clodo.dev/');
    expect(verifyTestKey(req, createEnv({ TEST_KEY: undefined }))).toBe(true);
  });

  it('returns false when header is missing but env has key', () => {
    const req = createRequest('https://visibility.clodo.dev/');
    expect(verifyTestKey(req, createEnv())).toBe(false);
  });
});

// ── isAuthorizedAPIRequest ───────────────────────────────────────────────────

describe('isAuthorizedAPIRequest', () => {
  const env = createEnv();

  it('returns true with valid Bearer token', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Authorization': 'Bearer secret-admin-token-123',
    });
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(true);
  });

  it('returns true for same-origin request (Origin header)', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://visibility.clodo.dev',
    });
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(true);
  });

  it('returns true for same-origin request (Referer header)', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Referer': 'https://visibility.clodo.dev/my/cockpit',
    });
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(true);
  });

  it('returns 200 for valid origin + valid session when FF_AUTH_NO_ORIGIN_FALLBACK is ON', async () => {
    const envWithFlag = createEnv({
      FF_AUTH_NO_ORIGIN_FALLBACK: 'true',
      KV_SESSIONS: {
        get: vi.fn(async (key, type) => {
          if (key === 'session:valid-session-id') {
            const session = { email: 'user@example.com', connectedAt: Date.now() };
            return type === 'json' ? session : JSON.stringify(session);
          }
          return null;
        }),
        put: vi.fn(async () => { }),
      },
    });
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://visibility.clodo.dev',
      'Cookie': '__session=valid-session-id',
    });

    const resp = await simulateProtectedRouteStatus(req, envWithFlag);
    expect(resp.status).toBe(200);
    expect(req.session?.email).toBe('user@example.com');
  });

  it('returns 401 for valid origin + no session when FF_AUTH_NO_ORIGIN_FALLBACK is ON', async () => {
    const envWithFlag = createEnv({
      FF_AUTH_NO_ORIGIN_FALLBACK: 'true',
      KV_SESSIONS: {
        get: vi.fn(async () => null),
        put: vi.fn(async () => { }),
      },
    });
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://visibility.clodo.dev',
    });

    const resp = await simulateProtectedRouteStatus(req, envWithFlag);
    expect(resp.status).toBe(401);
  });

  it('returns 401 for valid origin + expired session when FF_AUTH_NO_ORIGIN_FALLBACK is ON', async () => {
    const envWithFlag = createEnv({
      FF_AUTH_NO_ORIGIN_FALLBACK: 'true',
      KV_SESSIONS: {
        get: vi.fn(async () => null),
        put: vi.fn(async () => { }),
      },
    });
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://visibility.clodo.dev',
      'Cookie': '__session=expired-session-id',
    });

    const resp = await simulateProtectedRouteStatus(req, envWithFlag);
    expect(resp.status).toBe(401);
  });

  it('returns 200 for valid origin + no session when FF_AUTH_NO_ORIGIN_FALLBACK is OFF', async () => {
    const envWithFlagOff = createEnv({ FF_AUTH_NO_ORIGIN_FALLBACK: 'false' });
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://visibility.clodo.dev',
    });

    const resp = await simulateProtectedRouteStatus(req, envWithFlagOff);
    expect(resp.status).toBe(200);
  });

  it('returns false for cross-origin without token', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://evil-site.com',
    });
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(false);
  });

  it('returns false for no auth headers at all', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data');
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(false);
  });

  it('returns false when Referer does not match (different domain)', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Referer': 'https://attacker.com/visibility.clodo.dev/my',
    });
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(false);
  });

  it('returns false for wrong Bearer token', async () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Authorization': 'Bearer wrong-token',
    });
    await expect(isAuthorizedAPIRequest(req, env)).resolves.toBe(false);
  });
});

// ── isServiceBindingOrAdmin ──────────────────────────────────────────────────

describe('isServiceBindingOrAdmin', () => {
  const env = createEnv();

  it('returns true for valid admin token', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Authorization': 'Bearer secret-admin-token-123',
    });
    expect(isServiceBindingOrAdmin(req, env)).toBe(true);
  });

  it('returns true for cf-worker header from trusted internal worker', () => {
    // Cloudflare injects cf-worker on worker-to-worker calls; we trust known workers
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'cf-worker': 'visibility-marketing',
    });
    expect(isServiceBindingOrAdmin(req, env)).toBe(true);
  });

  it('returns true for valid X-Internal-Secret header', () => {
    const envWithSecret = createEnv({ INTERNAL_SECRET: 'shared-internal-secret' });
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'X-Internal-Secret': 'shared-internal-secret',
    });
    expect(isServiceBindingOrAdmin(req, envWithSecret)).toBe(true);
  });

  it('returns true for valid X-Internal-Secret when FF_STRICT_INTERNAL_AUTH is enabled', () => {
    const strictEnv = createEnv({
      FF_STRICT_INTERNAL_AUTH: 'true',
      INTERNAL_SECRET: 'shared-internal-secret',
    });
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'X-Internal-Secret': 'shared-internal-secret',
    });
    expect(isServiceBindingOrAdmin(req, strictEnv)).toBe(true);
  });

  it('returns true for localhost requests even when FF_STRICT_INTERNAL_AUTH is enabled', () => {
    const strictEnv = createEnv({
      FF_STRICT_INTERNAL_AUTH: 'true',
    });
    const req = createRequest('http://localhost:9090/admin/users');
    expect(isServiceBindingOrAdmin(req, strictEnv)).toBe(true);
  });

  it('returns false for untrusted cf-worker header', () => {
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'cf-worker': 'unknown-worker',
    });
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });

  it('returns false for forged trusted cf-worker when FF_STRICT_INTERNAL_AUTH is enabled', () => {
    const strictEnv = createEnv({
      FF_STRICT_INTERNAL_AUTH: 'true',
      INTERNAL_SECRET: 'shared-internal-secret',
    });
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'cf-worker': 'visibility-marketing',
    });
    expect(isServiceBindingOrAdmin(req, strictEnv)).toBe(false);
  });

  it('returns true for trusted cf-worker when FF_STRICT_INTERNAL_AUTH is disabled', () => {
    const nonStrictEnv = createEnv({
      FF_STRICT_INTERNAL_AUTH: 'false',
      INTERNAL_SECRET: 'shared-internal-secret',
    });
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'cf-worker': 'visibility-marketing',
    });
    expect(isServiceBindingOrAdmin(req, nonStrictEnv)).toBe(true);
  });

  it('returns false for public hostname without admin token', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data');
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });
});

describe('enforceProductionMutationGuard', () => {
  it('blocks mutating routes when tenant environment is sandbox', () => {
    const req = new Request('https://visibility.clodo.dev/api/partner/tenants/x/branding', {
      method: 'PATCH',
    });
    const tenant = { config: { operations: { environment: 'sandbox' } } };
    const blocked = enforceProductionMutationGuard(req, tenant);
    expect(blocked).toBeInstanceOf(Response);
    expect(blocked.status).toBe(409);
  });

  it('allows mutating routes when tenant environment is production', () => {
    const req = new Request('https://visibility.clodo.dev/api/partner/tenants/x/branding', {
      method: 'PATCH',
    });
    const tenant = { config: { operations: { environment: 'production' } } };
    const blocked = enforceProductionMutationGuard(req, tenant);
    expect(blocked).toBeNull();
  });
});

// ── checkRateLimit ───────────────────────────────────────────────────────────

describe('checkRateLimit', () => {
  let env;

  beforeEach(() => {
    env = createEnv();
    vi.clearAllMocks();
  });

  it('allows first request (no existing counter)', async () => {
    env.KV_ANALYTICS.get.mockResolvedValue(null);

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(true);
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledTimes(1);
  });

  it('allows request within limit', async () => {
    env.KV_ANALYTICS.get.mockResolvedValue({
      count: 5,
      windowStart: Date.now() - 10000,
    });

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(true);
  });

  it('blocks request at limit', async () => {
    env.KV_ANALYTICS.get.mockResolvedValue({
      count: 10,
      windowStart: Date.now() - 10000,
    });

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('resets window when expired', async () => {
    env.KV_ANALYTICS.get.mockResolvedValue({
      count: 999,
      windowStart: Date.now() - 120000, // 2 minutes ago, window is 60s
    });

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(true);
    // Should write a new counter with count: 1
    const putCall = env.KV_ANALYTICS.put.mock.calls[0];
    const stored = JSON.parse(putCall[1]);
    expect(stored.count).toBe(1);
  });

  it('fails open when KV throws', async () => {
    env.KV_ANALYTICS.get.mockRejectedValue(new Error('KV unavailable'));

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(true);
  });

  it('increments counter correctly', async () => {
    env.KV_ANALYTICS.get.mockResolvedValue({
      count: 3,
      windowStart: Date.now() - 5000,
    });

    await checkRateLimit(env, 'test:key', 10, 60);

    const putCall = env.KV_ANALYTICS.put.mock.calls[0];
    const stored = JSON.parse(putCall[1]);
    expect(stored.count).toBe(4);
  });

  it('returns correct retryAfter value', async () => {
    const windowStart = Date.now() - 30000; // 30s into 60s window
    env.KV_ANALYTICS.get.mockResolvedValue({
      count: 10,
      windowStart,
    });

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.retryAfter).toBeGreaterThan(25);
    expect(result.retryAfter).toBeLessThanOrEqual(30);
  });

  it('sets TTL on KV write that exceeds window + buffer', async () => {
    env.KV_ANALYTICS.get.mockResolvedValue(null);

    await checkRateLimit(env, 'test:key', 10, 60);

    const putCall = env.KV_ANALYTICS.put.mock.calls[0];
    expect(putCall[2].expirationTtl).toBe(120); // 60 + 60 buffer
  });

  it('supports retry-mode writes when FF_RATE_LIMIT_RMW_RETRY is enabled', async () => {
    const store = new Map();
    env = createEnv({
      FF_RATE_LIMIT_RMW_RETRY: 'true',
      KV_ANALYTICS: {
        get: vi.fn(async (k, type) => {
          const val = store.get(k);
          if (!val) { return null; }
          return type === 'json' ? JSON.parse(val) : val;
        }),
        put: vi.fn(async (k, v) => {
          store.set(k, typeof v === 'string' ? v : JSON.stringify(v));
        }),
      },
    });

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(true);

    const stored = JSON.parse(store.get('ratelimit:test:key'));
    expect(stored.count).toBe(1);
    expect(stored._rev).toBeDefined();
  });

  it('fails closed when FF_RATE_LIMIT_FAIL_CLOSED is enabled and KV throws', async () => {
    env = createEnv({
      FF_RATE_LIMIT_FAIL_CLOSED: 'true',
      KV_ANALYTICS: {
        get: vi.fn(async () => { throw new Error('KV unavailable'); }),
        put: vi.fn(async () => { }),
      },
    });

    const result = await checkRateLimit(env, 'test:key', 10, 60);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBe(60);
  });
});

// ── corsHeaders ──────────────────────────────────────────────────────────────

describe('corsHeaders', () => {
  it('reflects allowed Origin (own domain)', () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'Origin': 'https://visibility.clodo.dev' });
    const headers = corsHeaders(req);
    expect(headers['Access-Control-Allow-Origin']).toBe('https://visibility.clodo.dev');
  });

  it('does NOT reflect arbitrary Origin', () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'Origin': 'https://evil.com' });
    const headers = corsHeaders(req);
    expect(headers['Access-Control-Allow-Origin']).not.toBe('https://evil.com');
  });

  it('falls back to request origin when no Origin', () => {
    const req = createRequest('https://visibility.clodo.dev/');
    const headers = corsHeaders(req);
    expect(headers['Access-Control-Allow-Origin']).toBe('https://visibility.clodo.dev');
  });

  it('allows localhost for development', () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'Origin': 'http://localhost:8787' });
    const headers = corsHeaders(req);
    expect(headers['Access-Control-Allow-Origin']).toBe('http://localhost:8787');
  });

  it('includes required CORS headers', () => {
    const req = createRequest('https://visibility.clodo.dev/');
    const headers = corsHeaders(req);
    expect(headers['Access-Control-Allow-Methods']).toContain('GET');
    expect(headers['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(headers['Vary']).toBe('Origin');
  });
});

// ── jsonError ────────────────────────────────────────────────────────────────

describe('jsonError', () => {
  it('returns JSON response with correct status', async () => {
    const req = createRequest();
    const res = jsonError('Not found', 404, req);

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe('Not found');
  });

  it('includes CORS headers', async () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'Origin': 'https://visibility.clodo.dev' });
    const res = jsonError('Forbidden', 403, req);

    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://visibility.clodo.dev');
  });

  it('sets Content-Type to application/json', async () => {
    const req = createRequest();
    const res = jsonError('Error', 500, req);
    expect(res.headers.get('Content-Type')).toBe('application/json');
  });
});

// ── withCors ─────────────────────────────────────────────────────────────────

describe('withCors', () => {
  it('adds CORS headers to a response', () => {
    const req = createRequest('https://visibility.clodo.dev/', { 'Origin': 'https://visibility.clodo.dev' });
    const original = new Response('OK', { status: 200 });
    const result = withCors(original, req);

    expect(result.headers.get('Access-Control-Allow-Origin')).toBe('https://visibility.clodo.dev');
    expect(result.status).toBe(200);
  });

  it('preserves original response body', async () => {
    const req = createRequest();
    const original = new Response(JSON.stringify({ data: 42 }), { status: 200 });
    const result = withCors(original, req);

    const body = await result.json();
    expect(body.data).toBe(42);
  });
});
