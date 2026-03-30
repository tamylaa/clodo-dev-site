/**
 * HTML escaping and text manipulation utilities
 *
 * `esc()` re-exported from the centralized sanitize module for
 * backward compatibility with existing cockpit component imports.
 */

export { esc } from '../../../utils/sanitize.mjs';

/**
 * Extract a plain string from an AI rewrite field that may be a nested object
 */
export function rwStr(v) {
  if (v == null) {
    return '';
  }
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'object') {
    return (
      v.suggested ||
      v.rewrite ||
      v.new ||
      v.text ||
      v.value ||
      v.content ||
      v.title ||
      v.description ||
      JSON.stringify(v)
    );
  }
  return String(v);
}

export function truncate(str, max) {
  if (!str || str.length <= max) {
    return str || '';
  }
  return str.substring(0, max - 1) + '…';
}
