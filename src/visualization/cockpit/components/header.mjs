/**
 * Top navigation header component
 */

import { esc } from '../utils/escaping.mjs';
import { NAV_ITEMS } from '../../../config/page-nav.mjs';

export function buildHeader(meta, aiEngineStatus, authContext) {
  // Auth-aware button: "Log Out" for authenticated users, "Sign Up" for visitors
  const authButton = authContext?.isAuthenticated
    ? `<a href="${esc(authContext.logoutUrl || '/my/logout')}" class="icon-btn mysite-btn" title="Log out" aria-label="Log Out" style="background:linear-gradient(135deg,var(--accent),#8b5cf6);color:#fff;border-color:transparent;"><span class="btn-icon">↪</span><span class="btn-label">Log Out</span></a>`
    : `<a href="/my" class="icon-btn mysite-btn" title="Connect your Google Search Console" aria-label="Sign Up" style="background:linear-gradient(135deg,var(--accent),#8b5cf6);color:#fff;border-color:transparent;"><span class="btn-icon">⊕</span><span class="btn-label">Sign Up</span></a>`;

  const activePropertyBadge = meta?.activePropertyDomain
    ? `<span class="site-badge" title="Active property">${esc(meta.activePropertyDomain)}</span>`
    : '';

  // In shared view, hide owner-only action buttons (scan, refresh, export, settings, shares, refer, billing)
  const isShared = authContext?.isSharedView;
  const ownerButtons = isShared
    ? ''
    : `
    <button class="icon-btn" id="refresh-btn" onclick="triggerRefresh()" title="Pull fresh data & re-analyze" aria-label="Refresh data"><span class="btn-icon">⟳</span><span class="btn-label">Refresh</span></button>
    <div class="topbar-overflow">
      <button class="icon-btn" onclick="toggleOverflowMenu()" title="More actions" aria-label="More actions" aria-haspopup="true"><span class="btn-icon">\u22EF</span></button>
      <div class="overflow-menu" id="overflow-menu" style="display:none;">
        <a href="${NAV_ITEMS.settings.path}" class="overflow-item" data-nav-target="settings" data-nav-source="overflow" data-nav-destination="${NAV_ITEMS.settings.path}">${NAV_ITEMS.settings.icon} ${NAV_ITEMS.settings.label}</a>
        <a href="${NAV_ITEMS.shares.path}" class="overflow-item" data-nav-target="shares" data-nav-source="overflow" data-nav-destination="${NAV_ITEMS.shares.path}">${NAV_ITEMS.shares.icon} ${NAV_ITEMS.shares.label}</a>
        <a href="${NAV_ITEMS.refer.path}" class="overflow-item" data-nav-target="refer" data-nav-source="overflow" data-nav-destination="${NAV_ITEMS.refer.path}">${NAV_ITEMS.refer.icon} Refer &amp; Earn</a>
        <a href="${NAV_ITEMS.billing.path}" class="overflow-item" data-nav-target="billing" data-nav-source="overflow" data-nav-destination="${NAV_ITEMS.billing.path}">${NAV_ITEMS.billing.icon} ${NAV_ITEMS.billing.label}</a>
        <button class="overflow-item" onclick="triggerContentCrawl()" data-nav-target="scan-pages" data-nav-source="overflow" data-nav-destination="triggerContentCrawl">🔍 Scan Pages</button>
        <button class="overflow-item" onclick="openExportMenu()" data-nav-target="export-share" data-nav-source="overflow" data-nav-destination="openExportMenu">↗ Export / Share</button>
      </div>
    </div>`;

  return `<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar" role="banner">
  <div class="topbar-left">
    <span class="logo" aria-hidden="true">◉</span>
    <span class="logo-text">${esc(meta.productName || 'Visibility Engine')}</span>
    <span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
  </div>
  <nav class="topbar-nav" role="tablist" aria-label="Dashboard views">
    <button class="nav-tab active" data-view="pulse" role="tab" aria-selected="true" aria-controls="view-pulse" id="tab-pulse">
      <span class="nav-icon" aria-hidden="true">◎</span> 
      <span class="nav-label">Pulse</span>
    </button>
    <button class="nav-tab" data-view="action" role="tab" aria-selected="false" aria-controls="view-action" id="tab-action">
      <span class="nav-icon" aria-hidden="true">▶</span> 
      <span class="nav-label">Action</span>
      <span class="nav-notification-dot" id="action-notification-dot" style="display: none;"></span>
    </button>
    <button class="nav-tab" data-view="explore" role="tab" aria-selected="false" aria-controls="view-explore" id="tab-explore">
      <span class="nav-icon" aria-hidden="true">◈</span> 
      <span class="nav-label">Explore</span>
    </button>
    <button class="nav-tab" data-view="ai" role="tab" aria-selected="false" aria-controls="view-ai" id="tab-ai">
      <span class="nav-icon" aria-hidden="true">⬡</span> 
      <span class="nav-label">AI</span>
    </button>
  </nav>
  <div class="topbar-right">
    ${activePropertyBadge}
    ${
      aiEngineStatus?.available
        ? '<span class="ai-status-dot ai-online" title="AI Engine connected via ' +
          esc(aiEngineStatus.connectionMethod || 'http') +
          '" role="status">⬡ AI</span>'
        : '<span class="ai-status-dot ai-offline" title="AI Engine offline" role="status">⬡ AI</span>'
    }
    ${ownerButtons}
    <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle appearance" aria-label="Toggle appearance"><span class="btn-icon">◐</span><span class="btn-label">Theme</span></button>
    ${authButton}
  </div>
</header>`;
}
