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
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'agent-auth' });


/** KV key prefix for API keys → email mapping */
const API_KEY_PREFIX = 'apikey:';

/** Per-key rate-limit: requests per window */
const AGENT_RATE_LIMIT = { maxRequests: 120, windowSeconds: 60 };

/** Default API key lifetime (90 days). */
const AGENT_KEY_DEFAULT_TTL_DAYS = 90;
const SECONDS_PER_DAY = 24 * 60 * 60;

// Migration-window behavior: keep flag-backed paths ON unless explicitly disabled.
function _isEnabledDefaultOn(value) {
  return value !== false && value !== 'false' && value !== '0';
}

function _isKvFallbackEnabled(value) {
  return _isEnabledDefaultOn(value);
}

function _ttlSecondsFromOptions(options = {}) {
  const ttlDays = Number(options.ttlDays);
  if (Number.isFinite(ttlDays) && ttlDays > 0) {
    return Math.floor(ttlDays) * SECONDS_PER_DAY;
  }
  return AGENT_KEY_DEFAULT_TTL_DAYS * SECONDS_PER_DAY;
}

function _toIso(epochSeconds) {
  const seconds = Number(epochSeconds);
  if (!Number.isFinite(seconds)) {
    return null;
  }
  return new Date(seconds * 1000).toISOString();
}

function _parseMetadata(metadata) {
  if (!metadata) {
    return null;
  }
  if (typeof metadata === 'object') {
    return metadata;
  }
  if (typeof metadata === 'string') {
    try {
      return JSON.parse(metadata);
    } catch {
      return null;
    }
  }
  return null;
}

async function _resolveLegacyKvKey(token, env, { logLegacyUsage = false, keyHash = null } = {}) {
  if (!env?.KV_ANALYTICS || !token) {
    return null;
  }

  const email = await env.KV_ANALYTICS.get(`${API_KEY_PREFIX}${token}`);
  if (!email) {
    return null;
  }

  if (logLegacyUsage) {
    // Preserve object-shaped warning payload for legacy contract tests and log consumers.
    console.warn({
      event: 'legacy_key_used',
      keyHash,
    });
  }

  return email;
}

async function _hashApiKey(token) {
  const encoded = new TextEncoder().encode(String(token || ''));
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function _keyFailureResponse(reason, request, details = {}) {
  const payload = { error: reason };

  if (reason === 'KEY_EXPIRED') {
    payload.expiredAt = _toIso(details.expiredAt);
    payload.hint = 'rotate via POST /api/v1/auth/keys/rotate';
  }

  if (reason === 'KEY_REVOKED') {
    payload.revokedAt = _toIso(details.revokedAt);
  }

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  const origin = request?.headers?.get('Origin');
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-API-Key';
  }

  return new Response(JSON.stringify(payload), {
    status: 401,
    headers,
  });
}

/**
 * Resolve an API key against D1 (preferred) and KV (migration fallback).
 *
 * @param {string} token
 * @param {object} env
 * @returns {Promise<{valid: boolean, reason?: string, expiredAt?: number, revokedAt?: number, email?: string, keyId?: string, metadata?: object|null, source?: string, keyHash?: string}>}
 */
export async function resolveAgentKey(token, env) {
  if (!token) {
    return { valid: false, reason: 'KEY_NOT_FOUND' };
  }

  const keyHash = await _hashApiKey(token);
  const d1ReadEnabled = _isEnabledDefaultOn(env?.FF_AGENT_KEYS_D1_READ);

  // FF_AGENT_KEYS_D1_READ=OFF keeps legacy KV-only behavior.
  if (!d1ReadEnabled || !env?.DB) {
    if (!d1ReadEnabled && !_isKvFallbackEnabled(env?.FF_AGENT_KEYS_KV_FALLBACK)) {
      return { valid: false, reason: 'AUTH_DISABLED', hint: 'Both D1 and KV auth paths are disabled', source: 'disabled', keyHash };
    }
    const email = await _resolveLegacyKvKey(token, env);
    if (email) {
      return { valid: true, email, source: 'kv_legacy', keyHash };
    }
    return { valid: false, reason: 'KEY_NOT_FOUND', source: 'kv_legacy', keyHash };
  }

  const row = await env.DB
    .prepare('SELECT id, user_email, expires_at, last_used_at, revoked_at, metadata FROM agent_api_keys WHERE key_hash = ? LIMIT 1')
    .bind(keyHash)
    .first();

  if (row) {
    const now = Math.floor(Date.now() / 1000);

    if (row.revoked_at != null) {
      return {
        valid: false,
        reason: 'KEY_REVOKED',
        revokedAt: Number(row.revoked_at),
        keyId: row.id,
        source: 'd1',
        keyHash,
      };
    }

    const expiresAt = Number(row.expires_at);
    if (Number.isFinite(expiresAt) && expiresAt <= now) {
      return {
        valid: false,
        reason: 'KEY_EXPIRED',
        expiredAt: expiresAt,
        keyId: row.id,
        source: 'd1',
        keyHash,
      };
    }

    try {
      await env.DB
        .prepare('UPDATE agent_api_keys SET last_used_at = ? WHERE id = ?')
        .bind(now, row.id)
        .run();
    } catch {
      // last_used_at tracking should never block auth decisions.
    }

    return {
      valid: true,
      email: row.user_email,
      keyId: row.id,
      metadata: _parseMetadata(row.metadata),
      source: 'd1',
      keyHash,
    };
  }

  if (_isKvFallbackEnabled(env?.FF_AGENT_KEYS_KV_FALLBACK)) {
    const email = await _resolveLegacyKvKey(token, env, { logLegacyUsage: true, keyHash });
    if (email) {
      return { valid: true, email, source: 'kv_legacy', keyHash };
    }
  }

  return { valid: false, reason: 'KEY_NOT_FOUND', source: 'd1', keyHash };
}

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

    if (token) {
      const keyResolution = await resolveAgentKey(token, env);
      if (keyResolution.valid) {
        return {
          email: keyResolution.email,
          authMethod: 'api_key',
          keyResolution,
        };
      }

      return {
        email: null,
        authMethod: 'none',
        keyResolution,
      };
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
 *   c.set('keyResolution', keyResolution | null)
 *
 * @returns {Function} Hono middleware
 */
export function agentAuthMiddleware() {
  return async (c, next) => {
    const { email, authMethod, keyResolution } = await resolveAgentIdentity(c.req.raw, c.env);

    if (!email) {
      if (keyResolution?.reason) {
        return _keyFailureResponse(keyResolution.reason, c.req.raw, {
          expiredAt: keyResolution.expiredAt,
          revokedAt: keyResolution.revokedAt,
        });
      }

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
    c.set('keyResolution', keyResolution || null);
    await next();
  };
}

/**
 * Generate a new API key for a user.
 *
 * FF_AGENT_KEYS_D1_READ=ON: write key record to D1 and dual-write KV during migration.
 * FF_AGENT_KEYS_D1_READ=OFF: legacy KV-only write path.
 *
 * @param {string} userEmail
 * @param {object} env
 * @param {object} [options]
 * @param {number} [options.ttlDays]
 * @param {object} [options.metadata]
 * @returns {Promise<{key: string, keyId: string, expiresAt: number}>}
 */
export async function generateAgentKey(userEmail, env, options = {}) {
  // Generate a URL-safe random key
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const key = 'vk_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const now = Math.floor(Date.now() / 1000);
  const ttlSeconds = _ttlSecondsFromOptions(options);
  const expiresAt = now + ttlSeconds;
  const keyHash = await _hashApiKey(key);
  const keyId = `ak_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const d1ReadEnabled = _isEnabledDefaultOn(env?.FF_AGENT_KEYS_D1_READ);
  const kvFallbackEnabled = _isKvFallbackEnabled(env?.FF_AGENT_KEYS_KV_FALLBACK);
  const d1WriteEnabled = Boolean(d1ReadEnabled && env?.DB);

  if (d1WriteEnabled) {
    let rotatedFrom = null;

    const activeKey = await env.DB
      .prepare('SELECT id FROM agent_api_keys WHERE user_email = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1')
      .bind(userEmail)
      .first();

    if (activeKey?.id) {
      rotatedFrom = activeKey.id;
    }

    // Fail-safe order:
    // 1) Insert new key first.
    // 2) Revoke previous active key only after insert succeeds.
    // This prevents lockout when rotate fails mid-flight.
    await env.DB
      .prepare('INSERT INTO agent_api_keys (id, user_email, key_hash, created_at, expires_at, last_used_at, revoked_at, rotated_from, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(
        keyId,
        userEmail,
        keyHash,
        now,
        expiresAt,
        null,
        null,
        rotatedFrom,
        options.metadata ? JSON.stringify(options.metadata) : null,
      )
      .run();

    if (activeKey?.id) {
      try {
        await env.DB
          .prepare('UPDATE agent_api_keys SET revoked_at = ? WHERE id = ?')
          .bind(now, activeKey.id)
          .run();
      } catch (err) {
        // Compensation: revoke the newly inserted key to avoid dual-active state.
        await env.DB
          .prepare('UPDATE agent_api_keys SET revoked_at = ? WHERE id = ?')
          .bind(now, keyId)
          .run()
          .catch(() => { });
        throw err;
      }
    }
  }

  // Keep KV path during migration window (or legacy mode when D1 read is OFF).
  if (env?.KV_ANALYTICS && (!d1ReadEnabled || kvFallbackEnabled)) {
    const syncLegacyKv = async () => {
      // Revoke old key if exists (check both hashed and legacy plaintext keys)
      const { hashKVKey } = await import('../shared/pii-safe.mjs');
      const hashedUserKey = await hashKVKey('user:apikey', userEmail);
      const oldKey = await env.KV_ANALYTICS.get(hashedUserKey) || await env.KV_ANALYTICS.get(`user:${userEmail}:apikey`);
      if (oldKey) {
        await env.KV_ANALYTICS.delete(`${API_KEY_PREFIX}${oldKey}`);
        // Clean up legacy key if it existed
        await env.KV_ANALYTICS.delete(`user:${userEmail}:apikey`).catch(() => { });
      }

      // Store bi-directional mapping (hashed email in keys for PII safety)
      await env.KV_ANALYTICS.put(`${API_KEY_PREFIX}${key}`, userEmail);
      await env.KV_ANALYTICS.put(hashedUserKey, key);
    };

    if (d1WriteEnabled) {
      // D1 is source of truth; treat KV sync as best-effort during migration to avoid lockouts.
      try {
        await syncLegacyKv();
      } catch (err) {
        logger.warn('[AgentAuth] KV dual-write failed after D1 key write', {
          event: 'kv_dual_write_failed',
          message: err?.message || 'unknown_error',
        });
      }
    } else {
      await syncLegacyKv();
    }
  }

  return { key, keyId, expiresAt };
}

/**
 * Backward-compatible alias used by existing callers/tests.
 *
 * @param {object} env
 * @param {string} email
 * @param {object} [options]
 * @returns {Promise<string>}
 */
export async function generateAPIKey(env, email, options = {}) {
  const result = await generateAgentKey(email, env, options);
  return result.key;
}
