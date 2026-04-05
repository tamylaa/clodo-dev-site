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
  NON_HTML: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
});

export function resolveContentSecurityPolicy(contentType = '') {
  const value = String(contentType || '').toLowerCase();
  if (value.includes('text/html')) {
    return CONTENT_SECURITY_POLICIES.HTML;
  }
  return CONTENT_SECURITY_POLICIES.NON_HTML;
}
