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

  it('returns true with valid Bearer token', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Authorization': 'Bearer secret-admin-token-123',
    });
    expect(isAuthorizedAPIRequest(req, env)).toBe(true);
  });

  it('returns true for same-origin request (Origin header)', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://visibility.clodo.dev',
    });
    expect(isAuthorizedAPIRequest(req, env)).toBe(true);
  });

  it('returns true for same-origin request (Referer header)', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Referer': 'https://visibility.clodo.dev/my/cockpit',
    });
    expect(isAuthorizedAPIRequest(req, env)).toBe(true);
  });

  it('returns false for cross-origin without token', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Origin': 'https://evil-site.com',
    });
    expect(isAuthorizedAPIRequest(req, env)).toBe(false);
  });

  it('returns false for no auth headers at all', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data');
    expect(isAuthorizedAPIRequest(req, env)).toBe(false);
  });

  it('returns false when Referer does not match (different domain)', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Referer': 'https://attacker.com/visibility.clodo.dev/my',
    });
    expect(isAuthorizedAPIRequest(req, env)).toBe(false);
  });

  it('returns false for wrong Bearer token', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data', {
      'Authorization': 'Bearer wrong-token',
    });
    expect(isAuthorizedAPIRequest(req, env)).toBe(false);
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

  it('returns false for untrusted cf-worker header', () => {
    const req = createRequest('https://visibility.clodo.dev/api/test', {
      'cf-worker': 'unknown-worker',
    });
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });

  it('returns false for public hostname without admin token', () => {
    const req = createRequest('https://visibility.clodo.dev/api/data');
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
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

  it('falls back to app URL when no Origin', () => {
    const req = createRequest('https://visibility.clodo.dev/');
    const headers = corsHeaders(req);
    // Should not be * — should default to a known origin
    expect(headers['Access-Control-Allow-Origin']).not.toBe('*');
    expect(typeof headers['Access-Control-Allow-Origin']).toBe('string');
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
