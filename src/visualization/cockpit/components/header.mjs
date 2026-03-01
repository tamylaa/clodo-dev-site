/**
 * Top navigation header component
 */

import { esc } from '../utils/escaping.mjs';
import { PLATFORM_DEFAULTS } from '../../../config/brand.mjs';

export function buildHeader(meta, aiEngineStatus, authContext) {
  // Auth-aware button: "Log Out" for authenticated users, "Sign Up" for visitors
  const authButton = authContext?.isAuthenticated
    ? `<a href="${esc(authContext.logoutUrl || '/my/logout')}" class="icon-btn mysite-btn" title="Log out" aria-label="Log Out" style="background:linear-gradient(135deg,var(--accent),#8b5cf6);color:#fff;border-color:transparent;"><span class="btn-icon">↪</span><span class="btn-label">Log Out</span></a>`
    : `<a href="/my" class="icon-btn mysite-btn" title="Connect your Google Search Console" aria-label="Sign Up" style="background:linear-gradient(135deg,var(--accent),#8b5cf6);color:#fff;border-color:transparent;"><span class="btn-icon">⊕</span><span class="btn-label">Sign Up</span></a>`;

  return `<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar" role="banner">
  <div class="topbar-left">
    <span class="logo" aria-hidden="true">◉</span>
    <span class="logo-text">${esc(meta.productName || PLATFORM_DEFAULTS.productName)}</span>
    <span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
  </div>
  <nav class="topbar-nav" role="tablist" aria-label="Dashboard views">
    <button class="nav-tab active" data-view="pulse" role="tab" aria-selected="true" aria-controls="view-pulse" id="tab-pulse">
      <span class="nav-icon" aria-hidden="true">◎</span> 
      <span class="nav-label">Pulse</span>
      <span class="nav-subtitle">Status</span>
    </button>
    <button class="nav-tab" data-view="action" role="tab" aria-selected="false" aria-controls="view-action" id="tab-action">
      <span class="nav-icon" aria-hidden="true">▶</span> 
      <span class="nav-label">Action</span>
      <span class="nav-subtitle">Today's Work</span>
      <span class="nav-notification-dot" id="action-notification-dot" style="display: none;"></span>
    </button>
    <button class="nav-tab" data-view="explore" role="tab" aria-selected="false" aria-controls="view-explore" id="tab-explore">
      <span class="nav-icon" aria-hidden="true">◈</span> 
      <span class="nav-label">Explore</span>
      <span class="nav-subtitle">Deep Dive</span>
    </button>
    <button class="nav-tab" data-view="ai" role="tab" aria-selected="false" aria-controls="view-ai" id="tab-ai">
      <span class="nav-icon" aria-hidden="true">⬡</span> 
      <span class="nav-label">AI</span>
      <span class="nav-subtitle">Ask Anything</span>
    </button>
  </nav>
  <div class="topbar-right">
    ${
      aiEngineStatus?.available
        ? '<span class="ai-status-dot ai-online" title="AI Engine connected via ' + esc(aiEngineStatus.connectionMethod || 'http') + '" role="status">⬡ AI</span>'
        : '<span class="ai-status-dot ai-offline" title="AI Engine offline" role="status">⬡ AI</span>'
    }
    <a href="/my/billing" class="icon-btn" title="Manage plan &amp; credits" aria-label="Billing"><span class="btn-icon">◈</span><span class="btn-label">Billing</span></a>
    <button class="icon-btn" onclick="triggerContentCrawl()" title="Scan pages for SEO issues" aria-label="Scan pages"><span class="btn-icon">🔍</span><span class="btn-label">Scan</span></button>
    <button class="icon-btn" id="refresh-btn" onclick="triggerRefresh()" title="Pull fresh data & re-analyze" aria-label="Refresh data"><span class="btn-icon">⟳</span><span class="btn-label">Refresh</span></button>
    <button class="icon-btn" onclick="openExportMenu()" title="Export / Share" aria-label="Export"><span class="btn-icon">↗</span><span class="btn-label">Export</span></button>
    <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle appearance" aria-label="Toggle appearance"><span class="btn-icon">◐</span><span class="btn-label">Theme</span></button>
    ${authButton}
  </div>
</header>`;
}
