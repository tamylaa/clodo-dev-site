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
  if (!token || !token.startsWith('Bearer ')) return false;
  const adminToken = env.ADMIN_TOKEN;
  return token.slice(7) === adminToken;
}

/**
 * Verify test key header.
 */
export function verifyTestKey(request, env) {
  const key = request.headers.get('x-test-key');
  if (!env.TEST_KEY) return true;
  return key === env.TEST_KEY;
}

/**
 * Check whether a request is from the same-origin dashboard (Referer/Origin match)
 * or carries a valid bearer token.
 */
export function isAuthorizedAPIRequest(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const workerUrl = new URL(request.url);
  const self = workerUrl.origin;

  if (origin === self || referer.startsWith(self + '/')) return true;

  return false;
}

/**
 * Check whether a request comes from a Cloudflare service binding
 * (internal fetch) or an admin bearer token.
 */
export function isServiceBindingOrAdmin(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  const url = new URL(request.url);
  const publicHosts = [
    _BRAND_HOST,
    new URL(PLATFORM_DEFAULTS.appUrlFallback).hostname,
  ];
  if (!publicHosts.includes(url.hostname)) {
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
  try {
    const stored = await env.KV_ANALYTICS.get(kvKey, 'json');
    const now = Date.now();

    if (!stored || now - stored.windowStart > windowSeconds * 1000) {
      await env.KV_ANALYTICS.put(kvKey, JSON.stringify({ count: 1, windowStart: now }), {
        expirationTtl: windowSeconds + 60
      });
      return { allowed: true };
    }

    if (stored.count >= maxRequests) {
      const retryAfter = Math.ceil((stored.windowStart + windowSeconds * 1000 - now) / 1000);
      return { allowed: false, retryAfter };
    }

    stored.count++;
    await env.KV_ANALYTICS.put(kvKey, JSON.stringify(stored), {
      expirationTtl: windowSeconds + 60
    });
    return { allowed: true };
  } catch {
    return { allowed: true }; // fail-open
  }
}

// ─── CORS ────────────────────────────────────────────────────────────────────

/** Standard CORS headers for API responses */
export function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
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

/** HTML-escape helper */
export function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
