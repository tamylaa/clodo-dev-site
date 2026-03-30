/**
 * Share Token Manager — CRUD operations for share link tokens.
 *
 * Handles creation, retrieval, validation, revocation, and listing
 * of share tokens in KV. Each token grants scoped read (or collaborator)
 * access to a user's cockpit data.
 *
 * KV layout:
 *   share:{token}           → ShareRecord JSON
 *   shares-by-user:{email}  → string[] of tokens
 *   share-access:{token}    → AccessEntry[] (last N views)
 *
 * @module sharing/share-token-manager
 */

import {
  SHARE_KV_KEYS,
  SHARE_TOKEN_PREFIX,
  SHARE_TOKEN_BYTES,
  SHARE_STATUS,
  SHARE_TIER_LIMITS,
  VALID_SCOPES,
  VALID_ROLES,
  SHARE_ROLES,
  MAX_ACCESS_LOG_ENTRIES,
  SHARE_LABEL_MAX_LENGTH,
  SHARE_MAX_SCOPES,
} from './share-constants.mjs';

// ── Token Generation ──────────────────────────────────────────────────

/**
 * Generate a cryptographically random share token.
 * Format: vs_ + 32 hex chars (16 bytes of randomness).
 * @returns {string}
 */
export function generateShareToken() {
  const bytes = new Uint8Array(SHARE_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${SHARE_TOKEN_PREFIX}${hex}`;
}

function _isEnabled(value) {
  return value === true || value === 'true' || value === '1';
}

function _shareAccessEventPrefix(token) {
  return `share-access-event:${token}:`;
}

function _shareAccessEventKey(token, now) {
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${_shareAccessEventPrefix(token)}${now}:${suffix}`;
}

async function _hydrateAccessStatsFromEvents(kv, token, record) {
  const listing = await kv.list({ prefix: _shareAccessEventPrefix(token), limit: 1000 });
  const keys = listing?.keys || [];
  if (keys.length === 0) {
    return record;
  }

  let latestTs = 0;
  for (const key of keys) {
    const tsRaw = (key?.name || '').split(':')[2];
    const ts = Number.parseInt(tsRaw || '0', 10);
    if (Number.isFinite(ts) && ts > latestTs) {
      latestTs = ts;
    }
  }

  // Never reduce the counter from record state because KV list consistency is eventual.
  record.accessCount = Math.max(record.accessCount || 0, keys.length);
  if (latestTs > (record.lastAccessedAt || 0)) {
    record.lastAccessedAt = latestTs;
  }
  return record;
}

// ── Validation ────────────────────────────────────────────────────────

/**
 * Validate share creation input against tier limits and constraints.
 * Returns { valid: true } or { valid: false, error: string }.
 *
 * @param {object} input - { scopes, role, label, expirySec }
 * @param {string} tier - user's effective tier
 * @param {number} currentActiveCount - how many active shares user has
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateShareInput(input, tier, currentActiveCount) {
  const limits = SHARE_TIER_LIMITS[tier];
  if (!limits) {
    return { valid: false, error: `Unknown tier: ${tier}` };
  }

  // Check active share count
  if (currentActiveCount >= limits.maxActiveShares) {
    return {
      valid: false,
      error: `Share limit reached (${limits.maxActiveShares} for ${tier} tier). Revoke an existing share or upgrade.`,
    };
  }

  // Validate scopes
  const { scopes, role, label, expirySec } = input;
  if (!Array.isArray(scopes) || scopes.length === 0) {
    return { valid: false, error: 'At least one scope is required.' };
  }
  if (scopes.length > SHARE_MAX_SCOPES) {
    return { valid: false, error: `Maximum ${SHARE_MAX_SCOPES} scopes per share.` };
  }
  for (const scope of scopes) {
    // Allow action:{id} sub-scopes
    const baseScope = scope.includes(':') ? scope.split(':')[0] : scope;
    if (!VALID_SCOPES.includes(baseScope)) {
      return { valid: false, error: `Invalid scope: ${scope}` };
    }
    if (!limits.allowedScopes.includes(baseScope)) {
      return { valid: false, error: `Scope "${baseScope}" requires a higher tier.` };
    }
  }

  // Validate role
  if (!VALID_ROLES.includes(role)) {
    return { valid: false, error: `Invalid role: ${role}` };
  }
  if (!limits.allowedRoles.includes(role)) {
    return { valid: false, error: `Role "${role}" requires a higher tier.` };
  }

  // Validate label
  if (label && label.length > SHARE_LABEL_MAX_LENGTH) {
    return { valid: false, error: `Label must be ${SHARE_LABEL_MAX_LENGTH} characters or fewer.` };
  }

  // Validate expiry
  if (expirySec && expirySec > limits.maxExpirySec) {
    return { valid: false, error: 'Expiry duration exceeds your tier allowance.' };
  }

  return { valid: true };
}

// ── CRUD Operations ─────────────────────────────────────────────────────

/**
 * Create a share link and persist it in KV.
 *
 * @param {object} env - Worker env (KV_ANALYTICS binding)
 * @param {object} params
 * @param {string} params.owner     - Owner's email
 * @param {string} params.siteId    - Which site's data to share
 * @param {string} params.siteDomain - Human-readable site domain
 * @param {string[]} params.scopes  - e.g. ['pulse', 'action']
 * @param {string} params.role      - 'viewer' | 'collaborator' | 'contributor'
 * @param {string} [params.label]   - Human-readable label
 * @param {number} [params.expirySec] - TTL in seconds (default: 30 days)
 * @param {object} [params.brand]   - Brand override for white-label
 * @param {string} [params.tier]    - Owner's tier at creation time (for rendering-side enforcement)
 * @returns {Promise<{ token: string, record: object }>}
 */
export async function createShare(env, params) {
  const {
    owner,
    siteId,
    siteDomain,
    scopes,
    role = SHARE_ROLES.VIEWER,
    label = '',
    expirySec,
    brand = null,
    tier = 'free',
  } = params;

  const token = generateShareToken();
  const now = Date.now();
  const ttl = expirySec || 30 * 24 * 60 * 60; // default 30 days

  const record = {
    token,
    owner,
    siteId,
    siteDomain,
    scopes,
    role,
    label:
      label ||
      `Share ${new Date(now).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
    createdAt: now,
    expiresAt: now + ttl * 1000,
    accessCount: 0,
    lastAccessedAt: null,
    status: SHARE_STATUS.ACTIVE,
    brand,
    tier,
  };

  const kv = env.KV_ANALYTICS;

  // Store share record
  await kv.put(SHARE_KV_KEYS.token(token), JSON.stringify(record), { expirationTtl: ttl });

  // Update owner's share index
  const indexKey = SHARE_KV_KEYS.byOwner(owner);
  const existingIndex = (await kv.get(indexKey, 'json')) || [];
  existingIndex.push(token);
  await kv.put(indexKey, JSON.stringify(existingIndex));

  return { token, record };
}

/**
 * Retrieve and validate a share record by token.
 * Returns null if token doesn't exist, is expired, or is revoked.
 *
 * @param {object} env
 * @param {string} token
 * @returns {Promise<object|null>} ShareRecord or null
 */
export async function getShare(env, token) {
  if (!token || !token.startsWith(SHARE_TOKEN_PREFIX)) {
    return null;
  }

  const raw = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
  if (!raw) {
    return null;
  }

  if (_isEnabled(env.FF_SHARE_ACCESS_APPEND_ONLY)) {
    await _hydrateAccessStatsFromEvents(env.KV_ANALYTICS, token, raw);
  }

  // Check expiry (belt-and-suspenders — KV TTL should handle this too)
  if (raw.expiresAt && raw.expiresAt < Date.now()) {
    return null;
  }

  // Check status
  if (raw.status === SHARE_STATUS.REVOKED) {
    return null;
  }
  if (raw.status === SHARE_STATUS.PAUSED) {
    return null;
  }

  return raw;
}

/**
 * Record an access event on a share link.
 * Updates access count and appends to the access log.
 * Non-blocking — caller should use waitUntil().
 *
 * @param {object} env
 * @param {string} token
 * @param {object} accessInfo - { ip, userAgent, referer }
 */
export async function recordShareAccess(env, token, accessInfo = {}) {
  const kv = env.KV_ANALYTICS;
  const raw = await kv.get(SHARE_KV_KEYS.token(token), 'json');
  if (!raw) {
    return;
  }

  const appendOnlyMode = _isEnabled(env.FF_SHARE_ACCESS_APPEND_ONLY);
  const now = Date.now();

  if (appendOnlyMode) {
    const remainingTtl = Math.max(60, Math.floor((raw.expiresAt - now) / 1000));
    await kv.put(
      _shareAccessEventKey(token, now),
      JSON.stringify({
        at: now,
        ip: accessInfo.ip || 'unknown',
        ua: (accessInfo.userAgent || '').slice(0, 100),
      }),
      { expirationTtl: remainingTtl }
    );

    await _hydrateAccessStatsFromEvents(kv, token, raw);
    await kv.put(SHARE_KV_KEYS.token(token), JSON.stringify(raw), { expirationTtl: remainingTtl });
    return;
  }

  // Update access count on the record
  raw.accessCount = (raw.accessCount || 0) + 1;
  raw.lastAccessedAt = now;

  // Re-store with remaining TTL
  const remainingTtl = Math.max(60, Math.floor((raw.expiresAt - now) / 1000));
  await kv.put(SHARE_KV_KEYS.token(token), JSON.stringify(raw), { expirationTtl: remainingTtl });

  // Append to access log (capped)
  const logKey = SHARE_KV_KEYS.accessLog(token);
  const log = (await kv.get(logKey, 'json')) || [];
  log.push({
    at: Date.now(),
    ip: accessInfo.ip || 'unknown',
    ua: (accessInfo.userAgent || '').slice(0, 100),
  });
  // Keep only last N entries
  const trimmed = log.slice(-MAX_ACCESS_LOG_ENTRIES);
  await kv.put(logKey, JSON.stringify(trimmed), { expirationTtl: remainingTtl });
}

/**
 * List all shares owned by a user.
 * Includes expired/revoked for management UI.
 *
 * @param {object} env
 * @param {string} ownerEmail
 * @returns {Promise<object[]>} Array of ShareRecords
 */
export async function listShares(env, ownerEmail) {
  const kv = env.KV_ANALYTICS;
  const indexKey = SHARE_KV_KEYS.byOwner(ownerEmail);
  const tokens = (await kv.get(indexKey, 'json')) || [];
  const appendOnlyMode = _isEnabled(env.FF_SHARE_ACCESS_APPEND_ONLY);

  const results = [];
  const validTokens = [];

  for (const token of tokens) {
    const record = await kv.get(SHARE_KV_KEYS.token(token), 'json');
    if (record) {
      if (appendOnlyMode) {
        await _hydrateAccessStatsFromEvents(kv, token, record);
      }
      // Mark expired records
      if (
        record.expiresAt &&
        record.expiresAt < Date.now() &&
        record.status === SHARE_STATUS.ACTIVE
      ) {
        record.status = SHARE_STATUS.EXPIRED;
      }
      results.push(record);
      validTokens.push(token);
    }
    // If KV returned null, the token's TTL expired — skip it
  }

  // Cleanup: if any tokens were pruned by KV TTL, update the index
  if (validTokens.length !== tokens.length) {
    await kv.put(indexKey, JSON.stringify(validTokens));
  }

  return results;
}

/**
 * Count active (non-revoked, non-expired) shares for a user.
 *
 * @param {object} env
 * @param {string} ownerEmail
 * @returns {Promise<number>}
 */
export async function countActiveShares(env, ownerEmail) {
  const shares = await listShares(env, ownerEmail);
  return shares.filter((s) => s.status === SHARE_STATUS.ACTIVE).length;
}

/**
 * Revoke a share link. Sets status to 'revoked' and deletes from KV
 * (so the token stops working immediately, not just on next TTL cycle).
 *
 * @param {object} env
 * @param {string} token
 * @param {string} ownerEmail - must match the share's owner
 * @returns {Promise<boolean>} true if revoked, false if not found or unauthorized
 */
export async function revokeShare(env, token, ownerEmail) {
  const kv = env.KV_ANALYTICS;
  const record = await kv.get(SHARE_KV_KEYS.token(token), 'json');
  const appendOnlyMode = _isEnabled(env.FF_SHARE_ACCESS_APPEND_ONLY);

  if (!record) {
    return false;
  }
  if (record.owner !== ownerEmail) {
    return false;
  }

  // Delete the token entirely (immediate revocation)
  await kv.delete(SHARE_KV_KEYS.token(token));
  await kv.delete(SHARE_KV_KEYS.accessLog(token));

  if (appendOnlyMode) {
    const listing = await kv.list({ prefix: _shareAccessEventPrefix(token), limit: 1000 });
    const keys = listing?.keys || [];
    for (const key of keys) {
      await kv.delete(key.name);
    }
  }

  // Remove from owner's index
  const indexKey = SHARE_KV_KEYS.byOwner(ownerEmail);
  const tokens = (await kv.get(indexKey, 'json')) || [];
  const filtered = tokens.filter((t) => t !== token);
  await kv.put(indexKey, JSON.stringify(filtered));

  return true;
}

/**
 * Pause or unpause a share link.
 *
 * @param {object} env
 * @param {string} token
 * @param {string} ownerEmail
 * @param {boolean} paused - true to pause, false to resume
 * @returns {Promise<boolean>}
 */
export async function toggleSharePause(env, token, ownerEmail, paused) {
  const kv = env.KV_ANALYTICS;
  const record = await kv.get(SHARE_KV_KEYS.token(token), 'json');

  if (!record) {
    return false;
  }
  if (record.owner !== ownerEmail) {
    return false;
  }
  if (record.status === SHARE_STATUS.REVOKED) {
    return false;
  }

  record.status = paused ? SHARE_STATUS.PAUSED : SHARE_STATUS.ACTIVE;

  const remainingTtl = Math.max(60, Math.floor((record.expiresAt - Date.now()) / 1000));
  await kv.put(SHARE_KV_KEYS.token(token), JSON.stringify(record), { expirationTtl: remainingTtl });

  return true;
}

/**
 * Check if a role permits a specific capability.
 *
 * @param {string} role - 'viewer' | 'collaborator' | 'contributor'
 * @param {string} capability - 'view' | 'mark_done' | 'add_notes' | 'trigger_crawl' | 'use_ai'
 * @returns {boolean}
 */
export function roleAllows(role, capability) {
  const CAPABILITIES = {
    viewer: ['view'],
    collaborator: ['view', 'mark_done', 'add_notes'],
    contributor: ['view', 'mark_done', 'add_notes', 'trigger_crawl', 'use_ai'],
  };
  return (CAPABILITIES[role] || []).includes(capability);
}
