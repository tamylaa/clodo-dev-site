// @ts-check
/**
 * Middleware & Security Helpers
 *
 * Shared utilities for auth, CORS, rate limiting, and response formatting.
 * Used by all route handlers and the main Hono router.
 */

import { TTL } from '../config/ttl.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { getSessionUser } from './session.mjs';
import { callRateLimiterDO, deriveRateLimiterScope } from '../durables/rate-limiter-do.mjs';
import { toStructuredConsole, workerLogger } from '../platform/logger.mjs';
import { TenantContext, getDeployMode } from '@internal/cloudflare-wl-platform/tenancy';

const _BRAND_HOST = new URL(PLATFORM_DEFAULTS.siteUrl).hostname;
const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SANDBOX_MUTATION_ALLOWLIST = [
  /^\/my\/quick-login$/,
  /^\/my\/enterprise$/,
  /^\/api\/compliance\/consent$/,
  /^\/api\/client-error$/,
  /^\/api\/client-performance$/,
  /^\/api\/my\/nav-event$/,
  /^\/api\/report-engagement$/,
  /^\/api\/share-cta$/,
  /^\/api\/partner\/tenants\/[^/]+\/sandbox$/,
  /^\/api\/oauth\/.+/,
  /^\/admin\/oauth\/.+/,
  /^\/api\/auth\/sso\/.+/,
];

/** @typedef {{ environment?: string, allowlist?: RegExp[] }} MutationGuardOptions */

/**
 * Block mutating requests when a tenant is in sandbox mode.
 * Returns a Response when blocked, otherwise null.
 * @param {*} request
 * @param {*} tenant
 * @param {MutationGuardOptions} [options]
 */
export function enforceProductionMutationGuard(request, tenant, options = {}) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return null;
  }

  const bypass = String(request?.headers?.get('X-Allow-Sandbox-Mutation') || '')
    .trim()
    .toLowerCase();
  if (bypass === '1' || bypass === 'true' || bypass === 'yes') {
    return null;
  }

  const environment = String(
    options.environment || tenant?.config?.operations?.environment || 'production'
  )
    .trim()
    .toLowerCase();

  if (environment !== 'sandbox') {
    return null;
  }

  const path = (() => {
    try {
      return new URL(request.url).pathname;
    } catch {
      return '';
    }
  })();

  const allowlist = Array.isArray(options.allowlist)
    ? options.allowlist
    : SANDBOX_MUTATION_ALLOWLIST;
  if (allowlist.some((pattern) => pattern.test(path))) {
    return null;
  }

  return new Response(
    JSON.stringify({
      ok: false,
      error:
        'Sandbox safety guard blocked this mutating route. Promote tenant to production before applying production mutations.',
      guard: {
        environment,
        method,
        path,
        reason: 'sandbox_mutation_blocked',
      },
    }),
    {
      status: 409,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}

// ─── Auth Helpers ────────────────────────────────────────────────────────────

/**
 * Constant-time string comparison to mitigate timing side-channels.
 * Both strings are encoded to bytes and XOR'd over the longer length.
 */
/** @param {string} a @param {string} b */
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
/** @param {*} primary @param {*} rollover */
function _parseTokenCandidates(primary, rollover) {
  const candidates = [];
  if (primary) {
    candidates.push(primary.trim());
  }
  if (rollover) {
    for (const v of rollover.split(',')) {
      const trimmed = v.trim();
      if (trimmed) {
        candidates.push(trimmed);
      }
    }
  }
  return candidates;
}

/**
 * Check if a raw token string matches any candidate via timing-safe comparison.
 */
/** @param {string} raw @param {string[]} candidates */
function _hasMatchingToken(raw, candidates) {
  let matched = false;
  for (const candidate of candidates) {
    if (_timingSafeEqual(raw, candidate)) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Verify a Bearer token against env.ADMIN_TOKEN (+ optional ADMIN_TOKEN_ROLLOVER).
 * Uses timing-safe comparison to prevent token-length side-channel leaks.
 * Supports zero-downtime rotation via the rollover pattern.
 */
/** @param {*} token @param {*} env */
export function verifyAdminToken(token, env) {
  if (!token || !token.startsWith('Bearer ')) {
    return false;
  }
  const candidates = _parseTokenCandidates(env.ADMIN_TOKEN, env.ADMIN_TOKEN_ROLLOVER);
  if (candidates.length === 0) {
    return false;
  }
  return _hasMatchingToken(token.slice(7), candidates);
}

/**
 * Verify test key header.
 */
/** @param {*} request @param {*} env */
export function verifyTestKey(request, env) {
  const key = request.headers.get('x-test-key');
  if (!env.TEST_KEY) {
    return true;
  }
  return key === env.TEST_KEY;
}

/**
 * Check whether a request is from the same-origin dashboard (Referer/Origin match)
 * or carries a valid bearer token.
 */
/** @param {*} request @param {*} env */
async function getValidSession(request, env) {
  try {
    const session = await getSessionUser(request, env);
    if (!session || !session.email) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

/** @param {*} request */
function _isLocalDevRequest(request) {
  try {
    const url = new URL(request.url);
    return LOCAL_DEV_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** @param {*} request @param {*} env */
export async function isAuthorizedAPIRequest(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) {
    return true;
  }

  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const workerUrl = new URL(request.url);
  const self = workerUrl.origin;

  const sameOrigin = origin === self || referer.startsWith(self + '/');
  if (!sameOrigin) {
    return false;
  }

  // T2-04: harden same-origin fallback behind feature flag.
  // OFF: preserve historical behavior (origin match is sufficient).
  if (!_isEnabled(env.FF_AUTH_NO_ORIGIN_FALLBACK)) {
    return true;
  }

  const session = await getValidSession(request, env);
  if (!session) {
    return false;
  }

  // Expose validated session to downstream handlers to avoid duplicate KV reads.
  request.session = session;
  request._sessionUser = session;
  return true;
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
/** @param {*} request @param {*} env */
export function isServiceBindingOrAdmin(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) {
    return true;
  }

  // Localhost should remain usable for local integration/dev workflows,
  // including when strict internal auth is enabled in the root config.
  if (_isLocalDevRequest(request)) {
    return true;
  }

  const strictInternalAuth = _isEnabled(env.FF_STRICT_INTERNAL_AUTH);

  // T2-03: strict mode removes cf-worker/hostname trust. Internal calls must
  // present a valid shared secret (or admin token above).
  if (strictInternalAuth) {
    if (env.INTERNAL_SECRET) {
      const internal = request.headers.get('X-Internal-Secret');
      if (internal) {
        const candidates = _parseTokenCandidates(env.INTERNAL_SECRET, env.INTERNAL_SECRET_ROLLOVER);
        if (_hasMatchingToken(internal, candidates)) {
          return true;
        }
      }
    }
    return false;
  }

  // Service binding shared secret (most reliable cross-worker auth)
  if (env.INTERNAL_SECRET) {
    const internal = request.headers.get('X-Internal-Secret');
    if (internal) {
      const candidates = _parseTokenCandidates(env.INTERNAL_SECRET, env.INTERNAL_SECRET_ROLLOVER);
      if (_hasMatchingToken(internal, candidates)) {
        return true;
      }
    }
  }

  // Explicit service-binding signal:
  // Cloudflare injects cf-worker on worker-to-worker calls. We only trust
  // known internal workers and reject arbitrary caller-provided values.
  const cfWorker = request.headers.get('cf-worker');
  if (
    cfWorker &&
    (cfWorker === 'visibility-marketing' ||
      cfWorker === 'visibility-analytics' ||
      cfWorker === 'ai-engine')
  ) {
    return true;
  }

  return false;
}

/**
 * Verify an X-Internal-Secret header value against env.INTERNAL_SECRET
 * (+ optional INTERNAL_SECRET_ROLLOVER). Timing-safe.
 * Does NOT include hostname heuristics — pure secret comparison only.
 */
/** @param {*} headerValue @param {*} env */
export function verifyInternalSecret(headerValue, env) {
  if (!env.INTERNAL_SECRET || !headerValue) {
    return false;
  }
  const candidates = _parseTokenCandidates(env.INTERNAL_SECRET, env.INTERNAL_SECRET_ROLLOVER);
  return _hasMatchingToken(headerValue, candidates);
}

// ─── Startup Validation ──────────────────────────────────────────────────────

/** Secrets that must be set for the worker to function correctly. */
const REQUIRED_SECRETS = ['ADMIN_TOKEN', 'ENCRYPTION_KEY'];

/** Secrets that should be set for full functionality (warn if missing). */
const RECOMMENDED_SECRETS = ['OAUTH_ENCRYPTION_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'];

/**
 * Validate that critical secrets are present in the environment.
 * Returns an object with `ok` and `missing`/`warnings` arrays.
 * Call once per cold-start (guard with a module-level flag).
 */
/** @param {*} env */
export function validateRequiredSecrets(env) {
  const log = toStructuredConsole(
    workerLogger(env, SERVICE_NAMES.MIDDLEWARE, { component: 'secrets' })
  );
  const missing = REQUIRED_SECRETS.filter((s) => !env[s]);
  const warnings = RECOMMENDED_SECRETS.filter((s) => !env[s]);
  if (warnings.length) {
    log.warn(`[Secrets] Recommended secrets missing: ${warnings.join(', ')}`);
  }
  if (missing.length) {
    log.error(`[Secrets] CRITICAL - required secrets missing: ${missing.join(', ')}`);
    return { ok: false, missing, warnings };
  }
  return { ok: true, missing: [], warnings };
}

// ─── Rate Limiting ───────────────────────────────────────────────────────────

/** @param {*} value */
function _isEnabled(value) {
  return value === true || value === 'true' || value === '1';
}

/** @param {*} value */
function _toShadowBoolInt(value) {
  if (value === true) {
    return 1;
  }
  if (value === false) {
    return 0;
  }
  return null;
}

function _newShadowComparisonId() {
  return `shadow_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** @param {*} env @param {*} payload */
async function logShadowComparison(env, payload) {
  const createdAt = Math.floor((payload.timestamp || Date.now()) / 1000);
  const id = _newShadowComparisonId();
  const kvResult = _toShadowBoolInt(payload.kv_allowed);
  const doResult = _toShadowBoolInt(payload.do_allowed);
  const match = payload.match ? 1 : 0;

  if (env?.DB) {
    try {
      await env.DB.prepare(
        `
          INSERT INTO shadow_comparisons (
            id,
            type,
            endpoint,
            shop_id,
            kv_result,
            do_result,
            match,
            created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `
      )
        .bind(
          id,
          payload.type,
          payload.endpoint || null,
          payload.shopId || null,
          kvResult,
          doResult,
          match,
          createdAt
        )
        .run();
      return;
    } catch {
      // Fall back to KV logging when DB log write is unavailable.
    }
  }

  if (env?.KV_ANALYTICS) {
    try {
      const key = `shadow-comparisons:${payload.type}:${createdAt}:${id}`;
      await env.KV_ANALYTICS.put(
        key,
        JSON.stringify({
          ...payload,
          id,
          kv_result: kvResult,
          do_result: doResult,
          match,
          created_at: createdAt,
        }),
        { expirationTtl: TTL.DAYS_30 }
      );
    } catch {
      // Shadow telemetry is non-blocking.
    }
  }
}

/** @param {*} kv @param {*} kvKey @param {*} maxRequests @param {*} windowSeconds */
async function _checkRateLimitLegacy(kv, kvKey, maxRequests, windowSeconds) {
  const stored = await kv.get(kvKey, 'json');
  const now = Date.now();

  if (!stored || now - stored.windowStart > windowSeconds * 1000) {
    await kv.put(kvKey, JSON.stringify({ count: 1, windowStart: now }), {
      expirationTtl: windowSeconds + 60,
    });
    return { allowed: true };
  }

  if (stored.count >= maxRequests) {
    const retryAfter = Math.ceil((stored.windowStart + windowSeconds * 1000 - now) / 1000);
    return { allowed: false, retryAfter };
  }

  stored.count++;
  await kv.put(kvKey, JSON.stringify(stored), {
    expirationTtl: windowSeconds + 60,
  });
  return { allowed: true };
}

/** @param {*} kv @param {*} kvKey @param {*} maxRequests @param {*} windowSeconds */
async function _checkRateLimitWithRetry(kv, kvKey, maxRequests, windowSeconds) {
  const now = Date.now();
  const ttl = windowSeconds + 60;

  for (let attempt = 0; attempt < 3; attempt++) {
    const stored = await kv.get(kvKey, 'json');

    if (!stored || now - stored.windowStart > windowSeconds * 1000) {
      const revision = `${now}:reset:${attempt}:${Math.random().toString(36).slice(2, 8)}`;
      const resetValue = { count: 1, windowStart: now, _rev: revision };
      await kv.put(kvKey, JSON.stringify(resetValue), { expirationTtl: ttl });

      const verify = await kv.get(kvKey, 'json');
      if (verify?._rev === revision) {
        return { allowed: true };
      }
      continue;
    }

    if ((stored.count || 0) >= maxRequests) {
      const retryAfter = Math.ceil((stored.windowStart + windowSeconds * 1000 - now) / 1000);
      return { allowed: false, retryAfter };
    }

    const revision = `${now}:inc:${attempt}:${Math.random().toString(36).slice(2, 8)}`;
    const nextValue = {
      ...stored,
      count: (stored.count || 0) + 1,
      _rev: revision,
    };

    await kv.put(kvKey, JSON.stringify(nextValue), { expirationTtl: ttl });
    const verify = await kv.get(kvKey, 'json');
    if (verify?._rev === revision) {
      return { allowed: true };
    }
  }

  return { allowed: false, retryAfter: 1, transient: true };
}

/**
 * @param {*} kv
 * @param {*} kvKey
 * @param {*} maxRequests
 * @param {*} windowSeconds
 * @param {*} retryModeEnabled
 * @param {*} failClosed
 */
async function _checkRateLimitKvPath(
  kv,
  kvKey,
  maxRequests,
  windowSeconds,
  retryModeEnabled,
  failClosed
) {
  try {
    const result = retryModeEnabled
      ? await _checkRateLimitWithRetry(kv, kvKey, maxRequests, windowSeconds)
      : await _checkRateLimitLegacy(kv, kvKey, maxRequests, windowSeconds);

    const transient = /** @type {*} */ (result).transient;
    if (transient && !failClosed) {
      return { allowed: true };
    }
    return result;
  } catch {
    return failClosed
      ? { allowed: false, retryAfter: Math.max(1, windowSeconds) }
      : { allowed: true };
  }
}

/**
 * KV-backed rate limiter for expensive operations (AI generation).
 * Returns { allowed: boolean, retryAfter?: number }.
 */
/** @param {*} env @param {*} key @param {*} maxRequests @param {*} windowSeconds */
export async function checkRateLimit(env, key, maxRequests, windowSeconds) {
  const kvKey = `ratelimit:${key}`;
  // Use dedicated KV_CACHE namespace for high-frequency rate-limit counters
  // (falls back to KV_ANALYTICS for backwards compatibility in tests)
  const kv = env.KV_CACHE || env.KV_ANALYTICS;
  const retryModeEnabled = _isEnabled(env.FF_RATE_LIMIT_RMW_RETRY);
  const failClosed = _isEnabled(env.FF_RATE_LIMIT_FAIL_CLOSED);
  const shadowOn = _isEnabled(env.FF_DO_RATE_LIMITER_SHADOW);
  const enforceOn = _isEnabled(env.FF_DO_RATE_LIMITER_ENFORCE);
  const canaryOn = _isEnabled(env.FF_DO_RATE_LIMITER_CANARY);
  const { endpoint, shopId } = deriveRateLimiterScope(key);
  const canaryShops = String(env.FF_DO_RATE_LIMITER_CANARY_SHOPS || '')
    .split(',')
    .map((shop) => shop.trim().toLowerCase())
    .filter(Boolean);
  const useEnforce =
    enforceOn || (canaryOn && canaryShops.includes(String(shopId || '').toLowerCase()));

  if (useEnforce) {
    try {
      return await callRateLimiterDO(env, endpoint, shopId, maxRequests, windowSeconds);
    } catch {
      return failClosed
        ? { allowed: false, retryAfter: Math.max(1, windowSeconds) }
        : { allowed: true };
    }
  }

  if (shadowOn) {
    const [kvResult, doResult] = await Promise.all([
      _checkRateLimitKvPath(kv, kvKey, maxRequests, windowSeconds, retryModeEnabled, failClosed),
      callRateLimiterDO(env, endpoint, shopId, maxRequests, windowSeconds).catch((err) => ({
        error: err.message,
      })),
    ]);

    const doAllowed =
      typeof /** @type {*} */ (doResult).allowed === 'boolean'
        ? /** @type {*} */ (doResult).allowed
        : null;
    await logShadowComparison(env, {
      type: 'rate_limiter_shadow',
      endpoint,
      shopId,
      kv_allowed: kvResult.allowed,
      do_allowed: doAllowed,
      match: doAllowed !== null && kvResult.allowed === doAllowed,
      timestamp: Date.now(),
    });

    return kvResult;
  }

  return _checkRateLimitKvPath(kv, kvKey, maxRequests, windowSeconds, retryModeEnabled, failClosed);
}

// ─── CORS ────────────────────────────────────────────────────────────────────

/** Allowed origins for CORS — only our own domains */
const _CORS_ALLOWED_ORIGINS = new Set([`https://${_BRAND_HOST}`, PLATFORM_DEFAULTS.appUrlFallback]);

/** @param {*} request */
export function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const workerOrigin = (() => {
    try {
      return new URL(request.url).origin;
    } catch {
      return '';
    }
  })();
  // Allow the request's own origin (same-origin) and known origins
  const allowed =
    origin &&
      (_CORS_ALLOWED_ORIGINS.has(origin) ||
        origin === workerOrigin ||
        origin === 'http://localhost:8787')
      ? origin
      : workerOrigin || PLATFORM_DEFAULTS.appUrlFallback;
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': String(TTL.CORS_MAX_AGE),
    Vary: 'Origin',
  };
}

/** Wrap any Response with CORS headers (clones to avoid immutable headers) */
/** @param {*} response @param {*} request */
export function withCors(response, request) {
  const merged = new Response(response.body, response);
  for (const [k, v] of Object.entries(corsHeaders(request))) {
    merged.headers.set(k, v);
  }
  return merged;
}

// ─── Response Helpers ────────────────────────────────────────────────────────

/** JSON error response with CORS */
/** @param {*} message @param {*} status @param {*} request */
export function jsonError(message, status, request) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(request) },
  });
}

// ─── Visual Test Mode ────────────────────────────────────────────────────────

/**
 * Build a TenantContext purely from a plain config object — no KV lookup.
 *
 * SECURITY: This function is only reachable when VISUAL_TEST_MODE is explicitly
 * set to the string "true". Verify this env var is absent from all production
 * wrangler config sections before deployment.
 *
 * The brand scatter guard rule still holds: callers must use resolveBrand()
 * on the returned context; they must NOT read config.branding.* directly.
 *
 * @param {string} tenantId  — Tenant identifier (arbitrary for test)
 * @param {*} config    — Full tenant config (branding, emailSender, domainControl, …)
 * @param {*} env       — Worker env bindings
 * @returns {TenantContext}
 */
export function buildTenantContextFromConfig(tenantId, config, env) {
  return new TenantContext({
    siteId: tenantId,
    domain: config?.domainControl?.appHostname || tenantId,
    displayName: tenantId,
    env,
    config,
    deployMode: getDeployMode(env),
  });
}
