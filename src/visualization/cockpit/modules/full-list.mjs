/**
 * Cockpit Full List Module
 * Filter and search functionality for recommendations list
 * Note: This module is being migrated to mission-tabs.mjs pattern.
 * The toggleFullList function is deprecated as of mission-tabs implementation.
 */

export function getFullListCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // RECOMMENDATIONS LIST FILTERING
  // Used by both legacy full-list view and new mission-tabs "All" view
  // ══════════════════════════════════════════════════════════════

  // DEPRECATED: Old expand/collapse pattern - use mission tabs instead
  // Kept for backward compatibility during transition period
  window.toggleFullList = function() {
    console.warn('[DEPRECATED] toggleFullList is deprecated. Use mission tabs instead.');
    const container = document.getElementById('full-list-container');
    if (!container) return; // No-op if container doesn't exist
    const btn = document.querySelector('.expand-btn');
    const count = document.querySelectorAll('.fl-row').length - 3;
    const label = (count > 0 ? count : '') + ' more opportunities';
    if (container.style.display === 'none') {
      container.style.display = 'block';
      if (btn) btn.textContent = label + ' → Hide list';
    } else {
      container.style.display = 'none';
      if (btn) btn.textContent = label + ' → See all';
    }
  };

  // Filter functionality for recommendations list (used by All Recommendations tab)
  window.filterOpportunities = function(filter) {
    const rows = document.querySelectorAll('.fl-row');
    const tabs = document.querySelectorAll('.filter-tab');

    // Update active tab
    tabs.forEach(tab => tab.classList.remove('active'));
    document.querySelector(\`[data-filter="\${filter}"]\`).classList.add('active');

    // Apply combined filters
    window._activeSevFilter = filter;
    window._applyAllFilters();
  };

  // Search filter
  window.filterBySearch = function(query) {
    window._activeSearchQuery = (query || '').toLowerCase();
    window._applyAllFilters();
  };

  // Effort filter
  window.filterByEffort = function(effort) {
    window._activeEffortFilter = effort;
    window._applyAllFilters();
  };

  // Category filter
  window.filterByCategory = function(category) {
    window._activeCategoryFilter = category;
    window._applyAllFilters();
  };

  // Combined filter application
  window._activeSevFilter = 'all';
  window._activeSearchQuery = '';
  window._activeEffortFilter = 'all';
  window._activeCategoryFilter = 'all';

  window._applyAllFilters = function() {
    const rows = document.querySelectorAll('.fl-row');
    rows.forEach(function(row) {
      var showSev = window._activeSevFilter === 'all' || row.getAttribute('data-severity') === window._activeSevFilter;
      var showSearch = !window._activeSearchQuery || (row.querySelector('.fl-title')?.textContent || '').toLowerCase().includes(window._activeSearchQuery);
      var showEffort = window._activeEffortFilter === 'all' || row.getAttribute('data-effort') === window._activeEffortFilter;
      var showCategory = window._activeCategoryFilter === 'all' || row.getAttribute('data-category') === window._activeCategoryFilter;
      row.style.display = (showSev && showSearch && showEffort && showCategory) ? 'grid' : 'none';
    });
    // Show empty state if all rows are hidden
    var visibleCount = 0;
    rows.forEach(function(row) { if (row.style.display !== 'none') visibleCount++; });
    var emptyEl = document.getElementById('fl-empty-state');
    if (emptyEl) emptyEl.style.display = visibleCount === 0 ? 'block' : 'none';
  };
`;
}
