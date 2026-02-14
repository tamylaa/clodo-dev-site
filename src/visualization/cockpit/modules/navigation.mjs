/**
 * Navigation & View Switching Module
 */

export function getNavigationCode() {
  return `
  window.switchView = function(view) {
    document.querySelectorAll('.view').forEach(function(v) {
      v.classList.remove('active');
      v.setAttribute('aria-hidden', 'true');
    });
    document.querySelectorAll('.nav-tab').forEach(function(t) {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    const el = document.getElementById('view-' + view);
    if (el) { el.classList.add('active'); el.removeAttribute('aria-hidden'); }
    const tab = document.querySelector('.nav-tab[data-view="' + view + '"]');
    if (tab) { tab.classList.add('active'); tab.setAttribute('aria-selected', 'true'); }

    // Lazy-load explore charts
    if (view === 'explore') {
      if (!window.__exploreLoaded) {
        renderExploreCharts();
        window.__exploreLoaded = true;
      } else {
        var currentDataHash = JSON.stringify(D.scatter || {}).length;
        if (window.__lastExploreDataHash !== currentDataHash) {
          renderExploreCharts();
          window.__lastExploreDataHash = currentDataHash;
        }
      }
    }

    // Auto-generate AI forecasts on first AI tab visit
    if (view === 'ai' && !window.__aiForecastsLoaded) {
      const forecastContainer = document.getElementById('ai-forecast-container');
      if (forecastContainer && forecastContainer.querySelector('.empty-state-card')) {
        generateForecasts();
        window.__aiForecastsLoaded = true;
      }
    }
  };

  window.toggleFullList = function() {
    const container = document.getElementById('full-list-container');
    const btn = document.querySelector('.expand-btn');
    if (container.style.display === 'none') {
      container.style.display = 'block';
      if (btn) btn.textContent = '15 more opportunities → Hide list';
    } else {
      container.style.display = 'none';
      if (btn) btn.textContent = '15 more opportunities → See all';
    }
  };

  window.filterOpportunities = function(filter) {
    const rows = document.querySelectorAll('.fl-row');
    const tabs = document.querySelectorAll('.filter-tab');

    tabs.forEach(tab => tab.classList.remove('active'));
    document.querySelector('[data-filter="' + filter + '"]').classList.add('active');

    rows.forEach(row => {
      if (filter === 'all') {
        row.style.display = 'grid';
      } else {
        row.style.display = row.getAttribute('data-severity') === filter ? 'grid' : 'none';
      }
    });
  };

  window.exitActionView = function() {
    document.getElementById('action-flow').style.display = 'none';
    document.getElementById('action-empty').style.display = '';
    window.switchView('pulse');
  };

  // ══════════════════════════════════════════════════════════════
  // ATTACH EVENT LISTENERS TO NAV TABS
  // ══════════════════════════════════════════════════════════════

  document.addEventListener('DOMContentLoaded', function() {
    const navButtons = document.querySelectorAll('.nav-tab');
    navButtons.forEach(function(button) {
      button.addEventListener('click', function(e) {
        e.preventDefault();
        const view = this.getAttribute('data-view');
        if (window.switchView && view) {
          window.switchView(view);
        }
      });
    });
  });
`;
}
