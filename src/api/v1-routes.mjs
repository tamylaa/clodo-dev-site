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
import { agentAuthMiddleware } from './agent-auth.mjs';
import { handleOpenAPISpec } from './openapi-spec.mjs';
import {
  apiOk, apiError, apiNotFound, apiBadRequest, apiPaginated,
} from '../utils/api-envelope.mjs';

// ── Lazy-loaded handlers (keep cold-start minimal) ──────────────────────
const loadCockpitData = () => import('../workers/cockpit-data-api.mjs');
const loadPayment     = () => import('../workers/payment-handler.mjs');
const loadAPIRoutes   = () => import('../workers/api-routes.mjs');
const loadAIGate      = () => import('../workers/ai-gate.mjs');
const loadHealth      = () => import('../workers/health-routes.mjs');
const loadSLI         = () => import('../observability/sli-slo.mjs');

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
  const from   = url.searchParams.get('from');
  const to     = url.searchParams.get('to');
  const period = url.searchParams.get('period');
  const page   = url.searchParams.get('page');
  const limit  = url.searchParams.get('limit');

  // Validate: ISO date (YYYY-MM-DD) or relative offset (-Nd)
  const isValidDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || /^-\d+d$/.test(v);
  const isValidPeriod = (v) => /^\d+d$/.test(v) && parseInt(v) <= 365;

  if (from && isValidDate(from)) params.set('from', from);
  if (to && (isValidDate(to) || to === 'now')) params.set('to', to);
  if (period && isValidPeriod(period)) params.set('period', period);
  if (page && /^\d+$/.test(page) && parseInt(page) >= 1) params.set('page', page);
  if (limit && /^\d+$/.test(limit) && parseInt(limit) >= 1 && parseInt(limit) <= 200) params.set('limit', limit);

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

// ── Cockpit Data ────────────────────────────────────────────────────────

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
