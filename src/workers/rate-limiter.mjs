/**
 * Rate Limiting Middleware — Global IP-based throttling for Hono routes
 *
 * KV-backed sliding-window rate limiter applied as Hono middleware.
 * Wraps the existing `checkRateLimit()` from middleware.mjs with
 * route-prefix awareness and standard 429 responses.
 *
 * Limits (per IP per window):
 *   - /api/*      → 60 req/min
 *   - /api/oauth/* → 30 req/min
 *   - /my/billing/* → 10 req/min
 *   - /trigger     → 5 req/min
 *
 * Excluded (no rate limiting):
 *   - /health
 *   - /cockpit.css, /cockpit.js (static assets)
 *   - /cockpit (public demo — cached)
 *   - / (landing page)
 *   - /api/webhooks/* (payment webhooks — authenticated by signature)
 *
 * @module rate-limiter
 */

import { checkRateLimit } from './middleware.mjs';

// ── Rate Limit Tiers ─────────────────────────────────────────────────────

/** @type {ReadonlyArray<{prefix: string, maxRequests: number, windowSeconds: number}>} */
export const RATE_LIMIT_TIERS = Object.freeze([
  // Order matters — first match wins (most specific first)
  { prefix: '/api/webhooks/', maxRequests: 0, windowSeconds: 0 }, // skip — signature-verified
  { prefix: '/audit', maxRequests: 10, windowSeconds: 3600 }, // 10 audits/hour
  { prefix: '/api/oauth/', maxRequests: 30, windowSeconds: 60 },
  { prefix: '/my/billing/', maxRequests: 10, windowSeconds: 60 },
  { prefix: '/trigger', maxRequests: 5, windowSeconds: 60 },
  { prefix: '/api/', maxRequests: 60, windowSeconds: 60 },
  { prefix: '/my/', maxRequests: 60, windowSeconds: 60 },
]);

/** Routes excluded from rate limiting entirely */
const EXCLUDED_PATHS = new Set(['/health', '/cockpit.css', '/cockpit.js', '/cockpit', '/']);

/**
 * Map a rate-limit tier prefix to the tenant quota field that overrides it.
 * Values are keys of `tenant.config.quotas` (per-minute unless noted).
 */
const TIER_QUOTA_MAP = Object.freeze({
  '/api/oauth/': 'oauthRequestsPerMinute',
  '/my/billing/': 'billingRequestsPerMinute',
  '/trigger': 'triggerRequestsPerMinute',
  '/audit': 'auditRequestsPerHour', // window is 3600 for this prefix
  '/api/': 'apiRequestsPerMinute',
  '/my/': 'apiRequestsPerMinute',
});

/**
 * Find the matching rate limit tier for a given path.
 *
 * @param {string} path - Request URL path
 * @returns {{ maxRequests: number, windowSeconds: number, prefix: string } | null}
 */
export function matchRateLimitTier(path) {
  if (EXCLUDED_PATHS.has(path)) {
    return null;
  }
  for (const tier of RATE_LIMIT_TIERS) {
    if (tier.maxRequests === 0) {
      // Skip tier (e.g. webhooks) — no rate limiting
      if (path.startsWith(tier.prefix)) {
        return null;
      }
      continue;
    }
    if (path.startsWith(tier.prefix)) {
      return tier;
    }
  }
  return null;
}

/**
 * Resolve the effective rate limit tier for a path, applying tenant quota overrides.
 * If the tenant config specifies a non-zero quota for this prefix, it overrides the global tier.
 *
 * @param {string} path
 * @param {object|null} [tenant] - Resolved tenant context
 * @returns {{ maxRequests: number, windowSeconds: number, prefix: string } | null}
 */
export function resolveRateLimitTier(path, tenant = null) {
  const globalTier = matchRateLimitTier(path);
  if (!globalTier) {
    return null;
  }

  const quotas = tenant?.config?.quotas ?? null;
  if (!quotas) {
    return globalTier;
  }

  const quotaField = TIER_QUOTA_MAP[globalTier.prefix];
  if (!quotaField) {
    return globalTier;
  }

  const tenantLimit = Number(quotas[quotaField] ?? 0);
  if (tenantLimit > 0) {
    return { ...globalTier, maxRequests: tenantLimit };
  }

  return globalTier;
}

/**
 * Extract client IP from Cloudflare request headers.
 * Falls back to X-Forwarded-For, then to a generic key.
 *
 * @param {Request} request
 * @returns {string}
 */
export function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

/**
 * Hono middleware factory for IP-based rate limiting.
 * Applies `checkRateLimit()` with tier-specific limits, overridden by tenant quotas when set.
 *
 * @returns {import('hono').MiddlewareHandler}
 */
export function rateLimitMiddleware() {
  return async (c, next) => {
    const path = new URL(c.req.url).pathname;
    const tenant = c.get ? c.get('tenant') : null;
    const tier = resolveRateLimitTier(path, tenant);

    if (!tier) {
      // No applicable rate limit — pass through
      return next();
    }

    const ip = getClientIp(c.req.raw);
    const key = `ip-rl:${ip}:${tier.prefix}`;

    const result = await checkRateLimit(c.env, key, tier.maxRequests, tier.windowSeconds);

    if (!result.allowed) {
      const retryAfter = result.retryAfter || tier.windowSeconds;
      return c.json(
        {
          ok: false,
          error: `Rate limited — try again in ${retryAfter} seconds`,
          code: 'RATE_LIMITED',
          retryAfter,
        },
        429,
        { 'Retry-After': String(retryAfter) }
      );
    }

    return next();
  };
}
