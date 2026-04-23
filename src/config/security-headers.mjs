/**
 * Centralized HTTP security header policy for edge worker responses.
 *
 * Note: `unsafe-inline` remains in `script-src` and `style-src` because
 * several server-rendered product pages still use inline scripts/styles.
 * This is a controlled temporary exception while those surfaces are migrated.
 */

export const SECURITY_HEADERS = Object.freeze({
  X_CONTENT_TYPE_OPTIONS: 'nosniff',
  X_FRAME_OPTIONS: 'DENY',
  STRICT_TRANSPORT_SECURITY: 'max-age=31536000; includeSubDomains; preload',
  REFERRER_POLICY: 'strict-origin-when-cross-origin',
  PERMISSIONS_POLICY: 'camera=(), microphone=(), geolocation=()',
  X_XSS_PROTECTION: '0',
  CORS_ALLOW_METHODS: 'GET, POST, OPTIONS',
  CORS_ALLOW_HEADERS: 'Content-Type, Authorization, X-Requested-With',
});

export const CONTENT_SECURITY_POLICIES = Object.freeze({
  HTML: "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com https://static.cloudflareinsights.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  NON_HTML:
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
});

export function resolveContentSecurityPolicy(contentType = '') {
  const value = String(contentType || '').toLowerCase();
  if (value.includes('text/html')) {
    return CONTENT_SECURITY_POLICIES.HTML;
  }
  return CONTENT_SECURITY_POLICIES.NON_HTML;
}

/**
 * Build a CSP `frame-ancestors` directive value from a tenant's allowedEmbedOrigins list.
 * Returns `'none'` when the list is empty or invalid.
 *
 * Allowed entries: exact HTTPS origins or wildcard subdomain patterns.
 * Any entry that doesn't start with `https://` is rejected for security.
 *
 * @param {string[]} allowedEmbedOrigins
 * @returns {string} The frame-ancestors value, e.g. "'self' https://app.partner.com"
 */
export function buildFrameAncestors(allowedEmbedOrigins) {
  if (!Array.isArray(allowedEmbedOrigins) || allowedEmbedOrigins.length === 0) {
    return "'none'";
  }
  const safe = allowedEmbedOrigins
    .filter((o) => typeof o === 'string' && /^https:\/\//i.test(o.trim()))
    .map((o) => o.trim());
  if (safe.length === 0) {
    return "'none'";
  }
  return `'self' ${safe.join(' ')}`;
}

/**
 * Build the HTML Content-Security-Policy for an embeddable surface (e.g. /s/:token).
 * Replaces `frame-ancestors 'none'` with the tenant's allowed origins.
 *
 * Falls back to the default locked-down HTML CSP when no origins are configured.
 *
 * @param {string[]} allowedEmbedOrigins - From tenant.config.embed.allowedEmbedOrigins
 * @returns {string}
 */
export function resolveEmbedContentSecurityPolicy(allowedEmbedOrigins) {
  const frameAncestors = buildFrameAncestors(allowedEmbedOrigins);
  if (frameAncestors === "'none'") {
    return CONTENT_SECURITY_POLICIES.HTML;
  }
  return CONTENT_SECURITY_POLICIES.HTML.replace(
    "frame-ancestors 'none'",
    `frame-ancestors ${frameAncestors}`
  );
}
