/**
 * API Response Envelope — Consistent JSON response format for all API endpoints.
 *
 * Every API response follows this structure:
 *   {
 *     ok:    boolean,          — Quick success check
 *     data:  T | null,         — Payload on success
 *     error: string | null,    — Error message on failure
 *     meta:  { ... } | null,   — Pagination, timing, request context
 *   }
 *
 * This enables:
 *   - AI agents to parse responses without guessing the shape
 *   - Consistent error handling across all clients
 *   - Pagination metadata for list endpoints
 *   - Timing/debug info for observability
 *
 * Usage:
 *   import { apiOk, apiError, apiPaginated } from '../utils/api-envelope.mjs';
 *   return apiOk(data);
 *   return apiError('Not found', 404, request);
 *   return apiPaginated(items, { total: 100, page: 1, limit: 20 });
 *
 * @module utils/api-envelope
 */

import { CACHE_HEADERS } from '../config/api-constants.mjs';

// ── Success Responses ───────────────────────────────────────────────────

/**
 * Return a successful JSON response with consistent envelope.
 *
 * @template T
 * @param {T} data              — Response payload
 * @param {object} [options]
 * @param {number} [options.status=200]
 * @param {object} [options.meta]     — Additional metadata
 * @param {Request} [options.request] — For CORS headers
 * @param {string} [options.cacheControl] — Cache-Control header
 * @returns {Response}
 */
export function apiOk(data, { status = 200, meta, request, cacheControl } = {}) {
  const body = {
    ok: true,
    data,
    error: null,
    meta: meta || null,
  };

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': cacheControl || CACHE_HEADERS.API_DEFAULT,
  };

  if (request) {
    Object.assign(headers, corsHeaders(request));
  }

  return new Response(JSON.stringify(body), { status, headers });
}

/**
 * Return a paginated list response.
 *
 * @template T
 * @param {T[]} items
 * @param {object} pagination
 * @param {number} pagination.total    — Total items across all pages
 * @param {number} pagination.page     — Current page (1-based)
 * @param {number} pagination.limit    — Items per page
 * @param {object} [options]
 * @param {Request} [options.request]
 * @returns {Response}
 */
export function apiPaginated(items, { total, page, limit }, options = {}) {
  const totalPages = Math.ceil(total / limit);
  return apiOk(items, {
    ...options,
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    },
  });
}

// ── Error Responses ─────────────────────────────────────────────────────

/**
 * Return an error JSON response with consistent envelope.
 *
 * @param {string} message       — Human-readable error message
 * @param {number} [status=500]  — HTTP status code
 * @param {Request} [request]    — For CORS headers
 * @param {object} [options]
 * @param {string} [options.code]       — Machine-readable error code (e.g. 'RATE_LIMITED')
 * @param {string} [options.requestId]  — Request ID for tracing
 * @param {number} [options.retryAfter] — Seconds until retry (for 429)
 * @param {string} [options.upgradeUrl] — URL to upgrade plan (for 402/403)
 * @returns {Response}
 */
export function apiError(message, status = 500, request, options = {}) {
  const body = {
    ok: false,
    data: null,
    error: message,
    meta: {
      ...(options.code ? { code: options.code } : {}),
      ...(options.requestId ? { requestId: options.requestId } : {}),
      ...(options.retryAfter ? { retryAfter: options.retryAfter } : {}),
      ...(options.upgradeUrl ? { upgradeUrl: options.upgradeUrl } : {}),
    },
  };

  // Clean empty meta
  if (Object.keys(body.meta).length === 0) body.meta = null;

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': CACHE_HEADERS.NO_STORE,
  };

  if (options.retryAfter) {
    headers['Retry-After'] = String(options.retryAfter);
  }

  if (request) {
    Object.assign(headers, corsHeaders(request));
  }

  return new Response(JSON.stringify(body), { status, headers });
}

// ── Convenience Aliases ─────────────────────────────────────────────────

/** 201 Created */
export function apiCreated(data, options) {
  return apiOk(data, { status: 201, ...options });
}

/** 204 No Content */
export function apiNoContent(request) {
  const headers = { 'Cache-Control': CACHE_HEADERS.NO_STORE };
  if (request) Object.assign(headers, corsHeaders(request));
  return new Response(null, { status: 204, headers });
}

/** 400 Bad Request */
export function apiBadRequest(message, request) {
  return apiError(message, 400, request, { code: 'BAD_REQUEST' });
}

/** 401 Unauthorized */
export function apiUnauthorized(message = 'Unauthorized', request) {
  return apiError(message, 401, request, { code: 'UNAUTHORIZED' });
}

/** 403 Forbidden */
export function apiForbidden(message = 'Forbidden', request) {
  return apiError(message, 403, request, { code: 'FORBIDDEN' });
}

/** 404 Not Found */
export function apiNotFound(message = 'Not found', request) {
  return apiError(message, 404, request, { code: 'NOT_FOUND' });
}

/** 429 Rate Limited */
export function apiRateLimited(retryAfter, request) {
  return apiError(
    `Rate limited — try again in ${retryAfter} seconds`,
    429,
    request,
    { code: 'RATE_LIMITED', retryAfter }
  );
}

/** 402 Payment Required */
export function apiPaymentRequired(message, upgradeUrl, request) {
  return apiError(message, 402, request, { code: 'PAYMENT_REQUIRED', upgradeUrl });
}

// ── CORS (internal mirror of middleware) ─────────────────────────────────

function corsHeaders(request) {
  const origin = request?.headers?.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  };
}


// ── Legacy JSON Response Helpers ────────────────────────────────────────
// Drop-in replacements for the 6+ duplicate `jsonResp` / `jsonResponse`
// functions that were copy-pasted across route files.

/**
 * Simple JSON response — replaces the legacy `jsonResp(data, status)` pattern.
 * Use this for legacy routes that return raw JSON (no envelope).
 * New endpoints should prefer `apiOk` / `apiError` instead.
 *
 * @param {unknown} data       — Payload to JSON-serialize
 * @param {number}  [status=200] — HTTP status code
 * @param {Record<string, string>} [extraHeaders] — Additional headers to merge
 * @returns {Response}
 */
export function jsonResp(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  });
}

/**
 * JSON response with options object — replaces the legacy `jsonResponse(data, { status })` pattern.
 * Adds `Cache-Control: no-cache, no-store, must-revalidate` by default (matching legacy oauth/admin behavior).
 *
 * @param {unknown}  data           — Payload to JSON-serialize
 * @param {object}   [options]
 * @param {number}   [options.status=200] — HTTP status code
 * @param {Record<string, string>} [options.headers] — Extra headers to merge
 * @returns {Response}
 */
export function jsonResponse(data, options = {}) {
  const status = options.status || 200;
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      ...(options.headers || {}),
    },
  });
}
