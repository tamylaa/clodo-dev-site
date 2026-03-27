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
  apiOk, apiError, apiNotFound, apiBadRequest, apiPaginated,
} from '../utils/api-envelope.mjs';

// ── Lazy-loaded handlers (keep cold-start minimal) ──────────────────────
const loadCockpitData = () => import('../workers/cockpit-data-api.mjs');
const loadPayment = () => import('../workers/payment-handler.mjs');
const loadAPIRoutes = () => import('../workers/api-routes.mjs');
const loadAIGate = () => import('../workers/ai-gate.mjs');
const loadHealth = () => import('../workers/health-routes.mjs');
const loadSLI = () => import('../observability/sli-slo.mjs');

const API_KEY_PREFIX = 'apikey:';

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
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token || '')));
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

  if (from && isValidDate(from)) { params.set('from', from); }
  if (to && (isValidDate(to) || to === 'now')) { params.set('to', to); }
  if (period && isValidPeriod(period)) { params.set('period', period); }
  if (page && /^\d+$/.test(page) && parseInt(page) >= 1) { params.set('page', page); }
  if (limit && /^\d+$/.test(limit) && parseInt(limit) >= 1 && parseInt(limit) <= 200) { params.set('limit', limit); }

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

v1.get('/openapi.json', (c) => handleOpenAPISpec());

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
// All routes below require Bearer token or session cookie

v1.use('/*', agentAuthMiddleware());

// ── Agent Key Rotation/Revoke ───────────────────────────────────────────

v1.post('/auth/keys/rotate', async (c) => {
  if (!_isEnabled(c.env.FF_AGENT_KEY_ROTATION_ENDPOINTS)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  if (c.get('authMethod') !== 'api_key') {
    return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const token = _extractBearerToken(c.req.raw);
  if (!token) {
    return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
  }

  const currentKey = await resolveAgentKey(token, c.env);
  if (!currentKey.valid || !currentKey.keyId) {
    return apiError('Bearer API key required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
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

  // Ensure the caller's current key is immediately revoked and linked to the new key id.
  if (c.env?.DB) {
    await c.env.DB
      .prepare('UPDATE agent_api_keys SET revoked_at = ?, rotated_from = ? WHERE id = ?')
      .bind(now, newKey.keyId, currentKey.keyId)
      .run();
  }

  // Key is returned exactly once and is never persisted in plaintext after this response.
  return c.json({
    key: newKey.key,
    keyId: newKey.keyId,
    expiresAt: _toIso(newKey.expiresAt),
    rotatedFrom: currentKey.keyId,
  }, 200);
});

v1.post('/auth/keys/revoke', async (c) => {
  if (!_isEnabled(c.env.FF_AGENT_KEY_ROTATION_ENDPOINTS)) {
    return apiNotFound('Unknown v1 endpoint', c.req.raw);
  }

  const authMethod = c.get('authMethod');
  const isAdmin = authMethod === 'admin_token';
  const isApiKeyCaller = authMethod === 'api_key';
  if (!isAdmin && !isApiKeyCaller) {
    return apiError('Bearer API key or admin token required', 401, c.req.raw, { code: 'UNAUTHORIZED' });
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
    keyRow = await c.env.DB
      .prepare('SELECT id, user_email, key_hash, revoked_at FROM agent_api_keys WHERE id = ? LIMIT 1')
      .bind(requestedKeyId)
      .first();
  }

  // Timing-safe key-id comparison to avoid existence-oracle behavior via lookup checks.
  const matched = keyRow && _timingSafeEqual(String(keyRow.id || ''), requestedKeyId);

  if (!isAdmin) {
    const ownsKey = matched && _timingSafeEqual(String(keyRow.user_email || ''), String(c.get('agentEmail') || ''));
    if (!ownsKey) {
      // Same response for non-existent and non-owned key ids.
      return apiError('Forbidden', 403, c.req.raw, { code: 'FORBIDDEN' });
    }
  }

  const now = Math.floor(Date.now() / 1000);
  let revokedAt = now;

  if (matched) {
    revokedAt = Number(keyRow.revoked_at) || now;
    if (!keyRow.revoked_at) {
      await c.env.DB
        .prepare('UPDATE agent_api_keys SET revoked_at = ? WHERE id = ?')
        .bind(now, requestedKeyId)
        .run();
      revokedAt = now;
    }

    await _revokeLegacyKvKey(c.env, keyRow.user_email, keyRow.key_hash);
  }

  return c.json({
    revoked: true,
    keyId: requestedKeyId,
    revokedAt: _toIso(revokedAt),
  }, 200);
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
  } catch { /* non-critical */ }

  // 2. If affiliate code provided, insert into D1 affiliate_clicks (best-effort)
  let affiliateRecorded = false;
  if (affiliateCode && c.env.DB) {
    try {
      const affiliate = await c.env.DB.prepare(
        'SELECT id FROM affiliates WHERE code = ? AND status = ?'
      ).bind(affiliateCode, 'active').first();

      if (affiliate) {
        const ip = c.req.raw.headers.get('CF-Connecting-IP') || 'unknown';
        const data = new TextEncoder().encode(ip + ':affiliate-salt');
        const hash = await crypto.subtle.digest('SHA-256', data);
        const ipHash = Array.from(new Uint8Array(hash))
          .slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
        const country = c.req.raw.headers.get('CF-IPCountry') || 'XX';

        await c.env.DB.prepare(
          `INSERT INTO affiliate_clicks (affiliate_id, ip_hash, user_agent, landing_page, referrer, country)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(affiliate.id, ipHash, userAgent.slice(0, 500), slug, referrer.slice(0, 500), country).run();

        c.env.DB.prepare(
          'UPDATE affiliates SET total_clicks = total_clicks + 1 WHERE id = ?'
        ).bind(affiliate.id).run().catch(e => console.error('[API] Affiliate click count update failed:', e.message));

        affiliateRecorded = true;
      }
    } catch { /* non-critical */ }
  }

  return apiOk({ recorded: true, affiliateRecorded, slug }, { request: c.req.raw });
});

// ── Cockpit Data ─────────────────────────────────────────────────────────

v1.get('/cockpit', async (c) => {
  const { handleCockpitDataAPI } = await loadCockpitData();
  const raw = await handleCockpitDataAPI(c.req.raw, c.env, c.get('tenant'));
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
    c.req.raw,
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
    c.req.raw,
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
    c.req.raw,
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
    c.req.raw,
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
  const rewritten = new Request(
    new URL('/api/ai/status', c.req.url).toString(),
    { method: 'GET', headers: c.req.raw.headers },
  );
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
  const rewritten = new Request(
    new URL('/api/actions/status', c.req.url).toString(),
    c.req.raw,
  );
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
  const rewritten = new Request(
    new URL('/api/feedback/rate', c.req.url).toString(),
    c.req.raw,
  );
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

// ── Catch-All 404 ───────────────────────────────────────────────────────
// notFound doesn't fire on sub-apps mounted via app.route(), so use a wildcard
v1.all('/*', (c) => apiNotFound('Unknown v1 endpoint', c.req.raw));

// ═══════════════════════════════════════════════════════════════════════════
// Export
// ═══════════════════════════════════════════════════════════════════════════

export { v1 as v1Routes };
