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
 * Constant-time string comparison to mitigate timing side-channels.
 * Both strings are encoded to bytes and XOR'd over the longer length.
 */
function _timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  let mismatch = aBytes.length ^ bBytes.length;
  const maxLen = Math.max(aBytes.length, bBytes.length);
  for (let i = 0; i < maxLen; i++) {
    mismatch |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return mismatch === 0;
}

/**
 * Parse a primary + rollover secret into a candidates array.
 * Rollover can be comma-separated to support multiple old values during rotation.
 */
function _parseTokenCandidates(primary, rollover) {
  const candidates = [];
  if (primary) { candidates.push(primary.trim()); }
  if (rollover) {
    for (const v of rollover.split(',')) {
      const trimmed = v.trim();
      if (trimmed) { candidates.push(trimmed); }
    }
  }
  return candidates;
}

/**
 * Check if a raw token string matches any candidate via timing-safe comparison.
 */
function _hasMatchingToken(raw, candidates) {
  let matched = false;
  for (const candidate of candidates) {
    if (_timingSafeEqual(raw, candidate)) { matched = true; }
  }
  return matched;
}

/**
 * Verify a Bearer token against env.ADMIN_TOKEN (+ optional ADMIN_TOKEN_ROLLOVER).
 * Uses timing-safe comparison to prevent token-length side-channel leaks.
 * Supports zero-downtime rotation via the rollover pattern.
 */
export function verifyAdminToken(token, env) {
  if (!token || !token.startsWith('Bearer ')) { return false; }
  const candidates = _parseTokenCandidates(env.ADMIN_TOKEN, env.ADMIN_TOKEN_ROLLOVER);
  if (candidates.length === 0) { return false; }
  return _hasMatchingToken(token.slice(7), candidates);
}

/**
 * Verify test key header.
 */
export function verifyTestKey(request, env) {
  const key = request.headers.get('x-test-key');
  if (!env.TEST_KEY) { return true; }
  return key === env.TEST_KEY;
}

/**
 * Check whether a request is from the same-origin dashboard (Referer/Origin match)
 * or carries a valid bearer token.
 */
export function isAuthorizedAPIRequest(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) { return true; }

  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const workerUrl = new URL(request.url);
  const self = workerUrl.origin;

  if (origin === self || referer.startsWith(self + '/')) { return true; }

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
  if (auth && verifyAdminToken(auth, env)) { return true; }

  // Service binding shared secret (most reliable cross-worker auth)
  if (env.INTERNAL_SECRET) {
    const internal = request.headers.get('X-Internal-Secret');
    if (internal) {
      const candidates = _parseTokenCandidates(env.INTERNAL_SECRET, env.INTERNAL_SECRET_ROLLOVER);
      if (_hasMatchingToken(internal, candidates)) { return true; }
    }
  }

  // Explicit service-binding signal:
  // Cloudflare injects cf-worker on worker-to-worker calls. We only trust
  // known internal workers and reject arbitrary caller-provided values.
  const cfWorker = request.headers.get('cf-worker');
  if (cfWorker && (cfWorker === 'visibility-marketing' || cfWorker === 'visibility-analytics' || cfWorker === 'ai-engine')) {
    return true;
  }

  // Localhost should remain usable for local integration/dev workflows.
  const url = new URL(request.url);
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    return true;
  }

  return false;
}

/**
 * Verify an X-Internal-Secret header value against env.INTERNAL_SECRET
 * (+ optional INTERNAL_SECRET_ROLLOVER). Timing-safe.
 * Does NOT include hostname heuristics — pure secret comparison only.
 */
export function verifyInternalSecret(headerValue, env) {
  if (!env.INTERNAL_SECRET || !headerValue) { return false; }
  const candidates = _parseTokenCandidates(env.INTERNAL_SECRET, env.INTERNAL_SECRET_ROLLOVER);
  return _hasMatchingToken(headerValue, candidates);
}

// ─── Startup Validation ──────────────────────────────────────────────────────

/** Secrets that must be set for the worker to function correctly. */
const REQUIRED_SECRETS = ['ADMIN_TOKEN'];

/** Secrets that should be set for full functionality (warn if missing). */
const RECOMMENDED_SECRETS = ['OAUTH_ENCRYPTION_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'];

/**
 * Validate that critical secrets are present in the environment.
 * Returns an object with `ok` and `missing`/`warnings` arrays.
 * Call once per cold-start (guard with a module-level flag).
 */
export function validateRequiredSecrets(env) {
  const missing = REQUIRED_SECRETS.filter((s) => !env[s]);
  const warnings = RECOMMENDED_SECRETS.filter((s) => !env[s]);
  if (warnings.length) {
    console.warn(`[Secrets] Recommended secrets missing: ${warnings.join(', ')}`);
  }
  if (missing.length) {
    console.error(`[Secrets] CRITICAL — required secrets missing: ${missing.join(', ')}`);
    return { ok: false, missing, warnings };
  }
  return { ok: true, missing: [], warnings };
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
