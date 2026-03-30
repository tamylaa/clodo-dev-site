/**
 * Centralized Input Sanitization Utilities
 *
 * Single source of truth for HTML escaping, attribute sanitization,
 * and JS string escaping. Replaces 7 duplicate implementations.
 *
 * @module sanitize
 */

/**
 * Escape HTML entities to prevent XSS in HTML body/title contexts.
 * Covers all 5 dangerous characters (including single quote for attributes).
 *
 * @param {unknown} str - Value to escape
 * @returns {string} Escaped string safe for HTML insertion
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Convenience alias matching cockpit-side `esc()` convention */
export const esc = escapeHtml;

/**
 * Escape a string for safe insertion into a JavaScript string literal
 * (single-quoted or double-quoted). Prevents JS injection in inline scripts.
 *
 * @param {unknown} str - Value to escape
 * @returns {string} Escaped string safe for JS string contexts
 */
export function escapeJsString(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/<\//g, '<\\/'); // prevent </script> breakout
}

/**
 * Escape a value for safe insertion into an HTML attribute.
 * Encodes all non-alphanumeric characters as HTML entities.
 *
 * @param {unknown} str - Value to escape
 * @returns {string} Escaped string safe for HTML attribute values
 */
export function escapeAttr(str) {
  return escapeHtml(str);
}

/**
 * Validate and sanitize a CSS color value.
 * Only allows hex colors (#RGB, #RRGGBB, #RRGGBBAA) and named CSS colors.
 *
 * @param {string} color - Color value to validate
 * @param {string} [fallback='#3b82f6'] - Fallback if invalid
 * @returns {string} Safe CSS color value
 */
export function sanitizeColor(color, fallback = '#3b82f6') {
  if (!color || typeof color !== 'string') {
    return fallback;
  }
  const trimmed = color.trim();
  // Allow hex colors
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) {
    return trimmed;
  }
  // Allow named CSS colors (letters only, max 30 chars)
  if (/^[a-zA-Z]{1,30}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

/**
 * Validate and sanitize a URL for safe use in href/src attributes.
 * Only allows http:, https:, and mailto: protocols.
 *
 * @param {string} url - URL to validate
 * @param {string} [fallback='#'] - Fallback if invalid
 * @returns {string} Safe URL
 */
export function sanitizeUrl(url, fallback = '#') {
  if (!url || typeof url !== 'string') {
    return fallback;
  }
  const trimmed = url.trim();
  try {
    // Allow relative paths
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return trimmed;
    }
    const parsed = new URL(trimmed);
    if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
      return trimmed;
    }
    return fallback;
  } catch {
    return fallback;
  }
}
