/**
 * Cockpit Client-Side Scripts - FULLY MODULAR
 *
 * Complete refactored version with zero code duplication.
 * All code organized into focused modules in ./modules/
 *
 * Modules:
 * - theme.mjs - Dark/light theme toggle
 * - ui.mjs - UI helpers (toasts, copy, escaping, modals)
 * - api.mjs - API calls with retry & error handling
 * - keyboard.mjs - Keyboard shortcuts (1-4, ESC)
 * - navigation.mjs - View switching, filtering
 * - actions.mjs - Priority flows & action steps
 * - explore-charts.mjs - Chart rendering (sparklines, opportunity map, trends)
 * - ai.mjs - AI chat, content rewrites, forecasts
 * - export.mjs - Export/share functions
 * - lifecycle.mjs - Lifecycle funnel & metrics
 * - full-list.mjs - Full opportunities list toggle
 * - content-crawl.mjs - SEO content crawl trigger
 * - progress-notes.mjs - Progress note tracking
 * - impact-checkin.mjs - Impact check-in handlers
 */

import { getThemeCode } from './modules/theme.mjs';
import { getUICode } from './modules/ui.mjs';
import { getAPICode } from './modules/api.mjs';
import { getKeyboardCode } from './modules/keyboard.mjs';
import { getNavigationCode } from './modules/navigation.mjs';
import { getDelegatedEventsCode } from './modules/delegated-events.mjs';
import { getActionsModule } from './modules/actions.mjs';
import { getExploreChartsCode } from './modules/explore-charts.mjs';
import { getAICode } from './modules/ai.mjs';
import { getLifecycleCode } from './modules/lifecycle.mjs';
import { getFullListCode } from './modules/full-list.mjs';
import { getMissionTabsCode } from './modules/mission-tabs.mjs';
import { getProgressNotesCode } from './modules/progress-notes.mjs';
import { getProgressiveLoadingCode } from './modules/progressive-loading.mjs';
import { getPageSpeedCode } from './modules/pagespeed.mjs';
import { getPeriodToggleCode } from './modules/period-toggle.mjs';
import { getExportCode } from './modules/export.mjs';
import { getContentCrawlCode } from './modules/content-crawl.mjs';
import { getImpactCheckinCode } from './modules/impact-checkin.mjs';
import { getFreshnessPollCode } from './modules/freshness-poll.mjs';
import { getGuidedTourCode } from './modules/guided-tour.mjs';
import { getUpgradeNudgeCode } from './modules/upgrade-nudge.mjs';
import { getGrowthCode } from './modules/growth.mjs';
import { getFactorDrilldownCode } from './modules/factor-drilldown.mjs';
import { getDataHealthInteractionCode } from './modules/data-health-interaction.mjs';
import { getPageDetailPanelJS } from './components/page-detail-panel.mjs';

export function getCockpitJS() {
  return `
(function() {
  'use strict';

  const D = window.__cockpitData || {};
  const ranked = D.ranked || [];
  let currentPriority = null;
  let currentPageIndex = 0;
  let stepStates = {};

  // ═════════════════════════════════════════════════════════════
  // MODULAR CODE - All code is organized in ./modules/
  // NO code duplication - each function defined once
  // ═════════════════════════════════════════════════════════════

  // 1. THEME MODULE - Dark/light toggle
  ${getThemeCode()}

  // 2. UI MODULE - Toasts, modals, copy, escaping
  ${getUICode()}

  // 3. API MODULE - Fetch with retry & error handling
  ${getAPICode()}

  // 4. KEYBOARD MODULE - Keyboard shortcuts (1-4, ESC)
  ${getKeyboardCode()}

  // 5. NAVIGATION MODULE - View switching, filtering, full list toggle
  ${getNavigationCode()}

  // 5b. DELEGATED EVENTS - data-action routing (CSP-safe shell interactions)
  ${getDelegatedEventsCode()}

  // 6. ACTIONS MODULE - Priority flows, step management, task completion
  ${getActionsModule()}

  // 7. PROGRESSIVE LOADING - Prioritized content loading with skeletons
  ${getProgressiveLoadingCode()}

  // ═════════════════════════════════════════════════════════════
  // WIP MODULES - To be extracted
  // ═════════════════════════════════════════════════════════════

  // 7. EXPLORE CHARTS - Chart rendering, filtering, sparklines, trends
  ${getExploreChartsCode()}

  // 8. PAGESPEED MODULE - On-demand testing, trends, custom URLs
  ${getPageSpeedCode()}

  // 9. PERIOD TOGGLE MODULE - 7d/28d period switching for Pulse
  ${getPeriodToggleCode()}

  // 10. AI MODULE - Chat, content rewrites, forecasts
  ${getAICode()}

  // 11. EXPORT SHARE - Print, JSON export, URL sharing
  ${getExportCode()}

  // 12. CONTENT CRAWL - SEO content scanning trigger
  ${getContentCrawlCode()}

  // 13. LIFECYCLE FUNNEL - Action funnel metrics & effectiveness
  ${getLifecycleCode()}

  // 14. FULL LIST TOGGLE - Show/hide full opportunities list
  ${getFullListCode()}

  // 15. MISSION TABS - Top 5 priorities vs All recommendations with lazy loading
  ${getMissionTabsCode()}

  // 16. PROGRESS NOTES - Mid-task progress tracking
  ${getProgressNotesCode()}

  // 17. IMPACT CHECK-IN - Track measurement results
  ${getImpactCheckinCode()}

  // 18. FRESHNESS POLL - Non-intrusive "new data available" banner
  ${getFreshnessPollCode()}

  // 19. GUIDED TOUR - Demo cockpit interactive walkthrough
  ${getGuidedTourCode()}

  // 20. UPGRADE NUDGE - Contextual tier-limit prompts & 402 handling
  ${getUpgradeNudgeCode()}

  // 21. GROWTH TAB — 14-day generated plan, three paths
  ${getGrowthCode()}

  // 22. PAGE DETAIL PANEL — openPageDetail / closePageDetail (P1-7: bundled)
  ${getPageDetailPanelJS()}

  // 23. COPILOT FACTOR DRILLDOWN - click and keyboard handlers
  ${getFactorDrilldownCode()}

  // 24. DATA HEALTH INTERACTION - toggle and bucket expansion
  ${getDataHealthInteractionCode()}

  // ═════════════════════════════════════════════════════════════
  // INITIALIZATION - Start progressive loading
  // ═════════════════════════════════════════════════════════════

  // Initialize progressive loading on page load
  window.addEventListener('DOMContentLoaded', function() {
    if (window.initializeProgressiveLoading) {
      window.initializeProgressiveLoading();
    }
    // Phase D1: restore narrative-stack expansion preference from localStorage.
    try {
      var saved = localStorage.getItem('narrative-stack-expanded');
      if (saved === 'true') {
        var btn = document.querySelector('.narrative-stack .ns-toggle');
        if (btn && window.toggleNarrativeStack) {
          window.toggleNarrativeStack(btn);
        }
      }
    } catch (e) { /* best effort */ }

    // Auto-pilot: when the server flagged needs_attention, force the
    // narrative stack open so the user can't miss the diagnosis even if
    // they had it collapsed in a previous session.
    try {
      var sev = (window.__cockpitData && window.__cockpitData.diagnosis && window.__cockpitData.diagnosis.severity) || null;
      if (sev === 'needs_attention') {
        var ns = document.querySelector('.narrative-stack');
        if (ns && ns.getAttribute('data-expanded') === 'false') {
          var t = ns.querySelector('.ns-toggle');
          if (t && window.toggleNarrativeStack) window.toggleNarrativeStack(t);
        }
      }
    } catch (e) { /* best effort */ }

    // Auto-pilot: if the server returned stale-while-revalidate, show a
    // subtle "Refreshing" hint so the user knows new data is on the way.
    try {
      var m = (window.__cockpitData && window.__cockpitData.meta) || {};
      if (m.refreshing && window.showToast) {
        window.showToast('Refreshing in the background — latest data on the next load.', 'info');
      }
    } catch (e) { /* best effort */ }
  });

})();
`;
}
