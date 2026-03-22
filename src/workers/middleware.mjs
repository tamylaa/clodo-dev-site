// @ts-check
/**
 * Middleware & Security Helpers
 *
 * Shared utilities for auth, CORS, rate limiting, and response formatting.
 * Used by all route handlers and the main Hono router.
 */

import { TTL } from '../config/ttl.mjs';
import { PLATFORM_DEFAULTS } from '../config/brand.mjs';

const _BRAND_HOST = new URL(PLATFORM_DEFAULTS.siteUrl).hostname;

// ─── Auth Helpers ────────────────────────────────────────────────────────────

/**
 * Verify a Bearer token against env.ADMIN_TOKEN.
 */
export function verifyAdminToken(token, env) {
  if (!token || !token.startsWith('Bearer ')) {return false;}
  const adminToken = env.ADMIN_TOKEN;
  return token.slice(7) === adminToken;
}

/**
 * Verify test key header.
 */
export function verifyTestKey(request, env) {
  const key = request.headers.get('x-test-key');
  if (!env.TEST_KEY) {return true;}
  return key === env.TEST_KEY;
}

/**
 * Check whether a request is from the same-origin dashboard (Referer/Origin match)
 * or carries a valid bearer token.
 */
export function isAuthorizedAPIRequest(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) {return true;}

  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const workerUrl = new URL(request.url);
  const self = workerUrl.origin;

  if (origin === self || referer.startsWith(self + '/')) {return true;}

  return false;
}

/**
 * Check whether a request comes from a Cloudflare service binding
 * (internal fetch) or an admin bearer token.
 *
 * Service binding detection: CF Workers set specific internal headers on
 * service-binding calls. We also accept a shared INTERNAL_SECRET header
 * for cross-worker auth. Hostname-based detection is unreliable because
 * custom domains or *.workers.dev could match unexpectedly.
 */
export function isServiceBindingOrAdmin(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) {return true;}

  // Service binding shared secret (most reliable cross-worker auth)
  if (env.INTERNAL_SECRET) {
    const internal = request.headers.get('X-Internal-Secret');
    if (internal && internal === env.INTERNAL_SECRET) {return true;}
  }

  // Cloudflare service-binding heuristic: non-public hostname that is NOT
  // the known workers.dev URL (service bindings use synthetic hostnames).
  const url = new URL(request.url);
  const publicHosts = [
    _BRAND_HOST,
    new URL(PLATFORM_DEFAULTS.appUrlFallback).hostname,
    'localhost',
  ];
  // Only trust non-public hostnames if the request did NOT come from the internet.
  // A real service binding won't carry an Origin header (it's a server-to-server fetch).
  const hasOrigin = Boolean(request.headers.get('Origin'));
  if (!publicHosts.includes(url.hostname) && !hasOrigin) {
    return true;
  }

  return false;
}

// ─── Rate Limiting ───────────────────────────────────────────────────────────

/**
 * KV-backed rate limiter for expensive operations (AI generation).
 * Returns { allowed: boolean, retryAfter?: number }.
 */
export async function checkRateLimit(env, key, maxRequests, windowSeconds) {
  const kvKey = `ratelimit:${key}`;
  // Use dedicated KV_CACHE namespace for high-frequency rate-limit counters
  // (falls back to KV_ANALYTICS for backwards compatibility in tests)
  const kv = env.KV_CACHE || env.KV_ANALYTICS;
  try {
    const stored = await kv.get(kvKey, 'json');
    const now = Date.now();

    if (!stored || now - stored.windowStart > windowSeconds * 1000) {
      await kv.put(kvKey, JSON.stringify({ count: 1, windowStart: now }), {
        expirationTtl: windowSeconds + 60
      });
      return { allowed: true };
    }

    if (stored.count >= maxRequests) {
      const retryAfter = Math.ceil((stored.windowStart + windowSeconds * 1000 - now) / 1000);
      return { allowed: false, retryAfter };
    }

    stored.count++;
    await kv.put(kvKey, JSON.stringify(stored), {
      expirationTtl: windowSeconds + 60
    });
    return { allowed: true };
  } catch {
    return { allowed: true }; // fail-open
  }
}

// ─── CORS ────────────────────────────────────────────────────────────────────

/** Allowed origins for CORS — only our own domains */
const _CORS_ALLOWED_ORIGINS = new Set([
  `https://${_BRAND_HOST}`,
  PLATFORM_DEFAULTS.appUrlFallback,
]);

/** Standard CORS headers for API responses (allowlist-based) */
export function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const workerOrigin = (() => { try { return new URL(request.url).origin; } catch { return ''; } })();
  // Allow the request's own origin (same-origin) and known origins
  const allowed = origin && (
    _CORS_ALLOWED_ORIGINS.has(origin) ||
    origin === workerOrigin ||
    origin.startsWith('http://localhost')
  ) ? origin : PLATFORM_DEFAULTS.appUrlFallback;
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': String(TTL.CORS_MAX_AGE)
  };
}

/** Wrap any Response with CORS headers (clones to avoid immutable headers) */
export function withCors(response, request) {
  const merged = new Response(response.body, response);
  for (const [k, v] of Object.entries(corsHeaders(request))) {
    merged.headers.set(k, v);
  }
  return merged;
}

// ─── Response Helpers ────────────────────────────────────────────────────────

/** JSON error response with CORS */
export function jsonError(message, status, request) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(request) }
  });
}
