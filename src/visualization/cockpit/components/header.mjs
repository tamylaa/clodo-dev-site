/**
 * Top navigation header component
 */

import { esc } from '../utils/escaping.mjs';

export function buildHeader(meta, aiEngineStatus) {
  return `<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar" role="banner">
  <div class="topbar-left">
    <span class="logo" aria-hidden="true">◉</span>
    <span class="logo-text">Visibility Cockpit</span>
    <span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
  </div>
  <nav class="topbar-nav" role="tablist" aria-label="Dashboard views">
    <button class="nav-tab active" data-view="pulse" onclick="switchView('pulse')" role="tab" aria-selected="true" aria-controls="view-pulse" id="tab-pulse">
      <span class="nav-icon" aria-hidden="true">◎</span> Pulse
    </button>
    <button class="nav-tab" data-view="action" onclick="switchView('action')" role="tab" aria-selected="false" aria-controls="view-action" id="tab-action">
      <span class="nav-icon" aria-hidden="true">▶</span> Action
    </button>
    <button class="nav-tab" data-view="explore" onclick="switchView('explore')" role="tab" aria-selected="false" aria-controls="view-explore" id="tab-explore">
      <span class="nav-icon" aria-hidden="true">◈</span> Explore
    </button>
    <button class="nav-tab" data-view="ai" onclick="switchView('ai')" role="tab" aria-selected="false" aria-controls="view-ai" id="tab-ai">
      <span class="nav-icon" aria-hidden="true">⬡</span> AI
    </button>
  </nav>
  <div class="topbar-right">
    ${
      aiEngineStatus?.available
        ? '<span class="ai-status-dot ai-online" title="AI Engine connected via ' + esc(aiEngineStatus.connectionMethod || 'http') + '" role="status">⬡ AI</span>'
        : '<span class="ai-status-dot ai-offline" title="AI Engine offline" role="status">⬡ AI</span>'
    }
    <button class="icon-btn" onclick="triggerContentCrawl()" title="Scan pages for SEO issues" aria-label="Scan pages">🔍</button>
    <button class="icon-btn" onclick="triggerRefresh()" title="Pull fresh data & re-analyze" aria-label="Refresh data">⟳</button>
    <button class="icon-btn" onclick="openExportMenu()" title="Export / Share" aria-label="Export">↗</button>
    <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle dark mode" aria-label="Toggle dark mode">◐</button>
    <a href="/dashboard" class="icon-btn" title="Full dashboard (advanced)" aria-label="Full dashboard">⊞</a>
  </div>
</header>`;
}
