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
import { apiRateLimited } from '../utils/api-envelope.mjs';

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

function parseStoredCounter(raw) {
  if (!raw) {
    return null;
  }
  if (typeof raw === 'object') {
    return raw;
  }
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Build a current-IP snapshot of edge rate-limit counters across all active tiers.
 * Useful for operator dashboards and integration diagnostics.
 *
 * @param {Request} request
 * @param {object} env
 * @param {object|null} [tenant]
 * @param {string[]} [paths]
 * @returns {Promise<object>}
 */
export async function getRateLimitUsageSnapshot(request, env, tenant = null, paths = []) {
  const now = Date.now();
  const ip = getClientIp(request);
  const kv = env.KV_CACHE || env.KV_ANALYTICS;
  const activeTiers = RATE_LIMIT_TIERS.filter((tier) => tier.maxRequests > 0);

  const tiers = await Promise.all(
    activeTiers.map(async (tier) => {
      const effectiveTier = resolveRateLimitTier(tier.prefix, tenant) || tier;
      const counterKey = `ratelimit:ip-rl:${ip}:${tier.prefix}`;
      const stored = parseStoredCounter(await kv?.get(counterKey, 'json'));
      const windowStartMs = Number(stored?.windowStart || 0);
      const windowAgeMs = windowStartMs > 0 ? now - windowStartMs : Number.MAX_SAFE_INTEGER;
      const expired = windowAgeMs > effectiveTier.windowSeconds * 1000;
      const count = !expired ? Math.max(0, Number(stored?.count || 0)) : 0;
      const resetAtMs = !expired ? windowStartMs + effectiveTier.windowSeconds * 1000 : now;

      return {
        prefix: tier.prefix,
        key: counterKey,
        maxRequests: effectiveTier.maxRequests,
        windowSeconds: effectiveTier.windowSeconds,
        count,
        remaining: Math.max(0, effectiveTier.maxRequests - count),
        resetAtMs,
      };
    })
  );

  const requestedPaths = (Array.isArray(paths) ? paths : [])
    .filter((path) => typeof path === 'string' && path.trim())
    .map((path) => {
      const normalizedPath = path.startsWith('/') ? path : `/${path}`;
      const tier = resolveRateLimitTier(normalizedPath, tenant);
      return {
        path: normalizedPath,
        tier: tier
          ? {
              prefix: tier.prefix,
              maxRequests: tier.maxRequests,
              windowSeconds: tier.windowSeconds,
            }
          : null,
      };
    });

  return {
    ip,
    asOfMs: now,
    tiers,
    requestedPaths,
  };
}

/**
 * Hono middleware factory for IP-based rate limiting.
 * Applies `checkRateLimit()` with tier-specific limits, overridden by tenant quotas when set.
 *
 * @returns {import('hono').MiddlewareHandler}
 */
export function rateLimitMiddleware() {
  return async (c, next) => {
    // Visual regression runs need stable UI output; rate limiting introduces
    // nondeterministic 429 JSON responses that pollute page screenshots.
    if (c.env?.VISUAL_TEST_MODE === 'true') {
      return next();
    }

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
      return apiRateLimited(retryAfter, c.req.raw);
    }

    return next();
  };
}
