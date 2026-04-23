/**
 * Session Management — Per-user cookie-based sessions for /my cockpit.
 *
 * Solves: OAuth tokens were stored per-siteId (hostname-scoped), meaning
 * ALL users of visibility.clodo.dev shared one token. User B would see
 * User A's data because the KV key was the same.
 *
 * Fix: Each user gets a session cookie (`__session`) pointing to their email.
 * Token storage is scoped by `user:{email}` instead of the hostname-derived siteId.
 *
 * KV layout:
 *   session:{sessionId}  → { email, connectedAt }   (30-day TTL)
 *
 * Cookie:
 *   __session={sessionId}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000
 */

import { TTL } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { resolveSessionCookiePolicy } from '../config/auth-identity.mjs';
import { recordTenantUsageEvent, USAGE_EVENT_TYPE } from '../config/billing-reseller.mjs';
import { encryptPII, decryptPII } from '../shared/pii-safe.mjs';

const SESSION_TTL = TTL.SESSION; // 30 days in seconds
const COOKIE_NAME = '__session';
const REMEMBER_COOKIE = '__remember';
const REMEMBER_TTL = TTL.REMEMBER_ME; // 90 days
const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'session' });

function formatSameSite(value = 'lax') {
  const normalized = String(value || 'lax')
    .trim()
    .toLowerCase();
  if (normalized === 'strict') {
    return 'Strict';
  }
  if (normalized === 'none') {
    return 'None';
  }
  return 'Lax';
}

function normalizeRoleIds(roleIds = []) {
  if (!Array.isArray(roleIds)) {
    return [];
  }

  const seen = new Set();
  const normalized = [];
  for (const roleId of roleIds) {
    const value = String(roleId || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9:_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    normalized.push(value);
  }

  return normalized;
}

function buildCookieHeader(name, value, { maxAge, request, authIdentity } = {}) {
  const policy = resolveSessionCookiePolicy(request, authIdentity || {});
  return [
    `${name}=${value}`,
    'HttpOnly',
    policy.secure ? 'Secure' : '',
    `SameSite=${formatSameSite(policy.sameSite)}`,
    policy.domain ? `Domain=${policy.domain}` : '',
    'Path=/',
    `Max-Age=${maxAge}`,
  ]
    .filter(Boolean)
    .join('; ');
}

async function writeAuthAuditEvent(env, siteId, event = {}) {
  if (!env?.KV_ANALYTICS || !siteId) {
    return;
  }

  try {
    const { OAuthAuditLogger } = await import('../oauth/audit-logger.mjs');
    const audit = new OAuthAuditLogger(env, siteId);
    await audit.log({
      provider: 'session',
      metadata: {
        subsystem: 'session',
        ...(event.metadata || {}),
      },
      ...event,
    });
  } catch {
    // Audit logging must never block auth/session flows.
  }
}

// ─── Read ────────────────────────────────────────────────────────────────────

/**
 * Extract session email from request cookie.
 * @param {Request} request
 * @param {Object} env — Worker env (needs KV_ANALYTICS or KV_SESSIONS)
 * @returns {Promise<{email: string, sessionId: string} | null>}
 */
export async function getSessionUser(request, env) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(new RegExp(`${COOKIE_NAME}=([^;\\s]+)`));
  if (!match) {
    return null;
  }

  const sessionId = match[1];
  const kv = env.KV_SESSIONS || env.KV_ANALYTICS;

  try {
    // Use 'json' format to auto-parse JSON from KV
    const data = await kv.get(`session:${sessionId}`, 'json');

    // Validate structure
    if (!data || typeof data !== 'object') {
      return null;
    }
    if (!data.email || typeof data.email !== 'string') {
      return null;
    }

    const response = { email: data.email, sessionId };
    if (Array.isArray(data.roleIds) && data.roleIds.length > 0) {
      response.roleIds = normalizeRoleIds(data.roleIds);
    }
    if (typeof data.displayName === 'string' && data.displayName.trim()) {
      response.name = data.displayName.trim().slice(0, 120);
    }
    if (typeof data.authMethod === 'string' && data.authMethod.trim()) {
      response.authMethod = data.authMethod.trim().toLowerCase();
    }

    return response;
  } catch (err) {
    // JSON parse error or other KV error — corrupted session data
    logger.warn('session_load_failed', {
      message: err?.message || 'session lookup failed',
    });
    return null;
  }
}

// ─── Write ───────────────────────────────────────────────────────────────────

/**
 * Create a new session and return the Set-Cookie header value.
 * @param {Object} env
 * @param {string} email — Authenticated user's email
 * @param {Request} [request] — For extracting origin (secure flag)
 * @returns {Promise<{sessionId: string, cookieHeader: string}>}
 */
export async function createSession(env, email, request, options = {}) {
  // Validate email before storing to prevent corrupted session data
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    throw new Error(
      `Invalid email for session: ${typeof email === 'string' ? email : typeof email}`
    );
  }

  const sessionId = crypto.randomUUID();
  const kv = env.KV_SESSIONS || env.KV_ANALYTICS;

  const roleIds = normalizeRoleIds(options?.roleIds || []);
  const authClaims =
    options?.authClaims && typeof options.authClaims === 'object'
      ? {
          subject: String(options.authClaims.subject || '').slice(0, 200),
          issuer: String(options.authClaims.issuer || '').slice(0, 200),
        }
      : null;

  // Prepare session data object
  const sessionData = {
    email,
    connectedAt: Date.now(),
    roleIds,
    displayName:
      typeof options?.displayName === 'string' && options.displayName.trim()
        ? options.displayName.trim().slice(0, 120)
        : undefined,
    authMethod:
      typeof options?.authMethod === 'string' && options.authMethod.trim()
        ? options.authMethod.trim().toLowerCase().slice(0, 40)
        : undefined,
    authClaims,
  };
  const jsonStr = JSON.stringify(sessionData);

  // Sanity check: verify JSON is valid before storing
  try {
    JSON.parse(jsonStr);
  } catch (err) {
    throw new Error(`Failed to serialize session data: ${err.message}`);
  }

  await kv.put(`session:${sessionId}`, jsonStr, { expirationTtl: SESSION_TTL });

  const cookieHeader = buildCookieHeader(COOKIE_NAME, sessionId, {
    maxAge: SESSION_TTL,
    request,
    authIdentity: options?.authIdentity,
  });

  await writeAuthAuditEvent(env, options?.siteId, {
    action: 'session_created',
    userId: email,
    details: {
      cookieDomain: options?.authIdentity?.sessionCookieDomain || 'host_only',
      sameSite: formatSameSite(options?.authIdentity?.sessionCookieSameSite || 'lax').toLowerCase(),
      roleIds,
    },
  });

  if (options?.siteId) {
    await recordTenantUsageEvent(env, options.siteId, {
      type: USAGE_EVENT_TYPE.SEAT_ACTIVE,
      quantity: 1,
      meta: {
        authMethod: sessionData.authMethod || 'session',
      },
    }).catch(() => {
      // Non-fatal: session creation should not fail if metering write fails.
    });
  }

  return { sessionId, cookieHeader };
}

// ─── Delete ──────────────────────────────────────────────────────────────────

/**
 * Destroy session (logout). Returns Set-Cookie header to clear the cookie.
 * @param {Request} request
 * @param {Object} env
 * @returns {Promise<string>} — Set-Cookie header value that expires the cookie
 */
export async function destroySession(request, env, options = {}) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(new RegExp(`${COOKIE_NAME}=([^;\\s]+)`));
  let sessionEmail = 'unknown';

  if (match) {
    const kv = env.KV_SESSIONS || env.KV_ANALYTICS;
    try {
      const data = await kv.get(`session:${match[1]}`, 'json');
      sessionEmail = data?.email || 'unknown';
      await kv.delete(`session:${match[1]}`);
    } catch {
      /* ignore */
    }
  }

  await writeAuthAuditEvent(env, options?.siteId, {
    action: 'session_destroyed',
    userId: sessionEmail,
    details: { reason: 'logout' },
  });

  return buildCookieHeader(COOKIE_NAME, 'deleted', {
    maxAge: 0,
    request,
    authIdentity: options?.authIdentity,
  });
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Build a user-scoped siteId for TokenManager.
 * This ensures each user's OAuth tokens are stored in their own KV namespace.
 * @param {string} email
 * @returns {string} — e.g. 'user:jane@example.com'
 */
export function userSiteId(email) {
  return `user:${email}`;
}

// ─── Remember-Me Cookie ──────────────────────────────────────────────────────

/**
 * Create a "remember me" cookie that persists across logout.
 * Stores a UUID mapped to the email in KV, NOT a session.
 *
 * @param {Object} env — Worker env
 * @param {string} email
 * @param {Request} [request]
 * @returns {Promise<string>} — Set-Cookie header value
 */
export async function createRememberCookie(env, email, request, options = {}) {
  const rememberId = crypto.randomUUID();
  const kv = env.KV_SESSIONS || env.KV_ANALYTICS;

  await kv.put(`remember:${rememberId}`, await encryptPII(email, env.ENCRYPTION_KEY), {
    expirationTtl: REMEMBER_TTL,
  });

  await writeAuthAuditEvent(env, options?.siteId, {
    action: 'remember_cookie_issued',
    userId: email,
    details: {
      cookieDomain: options?.authIdentity?.sessionCookieDomain || 'host_only',
    },
  });

  return buildCookieHeader(REMEMBER_COOKIE, rememberId, {
    maxAge: REMEMBER_TTL,
    request,
    authIdentity: options?.authIdentity,
  });
}

/**
 * Read the remember-me cookie. Returns the email or null.
 * @param {Request} request
 * @param {Object} env — Worker env
 * @returns {Promise<string|null>} — The remembered email address
 */
export async function getRememberedEmail(request, env) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(new RegExp(`${REMEMBER_COOKIE}=([^;\\s]+)`));
  if (!match) {
    return null;
  }

  const rememberId = match[1];
  const kv = env.KV_SESSIONS || env.KV_ANALYTICS;

  try {
    const stored = await kv.get(`remember:${rememberId}`);
    const email = stored ? await decryptPII(stored, env.ENCRYPTION_KEY) : null;
    return email || null;
  } catch {
    return null;
  }
}

/**
 * Clear the remember-me cookie. Used when the user explicitly disconnects.
 * @param {Request} request
 * @param {Object} env
 * @returns {Promise<string>} — Set-Cookie header value
 */
export async function clearRememberCookie(request, env, options = {}) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(new RegExp(`${REMEMBER_COOKIE}=([^;\\s]+)`));

  if (match) {
    const kv = env.KV_SESSIONS || env.KV_ANALYTICS;
    try {
      await kv.delete(`remember:${match[1]}`);
    } catch {
      /* ignore */
    }
  }

  await writeAuthAuditEvent(env, options?.siteId, {
    action: 'remember_cookie_cleared',
    details: { reason: 'forget_me' },
  });

  return buildCookieHeader(REMEMBER_COOKIE, 'deleted', {
    maxAge: 0,
    request,
    authIdentity: options?.authIdentity,
  });
}
