/**
 * Agent API — Versioned Routes (v1)
 *
 * All routes under /api/v1/* use the consistent apiEnvelope response format
 * and require Bearer token authentication.
 *
 * Response shape (always):
 *   { ok: boolean, data: T|null, error: string|null, meta: object|null }
 *
 * This module returns a Hono sub-app to be mounted at /api/v1 in the main router.
 *
 * @module api/v1-routes
 */

import { Hono } from 'hono';
import { agentAuthMiddleware, generateAgentKey, resolveAgentKey } from './agent-auth.mjs';
import { handleOpenAPISpec } from './openapi-spec.mjs';
import {
  apiOk,
  apiError,
  apiNotFound,
  apiBadRequest,
  apiPaginated,
  apiPaymentRequired,
  apiRateLimited,
} from '../utils/api-envelope.mjs';
import {
  clearAutomationPause,
  getAutomationPolicy,
  isAutomationPolicyGateEnabled,
  listPolicyDecisions,
  normalizeEpochSeconds,
  resolveAutomationPolicySiteId,
  setAutomationPause,
  upsertAutomationPolicy,
} from '../platform/automation-policy.mjs';
import { isUninstallPolicyEnforced, ShopLifecycle } from '../platform/shop-lifecycle.mjs';
import { TTL } from '../config/ttl.mjs';
import { resolveEffectiveTier, meetsMinimumTier } from '../auth/tier-gate.mjs';
import { validateCoupon } from '../workers/pricing-config.mjs';
import { handleEnterpriseInquiry } from '../render/shared/user-pages.mjs';
import {
  createShare,
  countActiveShares,
  listShares,
  revokeShare,
  toggleSharePause,
  validateShareInput,
} from '../sharing/share-token-manager.mjs';
import {
  SHARE_EXPIRY_LABELS,
  SHARE_ROLES,
  SHARE_TIER_LIMITS,
} from '../sharing/share-constants.mjs';
import { emitShareEvent } from '../sharing/share-events.mjs';
import { checkRateLimit } from '../workers/middleware.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'v1-routes' });

// ── Lazy-loaded handlers (keep cold-start minimal) ──────────────────────
const loadCockpitData = () => import('./cockpit-data-api.mjs');
const loadPayment = () => import('./payment-handler.mjs');
const loadAPIRoutes = () => import('../workers/routes/api-routes.mjs');
const loadAIGate = () => import('../auth/ai-gate.mjs');
const loadHealth = () => import('../workers/routes/health-routes.mjs');
const loadSLI = () => import('../observability/sli-slo.mjs');

const API_KEY_PREFIX = 'apikey:';
const V1_PARITY_WRITE_RATE_LIMIT = Object.freeze({
  maxRequests: 60,
  windowSeconds: 60,
});

function _isEnabled(value) {
  return value === true || value === 'true' || value === '1';
}

function _isKvFallbackEnabled(value) {
  return value !== false && value !== 'false' && value !== '0';
}

function _extractBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) {
    return null;
  }
  const token = auth.slice(7).trim();
  return token || null;
}

function _toIso(epochSeconds) {
  return new Date(Number(epochSeconds) * 1000).toISOString();
}

function _isAdminLikeAuth(authMethod) {
  return authMethod === 'admin_token' || authMethod === 'service_binding';
}

function _isSystemActorEmail(email) {
  return email === '__admin__' || email === '__service__';
}

function _resolveActorEmail(c, requestedUserEmail = null) {
  const authMethod = c.get('authMethod');
  const authEmail = String(c.get('agentEmail') || '').trim();
  const requested = typeof requestedUserEmail === 'string' ? requestedUserEmail.trim() : '';

  if (_isAdminLikeAuth(authMethod)) {
    if (!requested) {
      return { email: null, needsUserEmail: true };
    }
    return { email: requested.toLowerCase(), needsUserEmail: false };
  }

  if (!authEmail || _isSystemActorEmail(authEmail)) {
    return { email: null, needsUserEmail: false };
  }

  if (requested && requested.toLowerCase() !== authEmail.toLowerCase()) {
    return { email: null, forbidden: true, needsUserEmail: false };
  }

  return { email: authEmail.toLowerCase(), needsUserEmail: false };
}

function _resolveTenantSiteId(c) {
  return c.get('tenant')?.siteId || c.env?.SITE_ID || 'default';
}

function _resolveTargetSiteId(c, requestedSiteId = null) {
  const tenantSiteId = _resolveTenantSiteId(c);
  const requested = typeof requestedSiteId === 'string' ? requestedSiteId.trim() : '';
  if (!requested) {
    return tenantSiteId;
  }
  if (_isAdminLikeAuth(c.get('authMethod'))) {
    return requested;
  }
  return requested === tenantSiteId ? tenantSiteId : null;
}

async function _resolveUserTier(c, userEmail) {
  if (_isAdminLikeAuth(c.get('authMethod'))) {
    return { tier: 'pro', subStatus: null };
  }
  const { checkSubscriptionStatus } = await loadPayment();
  const subStatus = await checkSubscriptionStatus(c.env, userEmail);
  const tier = resolveEffectiveTier(subStatus);
  return { tier, subStatus };
}

function _resolvePolicyTargetSiteId(c, requestedSiteId = null) {
  const tenantSiteId = resolveAutomationPolicySiteId({ tenant: c.get('tenant'), env: c.env });
  const candidate = typeof requestedSiteId === 'string' ? requestedSiteId.trim() : '';
  if (!candidate) {
    return tenantSiteId;
  }
  if (_isAdminLikeAuth(c.get('authMethod'))) {
    return resolveAutomationPolicySiteId({
      tenant: c.get('tenant'),
      env: c.env,
      explicitSiteId: candidate,
    });
  }
  if (candidate !== tenantSiteId) {
    return null;
  }
  return tenantSiteId;
}

function _shareLimitsPayload(tier) {
  const limits = SHARE_TIER_LIMITS[tier] || SHARE_TIER_LIMITS.free;
  return {
    maxActiveShares: limits.maxActiveShares,
    allowedScopes: limits.allowedScopes,
    allowedRoles: limits.allowedRoles,
    brandedShares: limits.brandedShares,
    expiryOptions: Object.entries(SHARE_EXPIRY_LABELS)
      .filter(([seconds]) => Number(seconds) <= limits.maxExpirySec)
      .map(([seconds, label]) => ({ seconds: Number(seconds), label })),
  };
}

function _isValidEmail(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

function _isValidTimezone(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function _isV1ParityEndpointsEnabled(env) {
  return _isEnabled(env?.FF_V1_PARITY_ENDPOINTS);
}

function _isUninstallLifecycleEnabled(env) {
  return isUninstallPolicyEnforced(env);
}

function _requireV1ParityGate(c) {
  if (!_isV1ParityEndpointsEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }
  return null;
}

function _requireUninstallLifecycleGate(c) {
  if (!_isUninstallLifecycleEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }
  return null;
}

function _requireBearerAuth(c) {
  const authMethod = c.get('authMethod');
  const token = _extractBearerToken(c.req.raw);
  const isBearerIdentity = authMethod === 'api_key' || authMethod === 'admin_token';
  if (!token || !isBearerIdentity) {
    return apiError('Bearer token required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }
  return null;
}

async function _enforceParityWriteRateLimit(c, actorEmail) {
  if (!actorEmail || _isSystemActorEmail(actorEmail) || !c.env?.KV_ANALYTICS) {
    return null;
  }
  const rl = await checkRateLimit(
    c.env,
    `rl:v1:parity-write:${actorEmail}`,
    V1_PARITY_WRITE_RATE_LIMIT.maxRequests,
    V1_PARITY_WRITE_RATE_LIMIT.windowSeconds
  );
  if (!rl.allowed) {
    return apiRateLimited(rl.retryAfter || V1_PARITY_WRITE_RATE_LIMIT.windowSeconds, c.req.raw);
  }
  return null;
}

function _validateUserSettingsUpdatePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Invalid settings payload' };
  }

  const allowedKeys = new Set([
    'userEmail',
    'siteId',
    'timezone',
    'reportHour',
    'emailPrefs',
    'settings',
  ]);
  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) {
      return { valid: false, error: `Unsupported field: ${key}` };
    }
  }

  if (body.userEmail != null && !_isValidEmail(body.userEmail)) {
    return { valid: false, error: 'userEmail must be a valid email address' };
  }

  if (body.siteId != null && (typeof body.siteId !== 'string' || !body.siteId.trim())) {
    return { valid: false, error: 'siteId must be a non-empty string when provided' };
  }

  if (body.timezone != null && !_isValidTimezone(body.timezone)) {
    return { valid: false, error: 'timezone must be a valid IANA timezone' };
  }

  if (body.reportHour != null) {
    const reportHour = Number(body.reportHour);
    if (!Number.isInteger(reportHour) || reportHour < 0 || reportHour > 23) {
      return { valid: false, error: 'reportHour must be an integer between 0 and 23' };
    }
  }

  if (body.emailPrefs != null) {
    if (typeof body.emailPrefs !== 'object' || Array.isArray(body.emailPrefs)) {
      return { valid: false, error: 'emailPrefs must be an object' };
    }
    const allowedPrefs = new Set(['lifecycle', 'productUpdates', 'seoTips', 'creditAlerts']);
    for (const key of Object.keys(body.emailPrefs)) {
      if (!allowedPrefs.has(key)) {
        return { valid: false, error: `Unsupported emailPrefs field: ${key}` };
      }
      if (typeof body.emailPrefs[key] !== 'boolean') {
        return { valid: false, error: `emailPrefs.${key} must be a boolean` };
      }
    }
  }

  if (
    body.settings != null &&
    (typeof body.settings !== 'object' || Array.isArray(body.settings))
  ) {
    return { valid: false, error: 'settings must be an object when provided' };
  }

  const hasWritableField = ['timezone', 'reportHour', 'emailPrefs', 'settings'].some((key) =>
    Object.prototype.hasOwnProperty.call(body, key)
  );
  if (!hasWritableField) {
    return { valid: false, error: 'At least one writable field is required' };
  }

  return {
    valid: true,
    data: {
      userEmail: typeof body.userEmail === 'string' ? body.userEmail.trim().toLowerCase() : null,
      siteId: typeof body.siteId === 'string' ? body.siteId.trim() : null,
      timezone: typeof body.timezone === 'string' ? body.timezone.trim() : undefined,
      reportHour: body.reportHour == null ? undefined : Number(body.reportHour),
      emailPrefs: body.emailPrefs || null,
      settings: body.settings || {},
    },
  };
}

function _validateShareCreatePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Invalid share payload' };
  }

  const allowedKeys = new Set([
    'userEmail',
    'siteId',
    'siteDomain',
    'scopes',
    'role',
    'label',
    'expirySec',
  ]);
  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) {
      return { valid: false, error: `Unsupported field: ${key}` };
    }
  }

  if (body.userEmail != null && !_isValidEmail(body.userEmail)) {
    return { valid: false, error: 'userEmail must be a valid email address' };
  }

  if (body.siteId != null && (typeof body.siteId !== 'string' || !body.siteId.trim())) {
    return { valid: false, error: 'siteId must be a non-empty string when provided' };
  }

  if (body.siteDomain != null && (typeof body.siteDomain !== 'string' || !body.siteDomain.trim())) {
    return { valid: false, error: 'siteDomain must be a non-empty string when provided' };
  }

  if (
    !Array.isArray(body.scopes) ||
    body.scopes.length === 0 ||
    body.scopes.some((scope) => typeof scope !== 'string' || !scope.trim())
  ) {
    return { valid: false, error: 'scopes must be a non-empty array of strings' };
  }

  if (body.role != null && typeof body.role !== 'string') {
    return { valid: false, error: 'role must be a string when provided' };
  }

  if (body.label != null && (typeof body.label !== 'string' || body.label.length > 120)) {
    return { valid: false, error: 'label must be a string with max length 120' };
  }

  if (body.expirySec != null) {
    const expiry = Number(body.expirySec);
    if (!Number.isInteger(expiry) || expiry < 60) {
      return { valid: false, error: 'expirySec must be an integer of at least 60 seconds' };
    }
  }

  return {
    valid: true,
    data: {
      userEmail: typeof body.userEmail === 'string' ? body.userEmail.trim().toLowerCase() : null,
      siteId: typeof body.siteId === 'string' ? body.siteId.trim() : null,
      siteDomain: typeof body.siteDomain === 'string' ? body.siteDomain.trim() : null,
      scopes: body.scopes.map((scope) => scope.trim()),
      role: typeof body.role === 'string' ? body.role.trim() : undefined,
      label: typeof body.label === 'string' ? body.label.trim() : undefined,
      expirySec: body.expirySec == null ? undefined : Number(body.expirySec),
    },
  };
}

function _validateSharePausePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Invalid pause payload' };
  }

  const allowedKeys = new Set(['userEmail', 'paused']);
  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) {
      return { valid: false, error: `Unsupported field: ${key}` };
    }
  }

  if (body.userEmail != null && !_isValidEmail(body.userEmail)) {
    return { valid: false, error: 'userEmail must be a valid email address' };
  }

  if (typeof body.paused !== 'boolean') {
    return { valid: false, error: 'paused must be a boolean' };
  }

  return {
    valid: true,
    data: {
      userEmail: typeof body.userEmail === 'string' ? body.userEmail.trim().toLowerCase() : null,
      paused: body.paused,
    },
  };
}

function _validateShareToken(token) {
  return /^vs_[a-f0-9]{32}$/i.test(String(token || ''));
}

async function _loadUserSettingsData(env, siteId, actorEmail) {
  const settingsKey = `user-settings:${siteId}:${actorEmail}`;
  const settings = (await env.KV_ANALYTICS.get(settingsKey, 'json')) || {};
  const emailPrefs = (await env.KV_ANALYTICS.get(`email-prefs:${actorEmail}`, 'json')) || null;
  const scheduleOverride =
    (await env.KV_ANALYTICS.get(`schedule-override:${siteId}`, 'json')) || null;
  return { settings, emailPrefs, scheduleOverride };
}

function _mapUserSettingsResponse({ userEmail, siteId, settings, emailPrefs, scheduleOverride }) {
  let reportHour = null;
  if (scheduleOverride?.dailyCron) {
    const cronParts = String(scheduleOverride.dailyCron).trim().split(/\s+/);
    const parsed = Number(cronParts.length >= 2 ? cronParts[1] : '9');
    if (Number.isFinite(parsed)) {
      reportHour = parsed;
    }
  }

  return {
    userEmail,
    siteId,
    settings,
    emailPrefs,
    schedule: {
      timezone: scheduleOverride?.timezone || settings?.timezone || 'UTC',
      reportHour: reportHour ?? settings?.reportHour ?? 9,
      updatedAt: scheduleOverride?.updatedAt || null,
    },
  };
}

function _mapSharesListResponse({ shares, tier }) {
  return {
    shares,
    tier,
    limits: _shareLimitsPayload(tier),
  };
}

function _mapShareCreateResponse({ token, record, origin }) {
  return {
    token,
    url: `${origin}/s/${token}`,
    scopes: record.scopes,
    role: record.role,
    label: record.label,
    expiresAt: record.expiresAt,
  };
}

function _timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const aBytes = enc.encode(String(a || ''));
  const bBytes = enc.encode(String(b || ''));
  let mismatch = aBytes.length ^ bBytes.length;
  const maxLen = Math.max(aBytes.length, bBytes.length);
  for (let i = 0; i < maxLen; i++) {
    mismatch |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return mismatch === 0;
}

async function _hashToken(token) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(String(token || ''))
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function _revokeLegacyKvKey(env, userEmail, keyHash) {
  const kv = env?.KV_ANALYTICS;
  if (!kv || !userEmail || !keyHash || !_isKvFallbackEnabled(env?.FF_AGENT_KEYS_KV_FALLBACK)) {
    return;
  }

  let cursor = undefined;
  let matchedToken = null;

  do {
    const listed = await kv.list({ prefix: API_KEY_PREFIX, limit: 1000, cursor });
    for (const key of listed.keys || []) {
      const name = key?.name || '';
      if (!name.startsWith(API_KEY_PREFIX)) {
        continue;
      }
      const token = name.slice(API_KEY_PREFIX.length);
      const tokenHash = await _hashToken(token);
      if (_timingSafeEqual(tokenHash, keyHash)) {
        matchedToken = token;
        await kv.delete(name);
      }
    }
    cursor = listed?.list_complete ? undefined : listed?.cursor;
  } while (cursor);

  if (matchedToken) {
    const { hashKVKey } = await import('../shared/pii-safe.mjs');
    const userKey = await hashKVKey('user:apikey', userEmail);
    const current = await kv.get(userKey);
    if (current === matchedToken) {
      await kv.delete(userKey);
    }
  }
}

// ── Date range query param helper ───────────────────────────────────────

/**
 * Extract and validate date-range parameters from query string.
 * Returns a URLSearchParams string to append to internal URLs.
 *
 * Supported params:
 *   from  — ISO date (YYYY-MM-DD) or relative like '-30d'
 *   to    — ISO date or 'now'
 *   period — '7d', '30d', '90d', '180d', '365d'
 *   page  — pagination page number
 *   limit — pagination page size (max 200)
 *
 * @param {URL} url — Parsed request URL
 * @returns {string} — Query string to append (with leading ? or empty)
 */
function extractFilterParams(url) {
  const params = new URLSearchParams();
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const period = url.searchParams.get('period');
  const page = url.searchParams.get('page');
  const limit = url.searchParams.get('limit');

  // Validate: ISO date (YYYY-MM-DD) or relative offset (-Nd)
  const isValidDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || /^-\d+d$/.test(v);
  const isValidPeriod = (v) => /^\d+d$/.test(v) && parseInt(v) <= 365;

  if (from && isValidDate(from)) {
    params.set('from', from);
  }
  if (to && (isValidDate(to) || to === 'now')) {
    params.set('to', to);
  }
  if (period && isValidPeriod(period)) {
    params.set('period', period);
  }
  if (page && /^\d+$/.test(page) && parseInt(page) >= 1) {
    params.set('page', page);
  }
  if (limit && /^\d+$/.test(limit) && parseInt(limit) >= 1 && parseInt(limit) <= 200) {
    params.set('limit', limit);
  }

  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

// ═══════════════════════════════════════════════════════════════════════════
// Sub-App
// ═══════════════════════════════════════════════════════════════════════════

const v1 = new Hono();

// ── Auth middleware for all v1 routes (except public ones) ───────────────
// Public routes are excluded below via explicit .get() before the middleware

// ── Public Routes (no auth required) ────────────────────────────────────

v1.get('/openapi.json', (c) => handleOpenAPISpec(c.req.raw));

v1.get('/health', async (c) => {
  const { handleHealthCheck } = await loadHealth();
  const raw = await handleHealthCheck(c.req.raw, c.env);
  const data = await raw.json();
  return apiOk(data, { request: c.req.raw });
});

v1.get('/billing/tiers', async (c) => {
  const { handleTierInfo } = await loadPayment();
  const raw = await handleTierInfo(c.req.raw, c.env, c.get('tenant'));
  const data = await raw.json();
  return apiOk(data, { request: c.req.raw });
});

// ── Authenticated Routes ────────────────────────────────────────────────
// All routes below require authenticated agent identity.

v1.use('/*', agentAuthMiddleware());

// ── Shop Lifecycle ────────────────────────────────────────────────

v1.get('/shop/lifecycle', async (c) => {
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  const url = new URL(c.req.url);
  const requestedShopId = (url.searchParams.get('shopId') || '').trim();
  const tenantShopId = _resolveTenantSiteId(c);
  const authMethod = c.get('authMethod');

  let shopId = tenantShopId;
  if (requestedShopId) {
    if (_isAdminLikeAuth(authMethod)) {
      shopId = requestedShopId;
    } else if (requestedShopId !== tenantShopId) {
      return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
    }
  }

  const lifecycle = new ShopLifecycle(c.env?.DB || null, c.env?.KV_ANALYTICS || null, shopId, {
    env: c.env,
  });
  const state = await lifecycle.getState();
  return apiOk(state, { request: c.req.raw });
});

// ── User Settings Parity ─────────────────────────────────────────────

v1.get('/user/settings', async (c) => {
  const gateResponse = _requireV1ParityGate(c);
  if (gateResponse) {
    return gateResponse;
  }
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  const url = new URL(c.req.url);
  const requestedUserEmail = url.searchParams.get('userEmail');
  if (requestedUserEmail && !_isValidEmail(requestedUserEmail)) {
    return apiBadRequest('userEmail must be a valid email address', c.req.raw);
  }

  const actor = _resolveActorEmail(c, url.searchParams.get('userEmail'));
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const siteId = _resolveTargetSiteId(c, url.searchParams.get('siteId'));
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const { settings, emailPrefs, scheduleOverride } = await _loadUserSettingsData(
    c.env,
    siteId,
    actor.email
  );
  return apiOk(
    _mapUserSettingsResponse({
      userEmail: actor.email,
      siteId,
      settings,
      emailPrefs,
      scheduleOverride,
    }),
    { request: c.req.raw }
  );
});

v1.put('/user/settings', async (c) => {
  const gateResponse = _requireV1ParityGate(c);
  if (gateResponse) {
    return gateResponse;
  }
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const validation = _validateUserSettingsUpdatePayload(body);
  if (!validation.valid) {
    return apiBadRequest(validation.error, c.req.raw);
  }

  const actor = _resolveActorEmail(c, validation.data.userEmail);
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const writeRateLimit = await _enforceParityWriteRateLimit(c, actor.email);
  if (writeRateLimit) {
    return writeRateLimit;
  }

  const siteId = _resolveTargetSiteId(c, validation.data.siteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const mergedSettings = {
    ...(validation.data.settings || {}),
    ...(validation.data.timezone ? { timezone: validation.data.timezone } : {}),
    ...(validation.data.reportHour != null ? { reportHour: validation.data.reportHour } : {}),
    updatedAt: new Date().toISOString(),
  };

  await c.env.KV_ANALYTICS.put(
    `user-settings:${siteId}:${actor.email}`,
    JSON.stringify(mergedSettings),
    { expirationTtl: TTL.OAUTH_TOKEN }
  );

  if (validation.data.emailPrefs) {
    await c.env.KV_ANALYTICS.put(
      `email-prefs:${actor.email}`,
      JSON.stringify({
        lifecycle: validation.data.emailPrefs.lifecycle !== false,
        productUpdates: validation.data.emailPrefs.productUpdates !== false,
        seoTips: validation.data.emailPrefs.seoTips !== false,
        creditAlerts: validation.data.emailPrefs.creditAlerts !== false,
        allEmails:
          validation.data.emailPrefs.lifecycle !== false ||
          validation.data.emailPrefs.productUpdates !== false,
        updatedAt: new Date().toISOString(),
      }),
      { expirationTtl: TTL.OAUTH_TOKEN }
    );
  }

  if (validation.data.timezone != null || validation.data.reportHour != null) {
    const normalizedHour = validation.data.reportHour != null ? validation.data.reportHour : 9;
    const scheduleOverride = {
      timezone: validation.data.timezone || 'UTC',
      dailyCron: `0 ${normalizedHour} * * *`,
      updatedBy: actor.email,
      updatedAt: new Date().toISOString(),
    };
    await c.env.KV_ANALYTICS.put(`schedule-override:${siteId}`, JSON.stringify(scheduleOverride), {
      expirationTtl: TTL.OAUTH_TOKEN,
    });
  }

  return apiOk({ success: true, userEmail: actor.email, siteId }, { request: c.req.raw });
});

// ── Enterprise Inquiry Parity ────────────────────────────────────────

v1.post('/enterprise/inquiries', async (c) => {
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const actor = _resolveActorEmail(c, body?.userEmail);
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const { tier } = await _resolveUserTier(c, actor.email);
  if (!meetsMinimumTier(tier, 'growth')) {
    return apiPaymentRequired(
      'This feature requires a Growth plan or higher.',
      '/my/billing',
      c.req.raw
    );
  }

  const payload = {
    ...body,
    email: body?.email || actor.email,
  };

  const rewritten = new Request(c.req.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const raw = await handleEnterpriseInquiry(rewritten, c.env, c.get('tenant'));
  let data = null;
  try {
    data = await raw.json();
  } catch {
    data = null;
  }

  if (!raw.ok) {
    return apiError(data?.error || 'Enterprise inquiry failed', raw.status || 500, c.req.raw);
  }

  return apiOk(data || { success: true }, { request: c.req.raw, status: raw.status || 200 });
});

// ── Billing Coupon Validation Parity ────────────────────────────────

v1.post('/billing/coupons/validate', async (c) => {
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!code) {
    return apiBadRequest('code is required', c.req.raw);
  }

  const result = await validateCoupon(c.env, code, body?.purchaseType, body?.period);
  if (!result.valid) {
    return apiOk({ valid: false, error: result.error }, { request: c.req.raw });
  }

  const coupon = result.coupon;
  return apiOk(
    {
      valid: true,
      code,
      type: coupon.type,
      value: coupon.value,
      description: coupon.description,
      effect:
        coupon.type === 'percent_off'
          ? `${coupon.value}% off`
          : coupon.type === 'bonus_credits'
            ? `+${coupon.value} bonus credits`
            : coupon.description,
    },
    { request: c.req.raw }
  );
});

// ── Share Management Parity ─────────────────────────────────────────

v1.get('/shares', async (c) => {
  const gateResponse = _requireV1ParityGate(c);
  if (gateResponse) {
    return gateResponse;
  }
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  const requestedUserEmail = new URL(c.req.url).searchParams.get('userEmail');
  if (requestedUserEmail && !_isValidEmail(requestedUserEmail)) {
    return apiBadRequest('userEmail must be a valid email address', c.req.raw);
  }

  const actor = _resolveActorEmail(c, requestedUserEmail);
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const { tier } = await _resolveUserTier(c, actor.email);
  const shares = await listShares(c.env, actor.email);

  return apiOk(_mapSharesListResponse({ shares, tier }), { request: c.req.raw });
});

v1.post('/shares', async (c) => {
  const gateResponse = _requireV1ParityGate(c);
  if (gateResponse) {
    return gateResponse;
  }
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const payloadValidation = _validateShareCreatePayload(body);
  if (!payloadValidation.valid) {
    return apiBadRequest(payloadValidation.error, c.req.raw);
  }

  const actor = _resolveActorEmail(c, payloadValidation.data.userEmail);
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const writeRateLimit = await _enforceParityWriteRateLimit(c, actor.email);
  if (writeRateLimit) {
    return writeRateLimit;
  }

  const { tier } = await _resolveUserTier(c, actor.email);
  if (!meetsMinimumTier(tier, 'starter')) {
    return apiPaymentRequired(
      'This feature requires a Starter plan or higher.',
      '/my/billing',
      c.req.raw
    );
  }

  const activeCount = await countActiveShares(c.env, actor.email);
  const validation = validateShareInput(
    {
      scopes: payloadValidation.data.scopes,
      role: payloadValidation.data.role,
      label: payloadValidation.data.label,
      expirySec: payloadValidation.data.expirySec,
    },
    tier,
    activeCount
  );
  if (!validation.valid) {
    return apiBadRequest(validation.error, c.req.raw);
  }

  const siteId = _resolveTargetSiteId(c, payloadValidation.data.siteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const settings = await c.env.KV_ANALYTICS.get(`user-settings:${siteId}:${actor.email}`, 'json');
  const siteDomain =
    payloadValidation.data.siteDomain || settings?.siteDomain || c.get('tenant')?.domain || 'site';
  const allowBrandedShares = SHARE_TIER_LIMITS[tier]?.brandedShares;
  const brand = allowBrandedShares && c.get('tenant')?.getBrand ? c.get('tenant').getBrand() : null;

  const { token, record } = await createShare(c.env, {
    owner: actor.email,
    siteId,
    siteDomain,
    scopes: payloadValidation.data.scopes,
    role: payloadValidation.data.role || SHARE_ROLES.VIEWER,
    label: payloadValidation.data.label,
    expirySec: payloadValidation.data.expirySec,
    brand,
    tier,
  });

  emitShareEvent(c.env, 'share.created', {
    owner: actor.email,
    token,
    scopes: record.scopes,
    role: record.role,
    tier,
  }).catch(() => { });

  return apiOk(_mapShareCreateResponse({ token, record, origin: new URL(c.req.url).origin }), {
    request: c.req.raw,
    status: 201,
  });
});

v1.delete('/shares/:token', async (c) => {
  const gateResponse = _requireV1ParityGate(c);
  if (gateResponse) {
    return gateResponse;
  }
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  const requestedUserEmail = new URL(c.req.url).searchParams.get('userEmail');
  if (requestedUserEmail && !_isValidEmail(requestedUserEmail)) {
    return apiBadRequest('userEmail must be a valid email address', c.req.raw);
  }

  const actor = _resolveActorEmail(c, requestedUserEmail);
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const writeRateLimit = await _enforceParityWriteRateLimit(c, actor.email);
  if (writeRateLimit) {
    return writeRateLimit;
  }

  const token = c.req.param('token');
  if (!_validateShareToken(token)) {
    return apiBadRequest('token must be a valid share token', c.req.raw);
  }

  const revoked = await revokeShare(c.env, token, actor.email);
  if (!revoked) {
    return apiNotFound('Share not found or already revoked', c.req.raw);
  }

  emitShareEvent(c.env, 'share.revoked', { owner: actor.email, token }).catch(() => { });
  return apiOk({ revoked: true }, { request: c.req.raw });
});

v1.patch('/shares/:token/pause', async (c) => {
  const gateResponse = _requireV1ParityGate(c);
  if (gateResponse) {
    return gateResponse;
  }
  const authError = _requireBearerAuth(c);
  if (authError) {
    return authError;
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const payloadValidation = _validateSharePausePayload(body);
  if (!payloadValidation.valid) {
    return apiBadRequest(payloadValidation.error, c.req.raw);
  }

  const actor = _resolveActorEmail(c, payloadValidation.data.userEmail);
  if (actor.needsUserEmail) {
    return apiBadRequest('userEmail is required for admin/service access', c.req.raw);
  }
  if (actor.forbidden) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  if (!actor.email) {
    return apiError('Unauthorized', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const writeRateLimit = await _enforceParityWriteRateLimit(c, actor.email);
  if (writeRateLimit) {
    return writeRateLimit;
  }

  const token = c.req.param('token');
  if (!_validateShareToken(token)) {
    return apiBadRequest('token must be a valid share token', c.req.raw);
  }

  const toggled = await toggleSharePause(c.env, token, actor.email, payloadValidation.data.paused);
  if (!toggled) {
    return apiNotFound('Share not found or cannot be modified', c.req.raw);
  }

  return apiOk({ paused: payloadValidation.data.paused }, { request: c.req.raw });
});

// ── Agent Key Rotation/Revoke ───────────────────────────────────────────

v1.get('/auth/keys/current', async (c) => {
  if (!_isEnabled(c.env.FF_AGENT_KEY_ROTATION_ENDPOINTS)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  if (c.get('authMethod') !== 'api_key') {
    return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  let currentKey = c.get('keyResolution');

  // Fallback path for callers that bypass middleware context hydration.
  if (!currentKey?.valid || !currentKey?.keyId) {
    const token = _extractBearerToken(c.req.raw);
    if (!token) {
      return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
    }

    currentKey = await resolveAgentKey(token, c.env);
    if (!currentKey.valid || !currentKey.keyId) {
      return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
    }
  }

  return c.json(
    {
      keyId: currentKey.keyId,
      email: c.get('agentEmail') || null,
      source: currentKey.source || 'd1',
    },
    200
  );
});

v1.post('/auth/keys/rotate', async (c) => {
  if (!_isEnabled(c.env.FF_AGENT_KEY_ROTATION_ENDPOINTS)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  if (c.get('authMethod') !== 'api_key') {
    return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  let currentKey = c.get('keyResolution');

  // Fallback path for callers that bypass middleware context hydration.
  if (!currentKey?.valid || !currentKey?.keyId) {
    const token = _extractBearerToken(c.req.raw);
    if (!token) {
      return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
    }

    currentKey = await resolveAgentKey(token, c.env);
    if (!currentKey.valid || !currentKey.keyId) {
      return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
    }
  }

  let body = {};
  try {
    if ((c.req.raw.headers.get('Content-Length') || '0') !== '0') {
      body = await c.req.raw.json();
    }
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 120) : null;
  const ttlDaysRaw = body?.ttlDays;
  if (ttlDaysRaw != null) {
    const ttlDaysNum = Number(ttlDaysRaw);
    if (!Number.isFinite(ttlDaysNum) || ttlDaysNum <= 0 || ttlDaysNum > 365) {
      return apiBadRequest('ttlDays must be a number between 1 and 365', c.req.raw);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const newKey = await generateAgentKey(c.get('agentEmail'), c.env, {
    ttlDays: ttlDaysRaw,
    metadata: label ? { label } : undefined,
  });

  // Key is returned exactly once and is never persisted in plaintext after this response.
  return c.json(
    {
      key: newKey.key,
      keyId: newKey.keyId,
      expiresAt: _toIso(newKey.expiresAt),
      rotatedFrom: currentKey.keyId,
    },
    200
  );
});

v1.post('/auth/keys/revoke', async (c) => {
  if (!_isEnabled(c.env.FF_AGENT_KEY_ROTATION_ENDPOINTS)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  const authMethod = c.get('authMethod');
  if (authMethod !== 'api_key') {
    return apiError('Bearer API key required', 401, c.req.raw, {
      code: 'UNAUTHORIZED',
      hint: 'Key revocation requires a valid Bearer API key. Session/admin auth is not accepted.',
    });
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const requestedKeyId = typeof body?.keyId === 'string' ? body.keyId.trim() : '';
  if (!requestedKeyId) {
    return apiBadRequest('keyId is required', c.req.raw);
  }

  let keyRow = null;
  if (c.env?.DB) {
    keyRow = await c.env.DB.prepare(
      'SELECT id, user_email, key_hash, revoked_at FROM agent_api_keys WHERE id = ? LIMIT 1'
    )
      .bind(requestedKeyId)
      .first();
  }

  // Timing-safe key-id comparison to avoid existence-oracle behavior via lookup checks.
  const matched = keyRow && _timingSafeEqual(String(keyRow.id || ''), requestedKeyId);

  // Bearer-only: always enforce ownership check (no admin bypass for revocation).
  const ownsKey =
    matched && _timingSafeEqual(String(keyRow.user_email || ''), String(c.get('agentEmail') || ''));
  if (!ownsKey) {
    // Same response for non-existent and non-owned key ids.
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const now = Math.floor(Date.now() / 1000);
  let revokedAt = now;

  if (matched) {
    revokedAt = Number(keyRow.revoked_at) || now;
    if (!keyRow.revoked_at) {
      await c.env.DB.prepare('UPDATE agent_api_keys SET revoked_at = ? WHERE id = ?')
        .bind(now, requestedKeyId)
        .run();
      revokedAt = now;
    }

    await _revokeLegacyKvKey(c.env, keyRow.user_email, keyRow.key_hash);
  }

  return c.json(
    {
      revoked: true,
      keyId: requestedKeyId,
      revokedAt: _toIso(revokedAt),
    },
    200
  );
});

// ── Automation Policy ────────────────────────────────────────────────

v1.get('/automation/policy', async (c) => {
  if (!isAutomationPolicyGateEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  const requestedSiteId = new URL(c.req.url).searchParams.get('siteId');
  const siteId = _resolvePolicyTargetSiteId(c, requestedSiteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  try {
    const policy = await getAutomationPolicy(c.env, { siteId, createIfMissing: true });
    return apiOk(policy, { request: c.req.raw });
  } catch (err) {
    logger.error('automation_policy_load_failed', {
      siteId,
      message: err?.message || 'unknown error',
    });
    return apiError('Failed to load automation policy', 500, c.req.raw);
  }
});

v1.put('/automation/policy', async (c) => {
  if (!isAutomationPolicyGateEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const siteId = _resolvePolicyTargetSiteId(c, body?.siteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const patch = {};
  for (const key of [
    'enabled',
    'timezone',
    'quietHoursStart',
    'quietHoursEnd',
    'cooldownMinutes',
    'maxActionsPerDay',
    'manualPauseUntil',
    'manualPauseReason',
  ]) {
    if (Object.prototype.hasOwnProperty.call(body || {}, key)) {
      patch[key] = body[key];
    }
  }

  try {
    const updated = await upsertAutomationPolicy(c.env, {
      siteId,
      patch,
      actor: c.get('agentEmail') || 'system',
    });
    return apiOk(updated, { request: c.req.raw });
  } catch (err) {
    return apiBadRequest(err.message || 'Invalid policy payload', c.req.raw);
  }
});

v1.get('/automation/policy/decisions', async (c) => {
  if (!isAutomationPolicyGateEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  const url = new URL(c.req.url);
  const requestedSiteId = url.searchParams.get('siteId');
  const siteId = _resolvePolicyTargetSiteId(c, requestedSiteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const page = Math.max(1, Number(url.searchParams.get('page') || '1'));
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') || '50')));

  try {
    const result = await listPolicyDecisions(c.env, { siteId, page, limit });
    return apiPaginated(
      result.items,
      {
        total: result.total,
        page: result.page,
        limit: result.limit,
      },
      {
        request: c.req.raw,
      }
    );
  } catch (err) {
    logger.error('automation_policy_decisions_list_failed', {
      siteId,
      page,
      limit,
      message: err?.message || 'unknown error',
    });
    return apiError('Failed to list automation policy decisions', 500, c.req.raw);
  }
});

v1.post('/automation/policy/pause', async (c) => {
  if (!isAutomationPolicyGateEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const siteId = _resolvePolicyTargetSiteId(c, body?.siteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  const untilEpochSeconds = normalizeEpochSeconds(body?.untilEpochSeconds, null);
  if (!untilEpochSeconds) {
    return apiBadRequest('untilEpochSeconds is required', c.req.raw);
  }

  try {
    const updated = await setAutomationPause(c.env, {
      siteId,
      untilEpochSeconds,
      reason: body?.reason,
      actor: c.get('agentEmail') || 'system',
    });
    return apiOk(updated, { request: c.req.raw });
  } catch (err) {
    return apiBadRequest(err.message || 'Invalid pause request', c.req.raw);
  }
});

v1.post('/automation/policy/unpause', async (c) => {
  if (!isAutomationPolicyGateEnabled(c.env)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  let body = {};
  try {
    if ((c.req.raw.headers.get('Content-Length') || '0') !== '0') {
      body = await c.req.raw.json();
    }
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const siteId = _resolvePolicyTargetSiteId(c, body?.siteId);
  if (!siteId) {
    return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
  }

  try {
    const updated = await clearAutomationPause(c.env, {
      siteId,
      actor: c.get('agentEmail') || 'system',
    });
    return apiOk(updated, { request: c.req.raw });
  } catch (err) {
    logger.error('automation_policy_unpause_failed', {
      siteId,
      message: err?.message || 'unknown error',
    });
    return apiError('Failed to clear automation pause', 500, c.req.raw);
  }
});

// ── Events (internal cross-service calls) ───────────────────────────────

/**
 * POST /api/v1/events/click
 *
 * Called by the marketing worker's forwardClickEvent() when a campaign
 * referral redirect fires.  Records the click against the affiliate (if
 * a code is provided) and bumps a KV counter for the campaign slug.
 *
 * Body: { slug, affiliateCode?, referrer?, userAgent? }
 */
v1.post('/events/click', async (c) => {
  let body;
  try {
    body = await c.req.raw.json();
  } catch {
    return apiBadRequest('Invalid JSON body', c.req.raw);
  }

  const { slug, affiliateCode, referrer = '', userAgent = '' } = body || {};
  if (!slug || typeof slug !== 'string') {
    return apiBadRequest('slug is required', c.req.raw);
  }

  // 1. Bump KV campaign click counter (best-effort)
  try {
    const kvKey = `campaign-clicks:${slug}:${new Date().toISOString().slice(0, 10)}`;
    const cur = parseInt((await c.env.KV_ANALYTICS.get(kvKey)) || '0', 10);
    await c.env.KV_ANALYTICS.put(kvKey, String(cur + 1), { expirationTtl: 90 * 86400 });
  } catch {
    /* non-critical */
  }

  // 2. If affiliate code provided, insert into D1 affiliate_clicks (best-effort)
  let affiliateRecorded = false;
  if (affiliateCode && c.env.DB) {
    try {
      const affiliate = await c.env.DB.prepare(
        'SELECT id FROM affiliates WHERE code = ? AND status = ?'
      )
        .bind(affiliateCode, 'active')
        .first();

      if (affiliate) {
        const ip = c.req.raw.headers.get('CF-Connecting-IP') || 'unknown';
        const data = new TextEncoder().encode(ip + ':affiliate-salt');
        const hash = await crypto.subtle.digest('SHA-256', data);
        const ipHash = Array.from(new Uint8Array(hash))
          .slice(0, 8)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const country = c.req.raw.headers.get('CF-IPCountry') || 'XX';

        await c.env.DB.prepare(
          `INSERT INTO affiliate_clicks (affiliate_id, ip_hash, user_agent, landing_page, referrer, country)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(
            affiliate.id,
            ipHash,
            userAgent.slice(0, 500),
            slug,
            referrer.slice(0, 500),
            country
          )
          .run();

        c.env.DB.prepare('UPDATE affiliates SET total_clicks = total_clicks + 1 WHERE id = ?')
          .bind(affiliate.id)
          .run()
          .catch((e) => logger.error('[API] Affiliate click count update failed:', e.message));

        affiliateRecorded = true;
      }
    } catch {
      /* non-critical */
    }
  }

  return apiOk({ recorded: true, affiliateRecorded, slug }, { request: c.req.raw });
});

// ── Cockpit Data ─────────────────────────────────────────────────────────

v1.get('/cockpit', async (c) => {
  const { handleCockpitDataAPI } = await loadCockpitData();
  const raw = await handleCockpitDataAPI(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
  try {
    const data = await raw.json();
    // Wrap legacy response in envelope
    return apiOk(data, {
      request: c.req.raw,
      meta: { authMethod: c.get('authMethod') },
    });
  } catch {
    return apiError('Failed to load cockpit data', 500, c.req.raw);
  }
});

// ── Billing ─────────────────────────────────────────────────────────────

v1.get('/billing/status', async (c) => {
  const { handleBillingStatus } = await loadPayment();
  const raw = await handleBillingStatus(c.req.raw, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Failed to load billing status', 500, c.req.raw);
  }
});

// ── Analytics ───────────────────────────────────────────────────────────

v1.get('/analytics/consolidated', async (c) => {
  const { handleAnalyticsAPI } = await loadAPIRoutes();
  const filterQS = extractFilterParams(new URL(c.req.url));
  const rewritten = new Request(
    new URL(`/api/analytics-consolidated${filterQS}`, c.req.url).toString(),
    c.req.raw
  );
  const raw = await handleAnalyticsAPI(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Failed to load consolidated analytics', 500, c.req.raw);
  }
});

v1.get('/analytics/recommendations', async (c) => {
  const { handleAnalyticsAPI } = await loadAPIRoutes();
  const filterQS = extractFilterParams(new URL(c.req.url));
  const rewritten = new Request(
    new URL(`/api/recommendations${filterQS}`, c.req.url).toString(),
    c.req.raw
  );
  const raw = await handleAnalyticsAPI(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Failed to load recommendations', 500, c.req.raw);
  }
});

v1.get('/analytics/metrics', async (c) => {
  const { handleAnalyticsAPI } = await loadAPIRoutes();
  const filterQS = extractFilterParams(new URL(c.req.url));
  const rewritten = new Request(
    new URL(`/api/metrics${filterQS}`, c.req.url).toString(),
    c.req.raw
  );
  const raw = await handleAnalyticsAPI(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Failed to load metrics', 500, c.req.raw);
  }
});

v1.get('/analytics/insights', async (c) => {
  const { handleAnalyticsAPI } = await loadAPIRoutes();
  const filterQS = extractFilterParams(new URL(c.req.url));
  const rewritten = new Request(
    new URL(`/api/insights${filterQS}`, c.req.url).toString(),
    c.req.raw
  );
  const raw = await handleAnalyticsAPI(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Failed to load insights', 500, c.req.raw);
  }
});

// ── AI ──────────────────────────────────────────────────────────────────

v1.post('/ai/chat', async (c) => {
  const { handleAIRequest } = await loadAIGate();
  const raw = await handleAIRequest(c.req.raw, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('AI request failed', 500, c.req.raw);
  }
});

v1.get('/ai/status', async (c) => {
  const { handleAIRequest } = await loadAIGate();
  const rewritten = new Request(new URL('/api/ai/status', c.req.url).toString(), {
    method: 'GET',
    headers: c.req.raw.headers,
  });
  const raw = await handleAIRequest(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('AI status check failed', 500, c.req.raw);
  }
});

// ── Actions ─────────────────────────────────────────────────────────────

v1.post('/actions/status', async (c) => {
  const { handleActionRoutes } = await loadAPIRoutes();
  const rewritten = new Request(new URL('/api/actions/status', c.req.url).toString(), c.req.raw);
  const raw = await handleActionRoutes(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Action update failed', 500, c.req.raw);
  }
});

// ── Feedback ────────────────────────────────────────────────────────────

v1.post('/feedback/rate', async (c) => {
  const { handleFeedbackRoutes } = await loadAPIRoutes();
  const rewritten = new Request(new URL('/api/feedback/rate', c.req.url).toString(), c.req.raw);
  const raw = await handleFeedbackRoutes(rewritten, c.env, c.get('tenant'));
  try {
    const data = await raw.json();
    return apiOk(data, { request: c.req.raw });
  } catch {
    return apiError('Feedback submission failed', 500, c.req.raw);
  }
});

// ── SLI/SLO Diagnostics (admin only) ───────────────────────────────────

v1.get('/diagnostics/slo', async (c) => {
  const email = c.get('agentEmail');
  if (email !== '__admin__' && email !== '__service__') {
    return apiError('Admin access required', 403, c.req.raw, { code: 'FORBIDDEN' });
  }
  const { getDiagnosticData } = await loadSLI();
  return apiOk(getDiagnosticData(), { request: c.req.raw });
});

// ══════════════════════════════════════════════════════════════════════════
// Data Export (D8) — Bulk export for agents
// ══════════════════════════════════════════════════════════════════════════

v1.get('/data/export', async (c) => {
  const email = c.get('agentEmail');
  if (!email) {
    return apiError('Missing agent identity', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const db = c.env.DB;
  const kv = c.env.KV_ANALYTICS;
  const format = c.req.query('format') || 'json';
  const include = (c.req.query('include') || 'credits,sites,recommendations').split(',');

  const exported = {};

  if (include.includes('credits')) {
    const credits = await db
      .prepare(
        'SELECT * FROM credit_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1000'
      )
      .bind(email)
      .all();
    const balance = await db
      .prepare('SELECT * FROM credit_balance WHERE user_id = ?')
      .bind(email)
      .first();
    exported.credits = { balance, transactions: credits?.results || [] };
  }

  if (include.includes('sites')) {
    const sites = await db
      .prepare('SELECT * FROM sites WHERE user_id = ? LIMIT 500')
      .bind(email)
      .all();
    exported.sites = sites?.results || [];
  }

  if (include.includes('recommendations')) {
    const recs = await db
      .prepare('SELECT * FROM recommendations WHERE user_id = ? ORDER BY created_at DESC LIMIT 500')
      .bind(email)
      .all();
    exported.recommendations = recs?.results || [];
  }

  if (include.includes('kv') && kv) {
    // KV data query path: list keys with prefix scoped to user
    const kvList = await kv.list({ prefix: `user:${email}:`, limit: 100 });
    const kvData = [];
    for (const key of kvList.keys || []) {
      const value = await kv.get(key.name, 'json').catch(() => null);
      if (value) {
        kvData.push({ key: key.name, value, expiration: key.expiration || null });
      }
    }
    exported.kv = kvData;
  }

  exported.exportedAt = new Date().toISOString();
  exported.format = format;

  return apiOk(exported, { request: c.req.raw });
});

// ── Catch-All 404 ───────────────────────────────────────────────────────
// notFound doesn't fire on sub-apps mounted via app.route(), so use a wildcard
v1.all('/*', (c) => apiNotFound('Unknown v1 endpoint', c.req.raw));

// ═══════════════════════════════════════════════════════════════════════════
// Export
// ═══════════════════════════════════════════════════════════════════════════

export { v1 as v1Routes };
