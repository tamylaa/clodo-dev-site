/**
 * Cockpit Static Asset Routes
 *
 * Serves CSS and JS as separate cacheable responses instead of inlining
 * them in every HTML response. Content is deterministic per deployment,
 * so aggressive caching with content-based ETags is safe.
 *
 * Benefits:
 *   - Browser caches CSS/JS across page loads (saves ~300 KB per visit)
 *   - CDN edge caches the assets globally
 *   - HTML responses shrink to just dynamic content (~15 KB)
 *   - 304 Not-Modified for repeat visits within same deployment
 */

import { getCockpitCSS } from '../visualization/cockpit/cockpit-styles.mjs';
import { getCockpitJS } from '../visualization/cockpit/cockpit-scripts.mjs';
import { TTL } from '../config/ttl.mjs';

// ── Lazy content + ETag cache (persists within Worker isolate) ───────────

let _css = null, _cssEtag = null;
let _js = null, _jsEtag = null;

/** FNV-1a hash — fast, deterministic, good distribution for ETags. */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function ensureCSS() {
  if (!_css) {
    _css = getCockpitCSS();
    _cssEtag = `"css-${fnv1a(_css)}"`;
  }
}

function ensureJS() {
  if (!_js) {
    _js = getCockpitJS();
    _jsEtag = `"js-${fnv1a(_js)}"`;
  }
}

// ── Route Handlers ───────────────────────────────────────────────────────

export function handleCockpitCSS(request) {
  ensureCSS();
  if (request.headers.get('If-None-Match') === _cssEtag) {
    return new Response(null, { status: 304 });
  }
  return new Response(_css, {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': `public, max-age=${TTL.STATIC_ASSET}, immutable`,
      'ETag': _cssEtag,
    }
  });
}

export function handleCockpitJS(request) {
  ensureJS();
  if (request.headers.get('If-None-Match') === _jsEtag) {
    return new Response(null, { status: 304 });
  }
  return new Response(_js, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': `public, max-age=${TTL.STATIC_ASSET}, immutable`,
      'ETag': _jsEtag,
    }
  });
}
