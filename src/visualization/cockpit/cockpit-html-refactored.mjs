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
import { buildGrowthView } from './components/growth-view.mjs';
import { buildAgentView } from './components/agent-view.mjs';
import { buildAdoptionLoopView } from './components/adoption-loop-view.mjs';
import { buildCopilotView } from './components/copilot-view.mjs';
import { buildClinicalsNoteModal, buildAccessibilityDIV, buildMcpConfigModal } from './components/modals.mjs';
import { buildPageDetailPanel } from './components/page-detail-panel.mjs';
import { buildDebugOverlay } from './components/debug-overlay.mjs';
import { buildDataHealthStrip } from './components/data-health-strip.mjs';
import { buildClientDataJSON } from './utils/data-helpers.mjs';
import { extractBrandTokenDeltaCSS } from './utils/brand-css-delta.mjs';
import { esc } from './utils/escaping.mjs';
import { getCriticalCSS } from '../../utils/critical-css.mjs';
import { streamHTML, sectionChunk } from '../../utils/streaming-ssr.mjs';
import { NAV_ITEMS } from '../../config/page-nav.mjs';
import {
  brandCSSOverrides,
  brandScriptOverrides,
  getBrandFaviconHref,
  getBrandOgImageUrl,
} from '@internal/cloudflare-wl-platform/brand';

// ── Asset hashing for cache-busted external CSS/JS ───────────────────────
let _cssHash = null,
  _jsHash = null;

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
  if (!_cssHash) {
    _cssHash = fnv1a(getCockpitCSS());
  }
  return _cssHash;
}

function getJSHash() {
  if (!_jsHash) {
    _jsHash = fnv1a(getCockpitJS());
  }
  return _jsHash;
}

function getRelativeTime(timestamp) {
  if (!timestamp) {
    return 'recently';
  }
  const now = new Date();
  const then = new Date(timestamp);
  const diffMs = now - then;
  const diffHours = Math.floor(diffMs / TTL_MS.ONE_HOUR);
  const diffDays = Math.floor(diffHours / 24);

  if (diffHours < 1) {
    return 'just now';
  }
  if (diffHours < 24) {
    return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
  }
  return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
}

const MOBILE_FOOTER_TABS = [
  { view: 'copilot', icon: '✦', label: 'Copilot', subtitle: 'Your AI partner' },
  { view: 'pulse', icon: '◎', label: 'Overview', subtitle: 'Health & KPIs' },
  {
    view: 'action',
    icon: '▶',
    label: 'Work',
    subtitle: 'Fix & approve',
    notificationDotId: 'action-notification-dot-footer',
  },
  { view: 'loop', icon: 'L', label: 'Loop', subtitle: 'Proof' },
  { view: 'explore', icon: '◈', label: 'Deep Dive', subtitle: 'Analyze' },
];

function buildMobileFooterPrimaryTab(tab, isSelected = false) {
  return `<button class="nav-tab" data-view="${tab.view}" role="tab" id="tab-mobile-${tab.view}" aria-controls="view-${tab.view}" aria-selected="${isSelected ? 'true' : 'false'}" aria-label="${esc(tab.label)}: ${esc(tab.subtitle)}">
      <span class="nav-icon" aria-hidden="true">${esc(tab.icon)}</span>
      <span class="nav-label">${esc(tab.label)}</span>
      <span class="nav-subtitle">${esc(tab.subtitle)}</span>
      ${tab.notificationDotId ? `<span id="${tab.notificationDotId}" class="nav-notification-dot nav-notification-dot-footer is-hidden"></span>` : ''}
    </button>`;
}

function buildMobileFooterAuthTab(authContext) {
  if (authContext?.isAuthenticated) {
    return `<a href="${esc(NAV_ITEMS.settings.path)}" class="nav-tab mysite-footer-tab mysite-footer-tab-auth" aria-label="${esc(NAV_ITEMS.settings.label)}: Account settings">
      <span class="nav-icon" aria-hidden="true">${esc(NAV_ITEMS.settings.icon)}</span>
      <span class="nav-label">${esc(NAV_ITEMS.settings.label)}</span>
      <span class="nav-subtitle">Account</span>
    </a>`;
  }

  return `<a href="/my" class="nav-tab mysite-footer-tab mysite-footer-tab-signup" aria-label="Sign Up: connect Google Search Console">
      <span class="nav-icon" aria-hidden="true">⊕</span>
      <span class="nav-label">Sign Up</span>
      <span class="nav-subtitle">Connect</span>
    </a>`;
}

function buildMobileFooterNav(authContext) {
  return `<nav class="footer-nav" role="navigation" aria-label="Primary navigation (mobile)">
    <div class="footer-tablist" role="tablist" aria-label="Dashboard views (mobile)">
      ${MOBILE_FOOTER_TABS.map((tab, index) => buildMobileFooterPrimaryTab(tab, index === 0)).join('')}
    </div>
    ${buildMobileFooterAuthTab(authContext)}
  </nav>`;
}

function buildLazyViewPlaceholder(viewName, label) {
  const escapedView = esc(viewName);
  const escapedLabel = esc(label);
  const tabId = `tab-${escapedView}`;
  return `<main class="view view-${escapedView}" id="view-${escapedView}" role="tabpanel" aria-labelledby="${tabId}" aria-hidden="true" data-lazy-view="${escapedView}">
  <section class="lazy-view-placeholder" aria-live="polite" aria-busy="true">
    <div class="empty-state-card">
      <h2>${escapedLabel}</h2>
      <p>Fetching your data&hellip;</p>
    </div>
  </section>
</main>`;
}

function buildClientErrorAndRumScript(jsonData) {
  return `
var __errBeaconCount = 0;
window.onerror = function(msg, src, line, col, err) {
  if (__errBeaconCount >= 5) return;
  __errBeaconCount++;
  try { navigator.sendBeacon('/api/client-error', JSON.stringify({ msg: String(msg).slice(0,200), src: String(src).slice(0,100), line: line, col: col, stack: err && err.stack ? err.stack.slice(0,500) : '', ts: Date.now() })); } catch(e) {}
};

(function attachCockpitRumBeacon() {
  var rumSent = false;
  var metrics = {
    route: location.pathname,
    ts: Date.now(),
    navType: 'unknown',
    ttfbMs: null,
    fcpMs: null,
    lcpMs: null,
    ttiApproxMs: null,
  };

  function safeRound(v) {
    return Number.isFinite(v) ? Math.round(v) : null;
  }

  try {
    var navEntries = performance.getEntriesByType && performance.getEntriesByType('navigation');
    var nav = navEntries && navEntries[0] ? navEntries[0] : null;
    if (nav) {
      metrics.navType = String(nav.type || 'unknown');
      metrics.ttfbMs = safeRound(nav.responseStart);
    }
  } catch (e) {}

  try {
    var paintObserver = new PerformanceObserver(function(list) {
      var entries = list.getEntries();
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].name === 'first-contentful-paint' && metrics.fcpMs == null) {
          metrics.fcpMs = safeRound(entries[i].startTime);
        }
      }
    });
    paintObserver.observe({ type: 'paint', buffered: true });
  } catch (e) {}

  try {
    var lcpObserver = new PerformanceObserver(function(list) {
      var entries = list.getEntries();
      if (entries.length > 0) {
        var last = entries[entries.length - 1];
        metrics.lcpMs = safeRound(last.startTime);
      }
    });
    lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (e) {}

  function emitRum() {
    if (rumSent) return;
    rumSent = true;
    metrics.ttiApproxMs = safeRound(performance.now ? performance.now() : null);
    try {
      navigator.sendBeacon('/api/client-performance', JSON.stringify(metrics));
    } catch (e) {}
  }

  window.addEventListener('load', function() { setTimeout(emitRum, 0); }, { once: true });
  document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'hidden') emitRum();
  });
})();

window.__cockpitData = ${jsonData};
`;
}

export function buildCockpitHTML(d) {
  const jsonData = buildClientDataJSON(d);
  const cssHash = getCSSHash();
  const jsHash = getJSHash();
  const cspNonce = d?.cspNonce || null;
  const nonceAttr = cspNonce ? ` nonce="${esc(cspNonce)}"` : '';
  const title = esc(d.meta?.siteDomain || 'Analytics');
  const authContext = d.authContext || null;
  const injections = d.injections || {};
  const brand = d.meta?.branding || {};
  const lazyViewsEnabled = Boolean(d.meta?.cockpitLazyViewsEnabled);
  const rawBrandCss = brandCSSOverrides(brand);
  const brandCss = extractBrandTokenDeltaCSS(rawBrandCss) || rawBrandCss;
  const brandJs = brandScriptOverrides(brand);
  const faviconHref = getBrandFaviconHref(brand);
  const ogImageUrl = getBrandOgImageUrl(brand, '/og-image.png');

  return (
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(d.meta?.productName || 'Visibility Engine')} · ` +
    title +
    `</title>
  <link rel="icon" href="` +
    esc(faviconHref) +
    `">
  <meta property="og:type" content="website">
  <meta property="og:title" content="` +
    esc(d.meta?.productName || 'Visibility Engine') +
    ` · ` +
    title +
    `">
  <meta property="og:image" content="` +
    esc(ogImageUrl) +
    `">

  <!-- Critical CSS: inlined for instant first paint -->
  <style` +
    nonceAttr +
    `>` +
    getCriticalCSS() +
    `</style>
  ` +
    (brandCss ? `<style${nonceAttr}>${brandCss}</style>` : '') +
    `

  <!-- Full CSS: async-loaded via media swap (non-render-blocking) -->
  <!-- onload= attribute is blocked by nonce-CSP; use a nonce'd script for the media swap instead -->
  <link rel="stylesheet" id="ck-full-css" href="/cockpit.css?v=` +
    cssHash +
    `" media="print">
  <script` +
    nonceAttr +
    `>!function(){var l=document.getElementById('ck-full-css');l&&l.addEventListener('load',function(){l.media='all'});}();</script>
  <noscript><link rel="stylesheet" href="/cockpit.css?v=` +
    cssHash +
    `"></noscript>

  <link rel="preload" href="/cockpit.js?v=` +
    jsHash +
    `" as="script">
</head>
<body>

<noscript><div role="alert" class="noscript-warning">This dashboard requires JavaScript to display interactive charts and recommendations. Please enable JavaScript in your browser settings.</div></noscript>

` +
    buildAccessibilityDIV() +
    `

` +
    buildHeader(d.meta, d.aiEngineStatus, authContext) +
    `

` +
    buildDataHealthStrip(d) +
    `

` +
    (injections.afterHeader || '') +
    `

` +
    buildPulseView(d) +
    `

` +
    buildActionView(d) +
    `

  ` +
    buildAdoptionLoopView(d) +
    `

` +
    (lazyViewsEnabled
      ? buildLazyViewPlaceholder('explore', 'Explore view loading')
      : buildExploreView(d)) +
    `

` +
    buildAIView(d) +
    `

` +
    (lazyViewsEnabled
      ? buildLazyViewPlaceholder('growth', 'Growth view loading')
      : buildGrowthView(d)) +
    `

` +
    buildAgentView(d) +
    `

` +
    buildCopilotView(d) +
    `

<!-- Persistent Data Attribution Footer -->
<footer class="data-attribution-footer" id="data-attribution-footer">
  <!-- Mobile footer nav (visible ≤768px) -->
  ` +
    buildMobileFooterNav(authContext) +
    `

  <button class="data-attribution-btn" data-action="toggleDataAttribution" aria-label="Data sources and refresh info">
    <span class="data-attribution-icon">ⓘ</span>
  </button>
  <div class="data-attribution-tooltip" id="data-attribution-tooltip">
    <div class="data-attribution-content">
      <div class="data-sources">
        <strong>Data from:</strong> ${(d.siteStats?.connectedPlatforms || ['GSC', 'Cloudflare', 'AI Engine']).join(' · ')}
      </div>
      <div class="data-refresh">
        <strong>Refreshed:</strong> ${getRelativeTime(d.meta?.timestamp)}${d.consolidatedData?.metadata?.dataLagDays > 3 ? ' <span class="data-lag-warning">(data is ' + d.consolidatedData.metadata.dataLagDays + ' days behind — cron may have missed a run)</span>' : ''}
      </div>
      <div class="data-note">
        <span class="warning-icon">⚠</span> GSC data delayed 2–3 days — this is normal
      </div>
    </div>
  </div>
</footer>

` +
    buildClinicalsNoteModal() +
    buildMcpConfigModal() +
    buildPageDetailPanel() +
    `

<!-- Toast notifications -->
<div id="cockpit-toast" class="toast" role="status" aria-live="polite" aria-atomic="true"></div>

<!-- Export menu -->
<div class="export-menu is-hidden" id="export-menu" role="dialog" aria-modal="true" aria-label="Export and share" aria-hidden="true">
  <button data-action="exportPrint" data-crawl-safe="false">🖨️ Print / PDF</button>
  <button data-action="exportJSON" data-crawl-safe="false">📋 Export JSON</button>
  <button data-action="shareURL" data-crawl-safe="false">🔗 Copy Share Link</button>
  <button data-action="closeExportMenu">Cancel</button>
</div>

<!-- Celebration -->
<div id="celebration" class="celebration"></div>

` +
    buildDebugOverlay(d, { url: d.meta?.requestUrl, role: authContext?.role }) +
    `

<script` +
    nonceAttr +
    `>` +
    buildClientErrorAndRumScript(jsonData) +
    `</script>
<script` +
    nonceAttr +
    ` src="/cockpit.js?v=` +
    jsHash +
    `" defer></script>
` +
    (brandJs ? `\n<script${nonceAttr}>${brandJs}</script>` : '') +
    `

` +
    (injections.beforeBody || '') +
    `

</body>
</html>`
  );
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
  const options = isLegacy ? computeFnOrOptions || {} : maybeOptions || {};
  const { status = 200, headers = {} } = options;
  const cspNonce = options.cspNonce || null;
  const nonceAttr = cspNonce ? ` nonce="${esc(cspNonce)}"` : '';

  // For <head> chunk we only need meta + authContext — available in both paths
  const earlyMeta = isLegacy ? earlyMetaOrD : earlyMetaOrD;
  const authContext = earlyMeta.authContext || null;

  const cssHash = getCSSHash();
  const jsHash = getJSHash();
  const title = esc(earlyMeta.meta?.siteDomain || 'Analytics');
  const criticalCSS = getCriticalCSS();
  const earlyBrand = earlyMeta.meta?.branding || {};
  const rawBrandCss = brandCSSOverrides(earlyBrand);
  const brandCss = extractBrandTokenDeltaCSS(rawBrandCss) || rawBrandCss;
  const faviconHref = getBrandFaviconHref(earlyBrand);
  const ogImageUrl = getBrandOgImageUrl(earlyBrand, '/og-image.png');

  return streamHTML(
    async function* () {
      // ── Chunk 1: <head> with inlined critical CSS ──────────────────
      // This flushes IMMEDIATELY — browser starts fetching CSS/JS
      yield `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(earlyMeta.meta?.productName || 'Visibility Engine')} · ${title}</title>
  <link rel="icon" href="${esc(faviconHref)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(earlyMeta.meta?.productName || 'Visibility Engine')} · ${title}">
  <meta property="og:image" content="${esc(ogImageUrl)}">
  <style${nonceAttr}>${criticalCSS}</style>
  ${brandCss ? `<style${nonceAttr}>${brandCss}</style>` : ''}
  <!-- onload= attribute is blocked by nonce-CSP; use a nonce'd script for the media swap instead -->
  <link rel="stylesheet" id="ck-full-css" href="/cockpit.css?v=${cssHash}" media="print">
  <script${nonceAttr}>!function(){var l=document.getElementById('ck-full-css');l&&l.addEventListener('load',function(){l.media='all'});}();</script>
  <noscript><link rel="stylesheet" href="/cockpit.css?v=${cssHash}"></noscript>
  <link rel="preload" href="/cockpit.js?v=${jsHash}" as="script">
</head>
<body>`;

      // ── NOW compute: browser is already fetching CSS/JS in parallel ──
      const d = isLegacy ? earlyMetaOrD : computeFnOrOptions();
      const jsonData = buildClientDataJSON(d);
      const injections = d.injections || {};
      const lazyViewsEnabled = Boolean(d.meta?.cockpitLazyViewsEnabled);

      // ── Chunk 2: Accessibility + Header + Data Health ─────────────
      yield sectionChunk(
        'header',
        buildAccessibilityDIV() +
        '\n' +
        buildHeader(d.meta, d.aiEngineStatus, authContext) +
        '\n' +
        buildDataHealthStrip(d)
      );

      yield injections.afterHeader || '';

      // ── Chunk 3–6: View sections (each flushed independently) ──────
      yield sectionChunk('copilot', buildCopilotView(d));
      yield sectionChunk('pulse', buildPulseView(d));
      yield sectionChunk('action', buildActionView(d));
      yield sectionChunk('loop', buildAdoptionLoopView(d));
      yield sectionChunk(
        'explore',
        lazyViewsEnabled
          ? buildLazyViewPlaceholder('explore', 'Explore view loading')
          : buildExploreView(d)
      );
      yield sectionChunk('ai', buildAIView(d));
      yield sectionChunk(
        'growth',
        lazyViewsEnabled
          ? buildLazyViewPlaceholder('growth', 'Growth view loading')
          : buildGrowthView(d)
      );
      yield sectionChunk('agent', buildAgentView(d));

      // ── Chunk 7: Footer + modals + scripts ─────────────────────────
      yield `
<!-- Persistent Data Attribution Footer -->
<footer class="data-attribution-footer" id="data-attribution-footer">
  ${buildMobileFooterNav(authContext)}
  <button class="data-attribution-btn" data-action="toggleDataAttribution" aria-label="Data sources and refresh info">
    <span class="data-attribution-icon">ⓘ</span>
  </button>
  <div class="data-attribution-tooltip" id="data-attribution-tooltip">
    <div class="data-attribution-content">
      <div class="data-sources"><strong>Data from:</strong> ${(d.siteStats?.connectedPlatforms || ['GSC', 'Cloudflare', 'AI Engine']).join(' · ')}</div>
      <div class="data-refresh"><strong>Refreshed:</strong> ${getRelativeTime(d.meta?.timestamp)}${d.consolidatedData?.metadata?.dataLagDays > 3 ? ' <span class="data-lag-warning">(data is ' + d.consolidatedData.metadata.dataLagDays + ' days behind — cron may have missed a run)</span>' : ''}</div>
      <div class="data-note"><span class="warning-icon">⚠</span> GSC data delayed 2–3 days — this is normal</div>
    </div>
  </div>
</footer>

${buildClinicalsNoteModal()}
${buildMcpConfigModal()}
${buildPageDetailPanel()}

<div id="cockpit-toast" class="toast" role="status" aria-live="polite" aria-atomic="true"></div>
<div class="export-menu is-hidden" id="export-menu" role="dialog" aria-modal="true" aria-label="Export and share" aria-hidden="true">
  <button data-action="exportPrint" data-crawl-safe="false">🖨️ Print / PDF</button>
  <button data-action="exportJSON" data-crawl-safe="false">📋 Export JSON</button>
  <button data-action="shareURL" data-crawl-safe="false">🔗 Copy Share Link</button>
  <button data-action="closeExportMenu">Cancel</button>
</div>
<div id="celebration" class="celebration"></div>

${buildDebugOverlay(d, { url: d.meta?.requestUrl, role: authContext?.role })}

<script${nonceAttr}>
${buildClientErrorAndRumScript(jsonData)}
</script>
<script${nonceAttr} src="/cockpit.js?v=${jsHash}" defer></script>

${injections.beforeBody || ''}

</body>
</html>`;
    },
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } }
  );
}
