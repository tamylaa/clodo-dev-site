/**
 * Authentication middleware for Shopify embedded app API requests.
 *
 * Embedded app frontend sends App Bridge session token as Bearer token.
 * This middleware verifies the JWT and extracts shop identity.
 */

import { verifySessionToken } from '../utils/crypto.mjs';
import { getSession } from './session.mjs';
import { errorResponse } from '../utils/response.mjs';
import { RATE_LIMIT } from '../config/constants.mjs';

/**
 * Authenticate an API request using App Bridge session token.
 * Returns { shop, session, tokenPayload } or null if invalid.
 *
 * @param {Request} request
 * @param {{ SHOPIFY_API_KEY: string, SHOPIFY_API_SECRET: string, KV_SESSIONS: KVNamespace }} env
 * @returns {Promise<{ shop: string, session: object, tokenPayload: object } | null>}
 */
export async function authenticateRequest(request, env) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;

  const token = authHeader.slice(7);
  if (!token) return null;

  try {
    const payload = await verifySessionToken(token, env.SHOPIFY_API_KEY, env.SHOPIFY_API_SECRET);
    if (!payload.shop) return null;

    // Verify the shop has a valid installation session
    const session = await getSession(payload.shop, env);
    if (!session) return null;

    return { shop: payload.shop, session, tokenPayload: payload };
  } catch (err) {
    console.warn('[middleware] Auth failed:', err.message);
    return null;
  }
}

/**
 * Higher-order handler that enforces authentication.
 * Wraps an API handler, injecting auth context or returning 401.
 *
 * Usage:
 *   const handler = requireAuth(async (request, env, ctx, auth) => { ... });
 *
 * @param {(request, env, ctx, auth) => Promise<Response>} handler
 * @returns {(request, env, ctx) => Promise<Response>}
 */
export function requireAuth(handler) {
  return async (request, env, ctx) => {
    const auth = await authenticateRequest(request, env);
    if (!auth) {
      return errorResponse('Unauthorized — invalid or missing session token', 401);
    }
    return handler(request, env, ctx, auth);
  };
}

/* ─── Rate limiting per shop ──────────────────────────────── */

const RATE_LIMIT_WINDOW = RATE_LIMIT.WINDOW_SECONDS;
const RATE_LIMIT_MAX     = RATE_LIMIT.MAX_REQUESTS;

/**
 * Simple KV-backed rate limiter per shop.
 * @param {string} shop
 * @param {{ KV_SESSIONS: KVNamespace }} env
 * @param {number} [maxRequests] — per-plan limit; falls back to global RATE_LIMIT_MAX
 * @returns {Promise<boolean>} true if the request is allowed
 */
export async function checkRateLimit(shop, env, maxRequests) {
  const limit = maxRequests || RATE_LIMIT_MAX;
  const key = `ratelimit:${shop}`;
  const raw = await env.KV_SESSIONS.get(key);

  const now = Math.floor(Date.now() / 1000);
  let data = raw ? JSON.parse(raw) : { count: 0, windowStart: now };

  // Reset window if expired
  if (now - data.windowStart > RATE_LIMIT_WINDOW) {
    data = { count: 0, windowStart: now };
  }

  data.count++;
  const allowed = data.count <= limit;

  // Write back with TTL slightly longer than window
  await env.KV_SESSIONS.put(key, JSON.stringify(data), {
    expirationTtl: RATE_LIMIT_WINDOW + 10,
  });

  return allowed;
}

/**
 * Combined auth + rate-limit middleware for API routes.
 * Loads billing context and applies per-plan apiRequestsPerMin limit.
 */
export function requireAuthWithRateLimit(handler) {
  return async (request, env, ctx) => {
    const auth = await authenticateRequest(request, env);
    if (!auth) {
      return errorResponse('Unauthorized', 401);
    }

    // Lazy-import to avoid circular dependency
    const { loadBillingContext } = await import('../billing/middleware.mjs');
    const billing = await loadBillingContext(auth, env);
    auth.billing = billing;

    const allowed = await checkRateLimit(auth.shop, env, billing.limits.apiRequestsPerMin);
    if (!allowed) {
      return errorResponse('Rate limit exceeded — upgrade your plan for higher limits', 429);
    }

    return handler(request, env, ctx, auth);
  };
}
