/**
 * ETag Middleware — Content-based conditional requests for HTML & API responses.
 *
 * Adds ETag headers to responses and handles If-None-Match headers on
 * incoming requests, returning 304 Not Modified when content hasn't changed.
 *
 * Works at two levels:
 *   1. Hono middleware — `etagMiddleware()` wraps the response pipeline
 *   2. Manual helper — `withETag(response, request)` for ad-hoc use
 *
 * Uses the same FNV-1a hash algorithm as cockpit-assets.mjs for consistency.
 *
 * Usage (Hono middleware):
 *   import { etagMiddleware } from '../utils/etag.mjs';
 *   app.use('/cockpit', etagMiddleware());
 *
 * Usage (manual):
 *   import { withETag } from '../utils/etag.mjs';
 *   const response = new Response(html, { ... });
 *   return withETag(response, request);
 *
 * @module utils/etag
 */

// ── FNV-1a hash (same as cockpit-assets.mjs) ───────────────────────────

/**
 * Fast FNV-1a hash producing a compact base-36 string.
 * @param {string} str
 * @returns {string}
 */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

// ── ETag Application ────────────────────────────────────────────────────

/**
 * Add an ETag to a Response and check If-None-Match for 304.
 * Only processes text-based responses (text/html, application/json).
 *
 * @param {Response} response  — The original response
 * @param {Request} [request]  — The original request (for If-None-Match)
 * @param {object} [options]
 * @param {string} [options.prefix='e'] — ETag prefix for debugging
 * @param {boolean} [options.weak=false] — Use weak ETags (W/"...")
 * @returns {Promise<Response>}  — Either 304 or the original response with ETag
 */
export async function withETag(response, request, { prefix = 'e', weak = false } = {}) {
  // Only ETag successful, cacheable responses
  if (response.status < 200 || response.status >= 300) {return response;}
  if (response.headers.get('Cache-Control')?.includes('no-store')) {return response;}

  // Read body to hash — only for text content
  const ct = response.headers.get('Content-Type') || '';
  if (!ct.includes('text/') && !ct.includes('json') && !ct.includes('xml')) {
    return response;
  }

  const body = await response.text();
  const hash = fnv1a(body);
  const etag = weak ? `W/"${prefix}-${hash}"` : `"${prefix}-${hash}"`;

  // 304 check
  if (request) {
    const ifNoneMatch = request.headers.get('If-None-Match');
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          'ETag': etag,
          'Cache-Control': response.headers.get('Cache-Control') || '',
        },
      });
    }
  }

  // Clone headers, add ETag, return new Response with same body
  const newHeaders = new Headers(response.headers);
  newHeaders.set('ETag', etag);

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders,
  });
}

// ── Hono Middleware ─────────────────────────────────────────────────────

/**
 * Hono middleware that adds ETag support to responses.
 *
 * @param {object} [options]
 * @param {string} [options.prefix='h'] — ETag prefix
 * @param {boolean} [options.weak=false]
 * @returns {Function} Hono middleware
 */
export function etagMiddleware({ prefix = 'h', weak = false } = {}) {
  return async (c, next) => {
    await next();
    // Skip if already has ETag (e.g., static assets)
    if (c.res.headers.get('ETag')) {return;}
    c.res = await withETag(c.res, c.req.raw, { prefix, weak });
  };
}
