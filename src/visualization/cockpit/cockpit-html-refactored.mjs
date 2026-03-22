/**
 * Cockpit HTML Template — The Visibility Engine experience.
 * 
 * REFACTORED for modularity:
 * - Separated concerns (utils, components, views)
 * - Each view is a self-contained module
 * - Shared utilities for formatting, rendering, escaping
 * - Maintains all original functionality without any capability loss
 * 
 * Information architecture: Progressive disclosure ("onion peeling")
 *   Layer 1 (always visible): Health, KPIs, narrative, priorities, quick wins, progress
 *   Layer 2 (expand on demand): Deeper data sections with smart summaries
 * 
 * Four views:
 *   Pulse   – Glanceable overview with expandable depth
 *   Action  – Mission control + step-by-step guided task flow
 *   Explore – Data laboratory with card-based discovery
 *   AI      – Chat, rewrites, forecasts
 */

import { TTL_MS } from '../../config/ttl.mjs';

import { getCockpitCSS } from './cockpit-styles.mjs';
import { getCockpitJS } from './cockpit-scripts.mjs';
import { buildHeader } from './components/header.mjs';
import { buildPulseView } from './components/pulse-view.mjs';
import { buildActionView } from './components/action-view.mjs';
import { buildExploreView } from './components/explore-view.mjs';
import { buildAIView } from './components/ai-view.mjs';
import { buildClinicalsNoteModal, buildAccessibilityDIV } from './components/modals.mjs';
import { buildClientDataJSON } from './utils/data-helpers.mjs';
import { esc } from './utils/escaping.mjs';
import { getCriticalCSS } from '../../utils/critical-css.mjs';
import { streamHTML, sectionChunk } from '../../utils/streaming-ssr.mjs';

// ── Asset hashing for cache-busted external CSS/JS ───────────────────────
let _cssHash = null, _jsHash = null;

/** FNV-1a hash — fast, deterministic, same algo as cockpit-assets.mjs. */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function getCSSHash() {
  if (!_cssHash) {_cssHash = fnv1a(getCockpitCSS());}
  return _cssHash;
}

function getJSHash() {
  if (!_jsHash) {_jsHash = fnv1a(getCockpitJS());}
  return _jsHash;
}

function getRelativeTime(timestamp) {
  if (!timestamp) {return 'recently';}
  const now = new Date();
  const then = new Date(timestamp);
  const diffMs = now - then;
  const diffHours = Math.floor(diffMs / TTL_MS.ONE_HOUR);
  const diffDays = Math.floor(diffHours / 24);
  
  if (diffHours < 1) {return 'just now';}
  if (diffHours < 24) {return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;}
  return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
}

export function buildCockpitHTML(d) {
  const jsonData = buildClientDataJSON(d);
  const cssHash = getCSSHash();
  const jsHash = getJSHash();
  const title = esc(d.meta?.siteDomain || 'Analytics');
  const authContext = d.authContext || null;
  const injections = d.injections || {};

  // Auth-aware footer tab
  const footerAuthTab = authContext?.isAuthenticated
    ? `<a href="${esc(authContext.logoutUrl || '/my/logout')}" class="nav-tab mysite-footer-tab" style="text-decoration:none; background:var(--bg-card); color:var(--text-secondary); border-radius:8px; border:1px solid var(--border);">
      <span class="nav-icon" aria-hidden="true">↪</span>
      <span class="nav-label">Log Out</span>
    </a>`
    : `<a href="/my" class="nav-tab mysite-footer-tab" style="text-decoration:none; background:linear-gradient(135deg,var(--accent),#8b5cf6); color:#fff; border-radius:8px;">
      <span class="nav-icon" aria-hidden="true">⊕</span>
      <span class="nav-label">Sign Up</span>
    </a>`;
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(d.meta?.productName || 'Visibility Engine')} · ` + title + `</title>

  <!-- Critical CSS: inlined for instant first paint -->
  <style>` + getCriticalCSS() + `</style>

  <!-- Full CSS: async-loaded via media swap (non-render-blocking) -->
  <link rel="stylesheet" href="/cockpit.css?v=` + cssHash + `" media="print" onload="this.media='all'">
  <noscript><link rel="stylesheet" href="/cockpit.css?v=` + cssHash + `"></noscript>

  <link rel="preload" href="/cockpit.js?v=` + jsHash + `" as="script">
</head>
<body>

` + buildAccessibilityDIV() + `

` + buildHeader(d.meta, d.aiEngineStatus, authContext) + `

` + (injections.afterHeader || '') + `

` + buildPulseView(d) + `

` + buildActionView(d) + `

` + buildExploreView(d) + `

` + buildAIView(d) + `

<!-- Persistent Data Attribution Footer -->
<footer class="data-attribution-footer" id="data-attribution-footer">
  <!-- Mobile footer nav (visible ≤768px) -->
  <nav class="footer-nav" role="navigation" aria-label="Primary navigation (mobile)">
    <button class="nav-tab" data-view="pulse" role="tab" aria-selected="true">
      <span class="nav-icon" aria-hidden="true">◎</span>
      <span class="nav-label">Pulse</span>
    </button>
    <button class="nav-tab" data-view="action" role="tab" aria-selected="false">
      <span class="nav-icon" aria-hidden="true">▶</span>
      <span class="nav-label">Action</span>
      <span id="action-notification-dot-footer" class="nav-notification-dot" style="display:none; position: absolute; top:6px; right:10px; width:6px; height:6px; background:var(--danger); border-radius:50%; border:1px solid var(--bg-card);"></span>
    </button>
    <button class="nav-tab" data-view="explore" role="tab" aria-selected="false">
      <span class="nav-icon" aria-hidden="true">◈</span>
      <span class="nav-label">Explore</span>
    </button>
    <button class="nav-tab" data-view="ai" role="tab" aria-selected="false">
      <span class="nav-icon" aria-hidden="true">⬡</span>
      <span class="nav-label">AI</span>
    </button>
    ` + footerAuthTab + `
  </nav>

  <button class="data-attribution-btn" onclick="toggleDataAttribution()" aria-label="Data sources and refresh info">
    <span class="data-attribution-icon">ⓘ</span>
  </button>
  <div class="data-attribution-tooltip" id="data-attribution-tooltip">
    <div class="data-attribution-content">
      <div class="data-sources">
        <strong>Data from:</strong> ${(d.siteStats?.connectedPlatforms || ['GSC', 'Cloudflare', 'AI Engine']).join(' · ')}
      </div>
      <div class="data-refresh">
        <strong>Refreshed:</strong> ${getRelativeTime(d.meta?.timestamp)}${d.consolidatedData?.metadata?.dataLagDays > 3 ? ' <span style="color:var(--sev-high)">(data is ' + d.consolidatedData.metadata.dataLagDays + ' days behind — cron may have missed a run)</span>' : ''}
      </div>
      <div class="data-note">
        <span class="warning-icon">⚠</span> GSC data delayed 2–3 days — this is normal${d.wowDeltas?.dataQuality ? ' · WoW using ' + d.wowDeltas.dataQuality.recentDaysCount + '/7 recent days' : ''}
      </div>
    </div>
  </div>
</footer>

` + buildClinicalsNoteModal() + `

<!-- Toast notifications -->
<div id="cockpit-toast" class="toast" role="status" aria-live="polite" aria-atomic="true"></div>

<!-- Export menu -->
<div class="export-menu" id="export-menu" style="display:none">
  <button onclick="exportPrint()">🖨️ Print / PDF</button>
  <button onclick="exportJSON()">📋 Export JSON</button>
  <button onclick="shareURL()">🔗 Copy Share Link</button>
  <button onclick="closeExportMenu()">Cancel</button>
</div>

<!-- Celebration -->
<div id="celebration" class="celebration"></div>

<script>
window.onerror = function(msg, src, line, col, err) {
  try { navigator.sendBeacon('/api/client-error', JSON.stringify({ msg: String(msg).slice(0,200), src: String(src).slice(0,100), line: line, col: col, stack: err && err.stack ? err.stack.slice(0,500) : '', ts: Date.now() })); } catch(e) {}
};
window.__cockpitData = ` + jsonData + `;
</script>
<script src="/cockpit.js?v=` + jsHash + `" defer></script>

` + (injections.beforeBody || '') + `

</body>
</html>`;
}

/**
 * Streaming variant of buildCockpitHTML — sends <head> + critical CSS immediately
 * so the browser can start fetching resources while view sections render.
 *
 * Returns a Response (not a string). Callers should return the Response directly.
 *
 * @param {object} d - Same data shape as buildCockpitHTML
 * @param {object} [options]
 * @param {number} [options.status=200]
 * @param {Record<string, string>} [options.headers] - Additional response headers
 * @returns {Response} Streaming HTML response
 */
/**
 * Streaming HTML generator.
 *
 * Accepts two arguments instead of one:
 *   1. `earlyMeta` — lightweight metadata (meta, authContext, injections) available immediately
 *   2. `computeFn` — a callback that runs the heavy computeCockpitData pipeline.
 *      Called AFTER <head> + critical CSS have already been flushed to the browser,
 *      so the browser starts fetching external CSS/JS while we crunch numbers.
 *
 * Falls back to legacy "pass the full d object" style when computeFn is omitted
 * (used by tests and the non-streaming renderCockpit path).
 */
export function streamCockpitHTML(earlyMetaOrD, computeFnOrOptions, maybeOptions) {
  // Detect legacy usage: streamCockpitHTML(d, { status, headers })
  const isLegacy = typeof computeFnOrOptions !== 'function';
  const options = isLegacy ? (computeFnOrOptions || {}) : (maybeOptions || {});
  const { status = 200, headers = {} } = options;

  // For <head> chunk we only need meta + authContext — available in both paths
  const earlyMeta = isLegacy ? earlyMetaOrD : earlyMetaOrD;
  const authContext = earlyMeta.authContext || null;

  const cssHash = getCSSHash();
  const jsHash = getJSHash();
  const title = esc(earlyMeta.meta?.siteDomain || 'Analytics');
  const criticalCSS = getCriticalCSS();

  const footerAuthTab = authContext?.isAuthenticated
    ? `<a href="${esc(authContext.logoutUrl || '/my/logout')}" class="nav-tab mysite-footer-tab" style="text-decoration:none; background:var(--bg-card); color:var(--text-secondary); border-radius:8px; border:1px solid var(--border);">
      <span class="nav-icon" aria-hidden="true">↪</span>
      <span class="nav-label">Log Out</span>
    </a>`
    : `<a href="/my" class="nav-tab mysite-footer-tab" style="text-decoration:none; background:linear-gradient(135deg,var(--accent),#8b5cf6); color:#fff; border-radius:8px;">
      <span class="nav-icon" aria-hidden="true">⊕</span>
      <span class="nav-label">Sign Up</span>
    </a>`;

  return streamHTML(async function* () {
    // ── Chunk 1: <head> with inlined critical CSS ──────────────────
    // This flushes IMMEDIATELY — browser starts fetching CSS/JS
    yield `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(earlyMeta.meta?.productName || 'Visibility Engine')} · ${title}</title>
  <style>${criticalCSS}</style>
  <link rel="stylesheet" href="/cockpit.css?v=${cssHash}" media="print" onload="this.media='all'">
  <noscript><link rel="stylesheet" href="/cockpit.css?v=${cssHash}"></noscript>
  <link rel="preload" href="/cockpit.js?v=${jsHash}" as="script">
</head>
<body>`;

    // ── NOW compute: browser is already fetching CSS/JS in parallel ──
    const d = isLegacy ? earlyMetaOrD : computeFnOrOptions();
    const jsonData = buildClientDataJSON(d);
    const injections = d.injections || {};

    // ── Chunk 2: Accessibility + Header ────────────────────────────
    yield sectionChunk('header', buildAccessibilityDIV() + '\n' + buildHeader(d.meta, d.aiEngineStatus, authContext));

    yield injections.afterHeader || '';

    // ── Chunk 3–6: View sections (each flushed independently) ──────
    yield sectionChunk('pulse', buildPulseView(d));
    yield sectionChunk('action', buildActionView(d));
    yield sectionChunk('explore', buildExploreView(d));
    yield sectionChunk('ai', buildAIView(d));

    // ── Chunk 7: Footer + modals + scripts ─────────────────────────
    yield `
<!-- Persistent Data Attribution Footer -->
<footer class="data-attribution-footer" id="data-attribution-footer">
  <nav class="footer-nav" role="navigation" aria-label="Primary navigation (mobile)">
    <button class="nav-tab" data-view="pulse" role="tab" aria-selected="true">
      <span class="nav-icon" aria-hidden="true">◎</span>
      <span class="nav-label">Pulse</span>
    </button>
    <button class="nav-tab" data-view="action" role="tab" aria-selected="false">
      <span class="nav-icon" aria-hidden="true">▶</span>
      <span class="nav-label">Action</span>
      <span id="action-notification-dot-footer" class="nav-notification-dot" style="display:none; position: absolute; top:6px; right:10px; width:6px; height:6px; background:var(--danger); border-radius:50%; border:1px solid var(--bg-card);"></span>
    </button>
    <button class="nav-tab" data-view="explore" role="tab" aria-selected="false">
      <span class="nav-icon" aria-hidden="true">◈</span>
      <span class="nav-label">Explore</span>
    </button>
    <button class="nav-tab" data-view="ai" role="tab" aria-selected="false">
      <span class="nav-icon" aria-hidden="true">⬡</span>
      <span class="nav-label">AI</span>
    </button>
    ${footerAuthTab}
  </nav>
  <button class="data-attribution-btn" onclick="toggleDataAttribution()" aria-label="Data sources and refresh info">
    <span class="data-attribution-icon">ⓘ</span>
  </button>
  <div class="data-attribution-tooltip" id="data-attribution-tooltip">
    <div class="data-attribution-content">
      <div class="data-sources"><strong>Data from:</strong> ${(d.siteStats?.connectedPlatforms || ['GSC', 'Cloudflare', 'AI Engine']).join(' · ')}</div>
      <div class="data-refresh"><strong>Refreshed:</strong> ${getRelativeTime(d.meta?.timestamp)}${d.consolidatedData?.metadata?.dataLagDays > 3 ? ' <span style="color:var(--sev-high)">(data is ' + d.consolidatedData.metadata.dataLagDays + ' days behind — cron may have missed a run)</span>' : ''}</div>
      <div class="data-note"><span class="warning-icon">⚠</span> GSC data delayed 2–3 days — this is normal${d.wowDeltas?.dataQuality ? ' · WoW using ' + d.wowDeltas.dataQuality.recentDaysCount + '/7 recent days' : ''}</div>
    </div>
  </div>
</footer>

${buildClinicalsNoteModal()}

<div id="cockpit-toast" class="toast" role="status" aria-live="polite" aria-atomic="true"></div>
<div class="export-menu" id="export-menu" style="display:none">
  <button onclick="exportPrint()">🖨️ Print / PDF</button>
  <button onclick="exportJSON()">📋 Export JSON</button>
  <button onclick="shareURL()">🔗 Copy Share Link</button>
  <button onclick="closeExportMenu()">Cancel</button>
</div>
<div id="celebration" class="celebration"></div>

<script>
window.onerror = function(msg, src, line, col, err) {
  try { navigator.sendBeacon('/api/client-error', JSON.stringify({ msg: String(msg).slice(0,200), src: String(src).slice(0,100), line: line, col: col, stack: err && err.stack ? err.stack.slice(0,500) : '', ts: Date.now() })); } catch(e) {}
};
window.__cockpitData = ${jsonData};
</script>
<script src="/cockpit.js?v=${jsHash}" defer></script>

${injections.beforeBody || ''}

</body>
</html>`;
  }, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
}
