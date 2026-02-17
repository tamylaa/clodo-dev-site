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
import { getActionsModule } from './modules/actions.mjs';
import { getExploreChartsCode } from './modules/explore-charts.mjs';
import { getAICode } from './modules/ai.mjs';
import { getExportCode } from './modules/export.mjs';
import { getLifecycleCode } from './modules/lifecycle.mjs';
import { getFullListCode } from './modules/full-list.mjs';
import { getContentCrawlCode } from './modules/content-crawl.mjs';
import { getProgressNotesCode } from './modules/progress-notes.mjs';
import { getProgressiveLoadingCode } from './modules/progressive-loading.mjs';
import { getPageSpeedCode } from './modules/pagespeed.mjs';
import { getPeriodToggleCode } from './modules/period-toggle.mjs';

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

  // 6. ACTIONS MODULE - Priority flows, step management, task completion
  ${getActionsModule()}

  // 7. PROGRESSIVE LOADING - Prioritized content loading with skeletons
  ${getProgressiveLoadingCode()}

  // ═════════════════════════════════════════════════════════════
  // WIP MODULES - To be extracted
  // ═════════════════════════════════════════════════════════════

  // 7. EXPLORE CHARTS - Chart rendering, filtering, sparklines, trends
  // ${getExploreChartsCode()}  /* temporarily disabled */

  // 8. PAGESPEED MODULE - On-demand testing, trends, custom URLs
  ${getPageSpeedCode()}

  // 9. PERIOD TOGGLE MODULE - 7d/28d period switching for Pulse
  ${getPeriodToggleCode()}

  // 10. AI MODULE - Chat, content rewrites, forecasts
  ${getAICode()}

  // 9. EXPORT SHARE - Print, JSON export, URL sharing
  // ${getExportCode()}  /* temporarily disabled */

  // 10. LIFECYCLE FUNNEL - Action funnel metrics & effectiveness
  // ${getLifecycleCode()}  /* temporarily disabled */

  // 11. FULL LIST TOGGLE - Show/hide full opportunities list
  // ${getFullListCode()}  /* temporarily disabled */

  // 12. CONTENT CRAWL - SEO content scanning trigger
  // ${getContentCrawlCode()}  /* temporarily disabled */

  // 13. PROGRESS NOTES - Mid-task progress tracking
  // ${getProgressNotesCode()}  /* temporarily disabled */

  // ═════════════════════════════════════════════════════════════
  // INITIALIZATION - Start progressive loading
  // ═════════════════════════════════════════════════════════════

  // Initialize progressive loading on page load
  window.addEventListener('DOMContentLoaded', function() {
    if (window.initializeProgressiveLoading) {
      window.initializeProgressiveLoading();
    }
  });

})();
`;
}
