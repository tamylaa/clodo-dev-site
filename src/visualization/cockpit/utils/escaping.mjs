/**
 * HTML escaping and text manipulation utilities
 */

export function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Extract a plain string from an AI rewrite field that may be a nested object
 */
export function rwStr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') {
    return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
  }
  return String(v);
}

export function truncate(str, max) {
  if (!str || str.length <= max) return str || '';
  return str.substring(0, max - 1) + '…';
}
