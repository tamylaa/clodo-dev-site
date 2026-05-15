/**
 * Top navigation header component
 */

import { esc } from '../utils/escaping.mjs';
import { t } from '../../../i18n/index.mjs';
import { NAV_ITEMS } from '../../../config/page-nav.mjs';

export function buildHeader(meta, aiEngineStatus, authContext) {
  const isAuthenticated = Boolean(authContext?.isAuthenticated);
  const formatModeLabel = (mode) =>
    String(mode || '')
      .toLowerCase()
      .replace(/^[a-z]/, (m) => m.toUpperCase());

  // Auth-aware button: "Log Out" for authenticated users, "Sign Up" for visitors
  const authButton = isAuthenticated
    ? `<a href="${esc(authContext.logoutUrl || '/my/logout')}" class="icon-btn mysite-btn mysite-btn-primary" title="Log out" aria-label="Log Out" data-crawl-safe="false"><span class="btn-icon">↪</span><span class="btn-label">Log Out</span></a>`
    : `<a href="/my" class="icon-btn mysite-btn mysite-btn-primary" title="Connect your Google Search Console" aria-label="Sign Up" data-crawl-safe="false"><span class="btn-icon">⊕</span><span class="btn-label">Sign Up</span></a>`;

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

  const propertySelector =
    availableProperties.length > 1
      ? `<div class="property-selector-wrap">
      <label class="sr-only" for="property-selector">Choose active property</label>
      <select id="property-selector" class="property-selector" aria-label="Choose active property" data-change-action="switchProperty">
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

  const activePropertyBadge =
    !propertySelector && meta?.activePropertyDomain && meta.activePropertyDomain !== meta.siteDomain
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
    <button class="icon-btn" id="refresh-btn" data-action="triggerRefresh" data-crawl-safe="false" title="Pull fresh data & re-analyze" aria-label="Refresh data"><span class="btn-icon">⟳</span><span class="btn-label">Refresh</span></button>
    <div class="topbar-overflow">
      <button class="icon-btn" data-action="toggleOverflowMenu" data-crawl-safe="false" title="More actions" aria-label="More actions" aria-haspopup="true"><span class="btn-icon">\u22EF</span></button>
      <div class="overflow-menu is-hidden" id="overflow-menu">
        <a href="${settingsPath}" class="overflow-item" data-nav-target="settings" data-nav-source="overflow" data-nav-destination="${settingsPath}" data-crawl-safe="false">${settingsLabel}</a>
        <a href="${sharesPath}" class="overflow-item" data-nav-target="shares" data-nav-source="overflow" data-nav-destination="${sharesPath}" data-crawl-safe="false">${sharesLabel}</a>
        <a href="${NAV_ITEMS.refer.path}" class="overflow-item" data-nav-target="refer" data-nav-source="overflow" data-nav-destination="${NAV_ITEMS.refer.path}" data-crawl-safe="false">${NAV_ITEMS.refer.icon} Refer &amp; Earn</a>
        <a href="${billingPath}" class="overflow-item" data-nav-target="billing" data-nav-source="overflow" data-nav-destination="${billingPath}" data-crawl-safe="false">${billingLabel}</a>
        <button class="overflow-item" data-action="triggerContentCrawl" data-nav-target="scan-pages" data-nav-source="overflow" data-nav-destination="triggerContentCrawl" data-crawl-safe="false">🔍 Scan Pages</button>
        <button class="overflow-item" data-action="openExportMenu" data-nav-target="export-share" data-nav-source="overflow" data-nav-destination="openExportMenu" data-crawl-safe="false">↗ Export / Share</button>
      </div>
    </div>`;

  return `<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar" role="banner">
  <h1 class="sr-only">${esc(meta.productName || 'Visibility Engine')} dashboard for ${esc(meta.siteDomain || 'your site')}</h1>
  <div class="topbar-inner">
    <div class="topbar-left">
      <span class="logo" aria-hidden="true">◉</span>
      <span class="logo-text">${esc(meta.productName || 'Visibility Engine')}</span>
      <span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
    </div>
    <nav class="topbar-nav" role="tablist" aria-label="Dashboard views">
      <button class="nav-tab active" data-view="copilot" role="tab" aria-selected="true" aria-controls="view-copilot" id="tab-copilot" title="Your AI partner" aria-label="Copilot">
        <span class="nav-icon" aria-hidden="true">✦</span>
        <span class="nav-label">Copilot</span>
      </button>
      <button class="nav-tab" data-view="pulse" role="tab" aria-selected="false" aria-controls="view-pulse" id="tab-pulse" title="${esc(t('header.nav.overviewHint'))}" aria-label="Overview · ${esc(t('header.nav.overviewHint'))}">
        <span class="nav-icon" aria-hidden="true">◎</span> 
        <span class="nav-label">Overview</span>
      </button>
      <button class="nav-tab" data-view="action" role="tab" aria-selected="false" aria-controls="view-action" id="tab-action" title="${esc(t('header.nav.workHint'))}" aria-label="Work · ${esc(t('header.nav.workHint'))}">
        <span class="nav-icon" aria-hidden="true">▶</span> 
        <span class="nav-label">Work</span>
        <span class="nav-notification-dot is-hidden" id="action-notification-dot"></span>
      </button>
      <button class="nav-tab" data-view="explore" role="tab" aria-selected="false" aria-controls="view-explore" id="tab-explore" title="${esc(t('header.nav.deepDiveHint'))}" aria-label="Deep Dive · ${esc(t('header.nav.deepDiveHint'))}">
        <span class="nav-icon" aria-hidden="true">◈</span> 
        <span class="nav-label">Deep Dive</span>
      </button>
      <button class="nav-tab" data-view="loop" role="tab" aria-selected="false" aria-controls="view-loop" id="tab-loop" title="Adoption loop proof" aria-label="Adoption Loop">
        <span class="nav-icon" aria-hidden="true">L</span>
        <span class="nav-label">Loop</span>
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
      : '<button class="ai-status-dot ai-offline ai-status-btn" data-action="callFn" data-fn="showAiStatusHelp" data-arg1="' + esc(t('header.aiOfflineHelp')) + '" title="' + esc(t('header.aiOfflineAction')) + '" aria-label="' + esc(t('header.aiOfflineAction')) + '">⬡ AI</button>'
    }
      ${ownerButtons}
      <button class="icon-btn" data-action="toggleCockpitTheme" data-crawl-safe="false" title="Toggle appearance" aria-label="Toggle appearance"><span class="btn-icon">◐</span><span class="btn-label">Theme</span></button>
      ${authButton}
    </div>
  </div>
</header>`;
}
