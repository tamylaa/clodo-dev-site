/**
 * Mission Tabs Module
 * Client-side tab switching and lazy loading for recommendations.
 *
 * **Features:**
 * - Tab navigation between "Top Priorities" (default) and "All Recommendations"
 * - Lazy loading: full list fetched only when user clicks "All" tab
 * - Client-side caching: subsequent visits to "All" tab are instant
 * - Error handling: retry mechanism for failed loads
 * - Skeleton loading states
 *
 * **Global Functions Exported:**
 * - `window.switchMissionTab(tabName)` - Switch between 'top5' and 'all' tabs
 * - `window._loadAllRecommendations()` - Internal: fetch and render full list
 * - `window._retryLoadRecommendations()` - User-triggered retry after error
 *
 * **Global State:**
 * - `window._allRecommendationsCache` - Cached API response (null until first load)
 * - `window._allRecommendationsLoading` - Boolean flag to prevent duplicate requests
 */

import { t } from '../../../i18n/index.mjs';
import { COCKPIT_UX } from '../../../config/cockpit-ux-constants.mjs';

export function getMissionTabsCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // MISSION TABS - TOP 5 vs ALL RECOMMENDATIONS
  // Client-side lazy loading with caching
  // ══════════════════════════════════════════════════════════════

  window._allRecommendationsCache = null;
  window._allRecommendationsLoading = false;
  window._missionSearchTimer = null;

  window.queueSearchFilter = function(query) {
    clearTimeout(window._missionSearchTimer);
    window._missionSearchTimer = setTimeout(function() {
      if (typeof window.filterBySearch === 'function') {
        window.filterBySearch(query);
      }
    }, ${COCKPIT_UX.missionSearchDebounceMs});
  };

  /**
   * Switch between mission tabs (top5 | all)
   */
  window.switchMissionTab = async function(tabName) {
    const tabs = document.querySelectorAll('.mission-tab');
    const contents = document.querySelectorAll('.mission-tab-content');
    
    // Update active tab visual state
    tabs.forEach(function(tab) {
      const isActive = tab.getAttribute('data-tab') === tabName;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    
    // Show corresponding content
    contents.forEach(function(content) {
      const isActive = content.getAttribute('data-tab-content') === tabName;
      content.style.display = isActive ? 'block' : 'none';
      content.setAttribute('aria-hidden', isActive ? 'false' : 'true');
    });

    // Lazy load all recommendations when switching to 'all' tab
    if (tabName === 'all') {
      await _loadAllRecommendations();
    }
  };

  // Auto-load recommendations if All tab is pre-selected by server render.
  if (document.querySelector('.mission-tab[data-tab="all"].active')) {
    _loadAllRecommendations();
  }

  /**
   * Lazy load full recommendations list with error boundary
   * Includes: timeout handling, retry logic, graceful degradation
   */
  async function _loadAllRecommendations() {
    // Return cached data if already loaded
    if (window._allRecommendationsCache) {
      _renderAllRecommendations(window._allRecommendationsCache);
      return;
    }

    // Prevent duplicate requests
    if (window._allRecommendationsLoading) {
      return;
    }

    window._allRecommendationsLoading = true;
    const loader = document.getElementById('all-recommendations-loader');
    const content = document.getElementById('all-recommendations-content');
    
    if (loader) loader.style.display = 'block';
    if (content) content.innerHTML = '';

    try {
      // Add timeout to prevent hanging requests
      const controller = new AbortController();
      const timeoutId = setTimeout(function() { controller.abort(); }, 10000); // 10s timeout

      const response = await fetch('/api/my/recommendations', {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        // Specific error messages for different status codes
        let errorMessage = 'Failed to load recommendations.';
        if (response.status === 401) {
          errorMessage = 'Session expired. Please refresh the page and log in again.';
        } else if (response.status === 404) {
          errorMessage = 'No recommendation data available. Try refreshing your dashboard.';
        } else if (response.status >= 500) {
          errorMessage = 'Server error. Our team has been notified.';
        }
        throw new Error(\`\${errorMessage} (HTTP \${response.status})\`);
      }

      const data = await response.json();
      
      // Validate response structure
      if (!data || !Array.isArray(data.ranked)) {
        throw new Error('Invalid response format from server');
      }
      
      // Cache the result
      window._allRecommendationsCache = data;
      
      // Render
      _renderAllRecommendations(data);
      
    } catch (error) {
      console.error('[MissionTabs] Failed to load all recommendations:', error);
      
      // Determine error type for user-friendly messaging
      let userMessage = 'Unable to load all recommendations.';
      let retryHint = 'Try again in a moment.';
      
      if (error.name === 'AbortError') {
        userMessage = 'Request timed out.';
        retryHint = 'Check your connection and try again.';
      } else if (error.message.includes('Session expired')) {
        userMessage = error.message;
        retryHint = 'Refresh the page to continue.';
      } else if (error.message.includes('No recommendation data')) {
        userMessage = error.message;
        retryHint = '';
      } else if (error.message.includes('Server error')) {
        userMessage = error.message;
        retryHint = 'Please try again later.';
      }
      
      if (content) {
        content.innerHTML = \`
          <div class="load-error" role="alert">
            <span class="error-icon" aria-hidden="true">⚠️</span>
            <p><strong>\${_htmlEscape(userMessage)}</strong></p>
            \${retryHint ? \`<p class="error-hint">\${_htmlEscape(retryHint)}</p>\` : ''}
            <button class="btn-secondary" data-action="_retryLoadRecommendations" aria-label="Retry loading recommendations">
              Retry
            </button>
          </div>
        \`;
      }
      
      // Report error to monitoring (if available)
      if (window._logError) {
        window._logError('mission_tabs_load_failed', { error: error.message });
      }
    } finally {
      window._allRecommendationsLoading = false;
      if (loader) loader.style.display = 'none';
    }
  }

  /**
   * Retry loading recommendations (clears cache and tries again)
   */
  window._retryLoadRecommendations = function() {
    window._allRecommendationsCache = null;
    _loadAllRecommendations();
  };

  /**
   * Render all recommendations into the DOM
   */
  function _renderAllRecommendations(data) {
    const content = document.getElementById('all-recommendations-content');
    if (!content) return;

    const ranked = data.ranked || [];
    const opportunities = data.opportunities || {};
    
    // Build filter tabs HTML
    const filterTabsHtml = \`
      <div class="filter-tabs">
        <button class="filter-tab active" data-filter="all" data-action="callFn" data-fn="filterOpportunities" data-arg1="all">
          All (\${ranked.length})
        </button>
        <button class="filter-tab" data-filter="critical" data-action="callFn" data-fn="filterOpportunities" data-arg1="critical">
          Critical (\${ranked.filter(function(p) { return p.severity === 'critical'; }).length})
        </button>
        <button class="filter-tab" data-filter="high" data-action="callFn" data-fn="filterOpportunities" data-arg1="high">
          High (\${ranked.filter(function(p) { return p.severity === 'high'; }).length})
        </button>
        <button class="filter-tab" data-filter="medium" data-action="callFn" data-fn="filterOpportunities" data-arg1="medium">
          Medium (\${ranked.filter(function(p) { return p.severity === 'medium'; }).length})
        </button>
        <button class="filter-tab" data-filter="low" data-action="callFn" data-fn="filterOpportunities" data-arg1="low">
          Low (\${ranked.filter(function(p) { return p.severity === 'low'; }).length})
        </button>
      </div>
    \`;

    // Build advanced filters HTML
    const categories = [...new Set(ranked.map(function(p) { return p.category || 'general'; }))];
    const advancedFiltersHtml = \`
      <div class="advanced-filters">
        <input type="text" class="af-search" id="af-search" placeholder="${t('action.searchTasksPlaceholder')}" data-input-action="callFn" data-fn="queueSearchFilter" />
        <select class="af-select" id="af-effort" data-change-action="callFn" data-fn="filterByEffort">
          <option value="all">All effort levels</option>
          <option value="low">Quick wins</option>
          <option value="medium">Standard tasks</option>
          <option value="high">Major projects</option>
        </select>
        <select class="af-select" id="af-category" data-change-action="callFn" data-fn="filterByCategory">
          <option value="all">All types</option>
          \${categories.map(function(cat) { return '<option value="' + _htmlEscape(cat) + '">' + _htmlEscape(cat.replace(/_/g, ' ')) + '</option>'; }).join('')}
        </select>
      </div>
    \`;

    // Build impact banner if applicable
    const impactBannerHtml = opportunities.stats?.totalPotentialClicks > 0 ? \`
      <div class="impact-kpi-banner">
        <span class="ikb-icon">🚀</span>
        <span class="ikb-text">Complete all → estimated <strong>+\${Math.round(opportunities.stats.totalPotentialClicks).toLocaleString()}</strong> clicks/month</span>
      </div>
    \` : '';

    // Build table header
    const tableHeaderHtml = \`
      <div class="fl-header">
        <div>Rank</div>
        <div>Sev</div>
        <div>Title</div>
        <div>Impact</div>
        <div>Time</div>
        <div>Pages</div>
        <div>Action</div>
      </div>
    \`;

    // Build table rows
    const tableRowsHtml = ranked.map(function(p, i) {
      const displayTitle = p.title && p.title.trim() ? p.title : 'Task #' + (i + 1);
      const sevDot = p.severity === 'critical' ? '🔴' : p.severity === 'high' ? '🟠' : p.severity === 'medium' ? '🟡' : '🟢';
      const sevLabel = (p.severity || 'low').charAt(0).toUpperCase() + (p.severity || 'low').slice(1);
      const effortVal = p.effort || 'medium';
      const catVal = p.category || 'general';
      const isActed = p.status === 'acted' || p.status === 'in-progress';
      const truncatedTitle = displayTitle.length > 50 ? displayTitle.substring(0, 50) + '...' : displayTitle;
      
      return \`
        <div class="fl-row" data-severity="\${_htmlEscape(p.severity)}" data-effort="\${_htmlEscape(effortVal)}" data-category="\${_htmlEscape(catVal)}" data-status="\${_htmlEscape(p.status || 'ready')}">
          <div class="fl-rank">#\${i + 1}</div>
          <div class="fl-severity" title="\${sevLabel} priority"><span class="fl-sev-dot">\${sevDot}</span></div>
          <div class="fl-title" title="\${_htmlEscape(displayTitle)}">\${_htmlEscape(truncatedTitle)}</div>
          <div class="fl-impact fl-impact-\${p.severity || 'low'}">\${sevLabel}</div>
          <div class="fl-time">\${_htmlEscape(p.effortTime || 'N/A')}</div>
          <div class="fl-pages">\${p.pageCount || 0}</div>
          <div class="fl-start">
            <button class="fl-share" data-stop-prop="true" data-action="callFn" data-fn="shareTask" data-arg1="\${_htmlEscape(p.id)}" title="Share" aria-label="Share task">📤</button>
            <button data-action="callFn" data-fn="startPriority" data-arg1="\${_htmlEscape(p.id)}">\${isActed ? 'Resume' : 'Start'}</button>
          </div>
        </div>
      \`;
    }).join('');

    const emptyStateHtml = \`
      <div class="fl-empty-state" id="fl-empty-state" style="display: none;">
        🔍 No matching tasks found
      </div>
    \`;

    // Assemble full HTML
    content.innerHTML = \`
      <div class="all-recommendations-wrapper">
        \${impactBannerHtml}
        \${filterTabsHtml}
        \${advancedFiltersHtml}
        <div class="full-list-table" id="full-list-table">
          \${tableHeaderHtml}
          \${tableRowsHtml}
          \${emptyStateHtml}
        </div>
      </div>
    \`;
  }

  /**
   * Simple HTML escape helper for client-side rendering
   */
  function _htmlEscape(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;');
  }
`;
}
