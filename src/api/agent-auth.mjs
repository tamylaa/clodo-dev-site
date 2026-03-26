/**
 * Agent API Authentication Middleware
 *
 * Provides Bearer token authentication for the versioned Agent API (/api/v1/*).
 * Resolves the authenticated user email from bearer token, session cookie, or
 * service binding header, then attaches it to the request context.
 *
 * Agent consumers authenticate via:
 *   Authorization: Bearer <api-key>
 *
 * Humans (dashboard) can also access v1 routes via their session cookie.
 *
 * @module api/agent-auth
 */

import { getSessionUser } from '../workers/session.mjs';
import { apiUnauthorized, apiRateLimited } from '../utils/api-envelope.mjs';
import { checkRateLimit, verifyAdminToken, verifyInternalSecret } from '../workers/middleware.mjs';

/** KV key prefix for API keys → email mapping */
const API_KEY_PREFIX = 'apikey:';

/** Per-key rate-limit: requests per window */
const AGENT_RATE_LIMIT = { maxRequests: 120, windowSeconds: 60 };

/**
 * Resolve the authenticated user email from a request.
 * Checks (in order): Bearer API key, session cookie, service-binding admin.
 *
 * @param {Request} request
 * @param {object} env
 * @returns {Promise<{email: string|null, authMethod: string}>}
 */
export async function resolveAgentIdentity(request, env) {
  // 1. Bearer token (agent API key)
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    // Admin token — full access (timing-safe + rollover-aware)
    if (verifyAdminToken(auth, env)) {
      return { email: '__admin__', authMethod: 'admin_token' };
    }
    // User API key — lookup in KV
    if (token && env.KV_ANALYTICS) {
      const email = await env.KV_ANALYTICS.get(`${API_KEY_PREFIX}${token}`);
      if (email) {
        return { email, authMethod: 'api_key' };
      }
    }
  }

  // 2. Session cookie (dashboard user)
  const sessionUser = await getSessionUser(request, env);
  if (sessionUser) {
    return { email: sessionUser.email, authMethod: 'session' };
  }

  // 3. Service binding (internal) — require explicit shared secret.
  // Never trust hostname heuristics alone; an attacker on a non-.dev domain
  // could bypass auth. This aligns with isServiceBindingOrAdmin() in middleware.
  if (env.INTERNAL_SECRET) {
    const internal = request.headers.get('X-Internal-Secret');
    if (internal && verifyInternalSecret(internal, env)) {
      return { email: '__service__', authMethod: 'service_binding' };
    }
  }

  return { email: null, authMethod: 'none' };
}

/**
 * Hono-compatible middleware for Agent API v1 routes.
 * Authenticates the request and rate-limits per identity.
 *
 * Sets:
 *   c.set('agentEmail', email)
 *   c.set('authMethod', method)
 *
 * @returns {Function} Hono middleware
 */
export function agentAuthMiddleware() {
  return async (c, next) => {
    const { email, authMethod } = await resolveAgentIdentity(c.req.raw, c.env);

    if (!email) {
      return apiUnauthorized(
        'Authentication required — provide Bearer token or sign in via session',
        c.req.raw,
      );
    }

    // Rate limit per identity (skip for admin & service bindings)
    if (email !== '__admin__' && email !== '__service__' && c.env.KV_ANALYTICS) {
      const rl = await checkRateLimit(
        c.env,
        `rl:agent:${email}`,
        AGENT_RATE_LIMIT.maxRequests,
        AGENT_RATE_LIMIT.windowSeconds,
      );
      if (!rl.allowed) {
        return apiRateLimited(rl.retryAfter || AGENT_RATE_LIMIT.windowSeconds, c.req.raw);
      }
    }

    c.set('agentEmail', email);
    c.set('authMethod', authMethod);
    await next();
  };
}

/**
 * Generate a new API key for a user.
 * Stores bi-directional mapping: apikey:<key> → email, user:<email>:apikey → key.
 *
 * @param {object} env
 * @param {string} email
 * @returns {Promise<string>} The generated API key
 */
export async function generateAPIKey(env, email) {
  // Generate a URL-safe random key
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const key = 'vk_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  // Revoke old key if exists (check both hashed and legacy plaintext keys)
  const { hashKVKey } = await import('../shared/pii-safe.mjs');
  const hashedUserKey = await hashKVKey('user:apikey', email);
  const oldKey = await env.KV_ANALYTICS.get(hashedUserKey) || await env.KV_ANALYTICS.get(`user:${email}:apikey`);
  if (oldKey) {
    await env.KV_ANALYTICS.delete(`${API_KEY_PREFIX}${oldKey}`);
    // Clean up legacy key if it existed
    await env.KV_ANALYTICS.delete(`user:${email}:apikey`).catch(() => { });
  }

  // Store bi-directional mapping (hashed email in keys for PII safety)
  await env.KV_ANALYTICS.put(`${API_KEY_PREFIX}${key}`, email);
  await env.KV_ANALYTICS.put(hashedUserKey, key);

  return key;
}
