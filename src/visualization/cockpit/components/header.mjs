/**
 * Top navigation header component
 */

import { esc } from '../utils/escaping.mjs';
import { NAV_ITEMS } from '../../../config/page-nav.mjs';

export function buildHeader(meta, aiEngineStatus, authContext) {
  const isAuthenticated = Boolean(authContext?.isAuthenticated);
  const formatModeLabel = (mode) =>
    String(mode || '')
      .toLowerCase()
      .replace(/^[a-z]/, (m) => m.toUpperCase());

  // Auth-aware button: "Log Out" for authenticated users, "Sign Up" for visitors
  const authButton = isAuthenticated
    ? `<a href="${esc(authContext.logoutUrl || '/my/logout')}" class="icon-btn mysite-btn mysite-btn-primary" title="Log out" aria-label="Log Out"><span class="btn-icon">↪</span><span class="btn-label">Log Out</span></a>`
    : `<a href="/my" class="icon-btn mysite-btn mysite-btn-primary" title="Connect your Google Search Console" aria-label="Sign Up"><span class="btn-icon">⊕</span><span class="btn-label">Sign Up</span></a>`;

  const settingsPath = isAuthenticated ? NAV_ITEMS.settings.path : '/my';
  const sharesPath = isAuthenticated ? NAV_ITEMS.shares.path : '/my';
  const billingPath = isAuthenticated ? NAV_ITEMS.billing.path : '/my';
  const settingsLabel = isAuthenticated
    ? `${NAV_ITEMS.settings.icon} ${NAV_ITEMS.settings.label}`
    : `${NAV_ITEMS.settings.icon} Settings (Sign Up)`;
  const sharesLabel = isAuthenticated
    ? `${NAV_ITEMS.shares.icon} ${NAV_ITEMS.shares.label}`
    : `${NAV_ITEMS.shares.icon} Shares (Sign Up)`;
  const billingLabel = isAuthenticated
    ? `${NAV_ITEMS.billing.icon} ${NAV_ITEMS.billing.label}`
    : `${NAV_ITEMS.billing.icon} Billing (Sign Up)`;

  const availableProperties = Array.isArray(meta?.availableProperties)
    ? meta.availableProperties
      .filter((property) => property && (property.domain || property.siteUrl))
      .map((property) => ({
        siteUrl: property.siteUrl || property.domain,
        domain: property.domain || property.siteUrl,
      }))
    : [];
  const selectedPropertySiteUrl = meta?.activePropertySiteUrl || '';

  const propertySelector = availableProperties.length > 1
    ? `<div class="property-selector-wrap">
      <label class="sr-only" for="property-selector">Choose active property</label>
      <select id="property-selector" class="property-selector" aria-label="Choose active property" onchange="switchProperty(this.value)">
        ${availableProperties
      .map((property) => {
        const isSelected = selectedPropertySiteUrl
          ? property.siteUrl === selectedPropertySiteUrl
          : property.domain === meta?.activePropertyDomain;
        return `<option value="${esc(property.siteUrl)}"${isSelected ? ' selected' : ''}>${esc(property.domain)}</option>`;
      })
      .join('')}
      </select>
    </div>`
    : '';

  const activePropertyBadge = !propertySelector && meta?.activePropertyDomain && meta.activePropertyDomain !== meta.siteDomain
    ? `<span class="site-badge" title="Active property">${esc(meta.activePropertyDomain)}</span>`
    : '';
  const operatingModeBadge = meta?.operatingMode
    ? `<span class="site-badge mode-badge" title="${esc(meta.operatingModeRationale || 'Ranking mode profile')}">Mode: ${esc(meta.operatingModeLabel || formatModeLabel(meta.operatingMode))}</span>`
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
        <a href="${settingsPath}" class="overflow-item" data-nav-target="settings" data-nav-source="overflow" data-nav-destination="${settingsPath}">${settingsLabel}</a>
        <a href="${sharesPath}" class="overflow-item" data-nav-target="shares" data-nav-source="overflow" data-nav-destination="${sharesPath}">${sharesLabel}</a>
        <a href="${NAV_ITEMS.refer.path}" class="overflow-item" data-nav-target="refer" data-nav-source="overflow" data-nav-destination="${NAV_ITEMS.refer.path}">${NAV_ITEMS.refer.icon} Refer &amp; Earn</a>
        <a href="${billingPath}" class="overflow-item" data-nav-target="billing" data-nav-source="overflow" data-nav-destination="${billingPath}">${billingLabel}</a>
        <button class="overflow-item" onclick="triggerContentCrawl()" data-nav-target="scan-pages" data-nav-source="overflow" data-nav-destination="triggerContentCrawl">🔍 Scan Pages</button>
        <button class="overflow-item" onclick="openExportMenu()" data-nav-target="export-share" data-nav-source="overflow" data-nav-destination="openExportMenu">↗ Export / Share</button>
      </div>
    </div>`;

  return `<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar" role="banner">
  <div class="topbar-inner">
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
      <button class="nav-tab" data-view="growth" role="tab" aria-selected="false" aria-controls="view-growth" id="tab-growth">
        <span class="nav-icon" aria-hidden="true">⇗</span>
        <span class="nav-label">Growth</span>
      </button>
    </nav>
    <div class="topbar-right">
      ${operatingModeBadge}
      ${propertySelector}
      ${activePropertyBadge}
      ${aiEngineStatus?.available
      ? '<span class="ai-status-dot ai-online" title="AI Engine connected via ' +
      esc(aiEngineStatus.connectionMethod || 'http') +
      '" role="status">⬡ AI</span>'
      : '<span class="ai-status-dot ai-offline" title="AI Engine offline" role="status">⬡ AI</span>'
    }
      ${ownerButtons}
      <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle appearance" aria-label="Toggle appearance"><span class="btn-icon">◐</span><span class="btn-label">Theme</span></button>
      ${authButton}
    </div>
  </div>
</header>`;
}
