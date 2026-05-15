/**
 * Navigation & View Switching Module
 */

export function getNavigationCode() {
  return `
  function normalizeViewToken(raw) {
    var token = String(raw || '').replace(/^#/, '').trim().toLowerCase();
    if (!token) {
      return null;
    }
    if (token.indexOf('view-') === 0) {
      token = token.slice(5);
    }

    if (token === 'overview') {
      return 'pulse';
    }
    if (token === 'work') {
      return 'action';
    }
    if (token === 'deep-dive' || token === 'deepdive') {
      return 'explore';
    }

    if (['copilot', 'pulse', 'action', 'loop', 'explore', 'ai', 'growth', 'agent'].indexOf(token) >= 0) {
      return token;
    }
    return null;
  }

  function applyHashView() {
    var view = normalizeViewToken(window.location.hash);
    if (!view || !window.switchView) {
      return false;
    }
    window.__suppressHashSync = true;
    window.switchView(view);
    window.__suppressHashSync = false;
    return true;
  }

  window._loadLazyView = async function(view) {
    var el = document.getElementById('view-' + view);
    if (!el || !el.hasAttribute('data-lazy-view')) {
      return true;
    }

    if (el.getAttribute('data-lazy-loading') === '1') {
      return false;
    }

    el.setAttribute('data-lazy-loading', '1');
    try {
      var req = '/api/my/cockpit-view?view=' + encodeURIComponent(view);
      var site = new URLSearchParams(window.location.search || '').get('site');
      if (site) {
        req += '&site=' + encodeURIComponent(site);
      }

      var resp = await fetch(req, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!resp || !resp.ok) {
        throw new Error('Lazy view request failed: ' + (resp ? resp.status : 'no-response'));
      }

      var body = await resp.json();
      if (!body || typeof body.html !== 'string') {
        throw new Error('Invalid lazy view payload');
      }

      el.innerHTML = body.html;
      el.removeAttribute('data-lazy-view');
      return true;
    } catch (err) {
      if (window.showToast) {
        window.showToast('Could not load ' + view + ' view. Try Refresh.', 'warning');
      }
      return false;
    } finally {
      el.removeAttribute('data-lazy-loading');
    }
  };

  window._ensureDeepDiveViews = async function() {
    await Promise.all([window._loadLazyView('explore'), window._loadLazyView('growth')]);
  };

  window.switchView = async function(view, section) {
    if (view === 'explore') {
      await window._ensureDeepDiveViews();
    } else if (view === 'growth') {
      await window._loadLazyView('growth');
    }

    // Support both switchView('tab') and switchView('tab', 'section')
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
    // Mark all matching nav buttons (header + footer) as active
    document.querySelectorAll('.nav-tab[data-view="' + view + '"]').forEach(function(t) {
      t.classList.add('active');
      t.setAttribute('aria-selected', 'true');
    });

    // ── 3-Mode merged views ──────────────────────────────────────
    // Work mode = action + agent (show companion agent view)
    if (view === 'action') {
      var agentView = document.getElementById('view-agent');
      if (agentView) { agentView.classList.add('active'); agentView.removeAttribute('aria-hidden'); }
    }
    // Deep Dive mode = explore + ai + growth (show companion views)
    if (view === 'explore') {
      ['view-ai', 'view-growth'].forEach(function(id) {
        var comp = document.getElementById(id);
        if (comp) { comp.classList.add('active'); comp.removeAttribute('aria-hidden'); }
      });
    }

    // Dismiss notification dot when Work tab is clicked
    if (view === 'action') {
      dismissActionNotification();
      // Lazy-load AI learning panel
      if (window._loadAILearningOnce) window._loadAILearningOnce();
      // Lazy-load agent data (merged into Work mode)
      if (!window.__agentLoaded) {
        window._loadAgentData && window._loadAgentData();
      }
    }

    // Lazy-load explore charts (Deep Dive mode)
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
      // Lazy-load AI data (merged into Deep Dive mode)
      if (!window.__aiDataLoaded) {
        // Do not auto-fetch forecasts on tab entry: gated accounts can return 402.
        // Forecast generation remains user-driven via the explicit AI controls.
        window.loadContentRewrites && window.loadContentRewrites();
        window.__aiDataLoaded = true;
      }
      // Initialize AI chat on first Deep Dive visit
      if (!window.__aiChatInitialized) {
        initializeAIChat();
        window.__aiChatInitialized = true;
      }
      // Load growth plan (merged into Deep Dive mode)
      if (!window.__growthLoaded) {
        window.loadGrowthPlan && window.loadGrowthPlan();
        window.__growthLoaded = true;
      }
    }

    // Legacy: support direct switchView('ai'/'growth'/'agent') calls from cross-tab navigation
    if (view === 'ai' && !window.__aiDataLoaded) {
      // Keep first-enter AI bootstrap lightweight and avoid implicit forecast fetches.
      window.loadContentRewrites && window.loadContentRewrites();
      window.__aiDataLoaded = true;
    }
    if (view === 'ai' && !window.__aiChatInitialized) {
      initializeAIChat();
      window.__aiChatInitialized = true;
    }
    if (view === 'growth' && !window.__growthLoaded) {
      window.loadGrowthPlan && window.loadGrowthPlan();
      window.__growthLoaded = true;
    }
    if (view === 'agent' && !window.__agentLoaded) {
      window._loadAgentData && window._loadAgentData();
    }

    // Handle section scrolling after view switch
    if (section) {
      setTimeout(() => scrollToSection(view, section), 100);
    }

    // Apply cross-tab context if present
    if (window.__crossTabContext) {
      var queuedCrossTabContext = window.__crossTabContext;
      setTimeout(function() { _applyCrossTabContext(queuedCrossTabContext); }, 200);
      window.__crossTabContext = null;
    }

    // Keep URL hash in sync so links can deep-link reliably.
    if (!window.__suppressHashSync) {
      var nextHash = '#view-' + view;
      if (window.location.hash !== nextHash) {
        history.replaceState(null, '', nextHash);
      }
    }
  };

  // ══════════════════════════════════════════════════════════════
  // CROSS-TAB CONTEXT PASSING
  // ══════════════════════════════════════════════════════════════

  /**
   * Navigate to a view with context data that highlights/filters
   * relevant content on arrival. Solves the "tabs are islands" problem.
   *
   * Examples:
   *   switchViewWithContext('explore', 'keyword-opportunity', { highlightKeyword: 'cloudflare' })
   *   switchViewWithContext('action', null, { filterSeverity: 'critical' })
   *   switchViewWithContext('explore', 'traffic-trend', { highlightMetric: 'clicks' })
   */
  window.switchViewWithContext = function(view, section, context) {
    window.__crossTabContext = context || {};
    window.switchView(view, section);
  };

  // Convenience wrapper for delegated button/link actions that only need
  // a single metric highlight context value.
  window.switchViewWithMetric = function(view, section, metric) {
    window.switchViewWithContext(view, section, { highlightMetric: metric });
  };

  /**
   * Apply context data after a cross-tab navigation.
   * Highlights matching keywords, filters by severity, etc.
   */
  function _applyCrossTabContext(ctx) {
    if (!ctx || typeof ctx !== 'object') {
      return;
    }

    // Highlight a specific keyword in keyword tables
    if (ctx.highlightKeyword) {
      const keyword = ctx.highlightKeyword.toLowerCase();
      document.querySelectorAll('.kw-row').forEach(function(row) {
        var kwCell = row.querySelector('.kw-col-keyword');
        if (kwCell && kwCell.textContent.toLowerCase().includes(keyword)) {
          row.classList.add('nav-highlight');
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(function() { row.classList.remove('nav-highlight'); }, 3000);
        }
      });
    }

    // Auto-filter severity in action tab
    if (ctx.filterSeverity) {
      var filterBtn = document.querySelector('[data-filter="' + ctx.filterSeverity + '"]');
      if (filterBtn) filterBtn.click();
    }

    // Highlight a specific metric in KPI cards
    if (ctx.highlightMetric) {
      var cards = document.querySelectorAll('.kpi-card');
      cards.forEach(function(card) {
        var label = card.querySelector('.kpi-label');
        if (label && label.textContent.toLowerCase().includes(ctx.highlightMetric.toLowerCase())) {
          card.classList.add('nav-highlight');
          setTimeout(function() { card.classList.remove('nav-highlight'); }, 2500);
        }
      });
    }
  }

  // ══════════════════════════════════════════════════════════════
  // CROSS-TAB NAVIGATION SYSTEM
  // ══════════════════════════════════════════════════════════════

  window.scrollToSection = function(view, section) {
    const sectionId = getSectionId(view, section);
    const element = document.getElementById(sectionId);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // Add highlight effect
      element.classList.add('nav-highlight');
      setTimeout(() => element.classList.remove('nav-highlight'), 2000);
    }
  };

  window.getSectionId = function(view, section) {
    // Map logical section names to actual DOM IDs
    const sectionMap = {
      // Action tab sections
      'action': {
        'task-1': 'action-flow',
        'task-10': 'action-flow',
        'filter-ready': 'full-list-container',
        'full-list': 'full-list-container'
      },
      // Explore tab sections
      'explore': {
        'traffic-trend': 'explore-trend-chart',
        'keyword-opportunity': 'keyword-opportunity-chart',
        'domain-authority': 'explore-authority',
        'geo-opportunities': 'explore-geo',
        'page1-no-clicks': 'kw-table-p1-no-clicks'
      },
      // Pulse tab sections
      'pulse': {
        'kpi-strip': 'kpi-strip',
        'mini-trend': 'mini-trend-chart'
      },
      // AI tab sections
      'ai': {
        'chat': 'ai-chat-container',
        'rewrites': 'ai-rewrites-list',
        'forecasts': 'ai-forecast-container'
      }
    };
    return sectionMap[view]?.[section] || section;
  };

  // ══════════════════════════════════════════════════════════════
  // CROSS-TAB LINK GENERATION HELPERS
  // ══════════════════════════════════════════════════════════════

  window.createCrossTabLink = function(targetView, targetSection, linkText, options = {}) {
    const { className = 'cross-tab-link', icon = '→' } = options;
    const sectionArg = targetSection ? ' data-arg2="' + targetSection + '"' : '';

    return '<a href="#" class="' + className + '" data-action="callFn" data-fn="switchView" data-arg1="' + targetView + '"' + sectionArg + ' data-prevent-default="true" role="button">' +
           linkText + ' ' + icon +
           '</a>';
  };

  window.createActionTaskLink = function(taskId, taskName) {
    return createCrossTabLink('action', 'task-' + taskId, 'Start task: ' + taskName, { icon: '▶' });
  };

  window.createExploreKeywordLink = function(keyword) {
    const section = 'keyword-' + keyword.replace(/\s+/g, '-').toLowerCase();
    return createCrossTabLink('explore', section, 'See keyword in Explore', { icon: '◈' });
  };

  window.createFixThisLink = function(taskId) {
    return createCrossTabLink('action', 'task-' + taskId, '→ Fix this', { className: 'fix-link' });
  };

  // toggleFullList and filterOpportunities are defined in full-list.mjs

  window.exitActionView = function() {
    var actionFlow = document.getElementById('action-flow');
    var actionEmpty = document.getElementById('action-empty');
    if (actionFlow) {
      actionFlow.classList.remove('is-block');
      actionFlow.classList.add('is-hidden');
      actionFlow.style.display = 'none';
    }
    if (actionEmpty) {
      actionEmpty.classList.remove('is-hidden');
      actionEmpty.classList.add('is-block');
      actionEmpty.style.display = 'block';
    }
    // Stay on Action tab — don't switch to Pulse
  };

  // ══════════════════════════════════════════════════════════════
  // ACTION TAB NOTIFICATION SYSTEM
  // ══════════════════════════════════════════════════════════════

  window.updateActionNotification = function() {
    // Check if there are new recommendations that haven't been viewed
    const lastViewed = localStorage.getItem('lastViewedRecommendations') || '[]';
    const viewedIds = JSON.parse(lastViewed);
    
    // Get current recommendations from global data
    const currentRecs = (window.D?.recommendationBatches || [])
      .flatMap(batch => batch.recommendations || [])
      .filter(rec => rec.status !== 'completed' && rec.status !== 'dismissed');
    
    const currentIds = currentRecs.map(rec => rec.id).filter(Boolean);
    
    // Check if there are any unviewed recommendations
    const hasNewRecommendations = currentIds.some(id => !viewedIds.includes(id));
    
    const dot = document.getElementById('action-notification-dot');
    const footerDot = document.getElementById('action-notification-dot-footer');
    if (dot) { dot.style.display = hasNewRecommendations ? 'block' : 'none'; }
    if (footerDot) { footerDot.style.display = hasNewRecommendations ? 'block' : 'none'; }
  };

  window.dismissActionNotification = function() {
    // Mark all current recommendations as viewed
    const currentRecs = (window.D?.recommendationBatches || [])
      .flatMap(batch => batch.recommendations || [])
      .filter(rec => rec.status !== 'completed' && rec.status !== 'dismissed');
    
    const currentIds = currentRecs.map(rec => rec.id).filter(Boolean);
    
    // Update localStorage with current recommendation IDs
    localStorage.setItem('lastViewedRecommendations', JSON.stringify(currentIds));
    
    // Hide the notification dot
    const dot = document.getElementById('action-notification-dot');
    if (dot) {
      dot.style.display = 'none';
    }
  };

  // ══════════════════════════════════════════════════════════════
  // ATTACH EVENT LISTENERS TO NAV TABS
  // ══════════════════════════════════════════════════════════════

  function bindNavigationEvents() {
    const navButtons = document.querySelectorAll('.nav-tab');
    navButtons.forEach(function(button) {
      button.addEventListener('click', function(e) {
        const view = this.getAttribute('data-view');
        if (!view) { return; }
        e.preventDefault();
        if (window.switchView) {
          window.switchView(view);
        }
      });
    });

    // Initialize notification state on page load
    setTimeout(function() {
      window.updateActionNotification && window.updateActionNotification();
    }, 100);

    // Apply URL hash on first load (e.g. #view-action), falling back to Overview.
    setTimeout(function() {
      applyHashView();
    }, 0);

    // Keep view and hash bi-directionally in sync for browser navigation/share links.
    window.addEventListener('hashchange', function() {
      applyHashView();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindNavigationEvents, { once: true });
  } else {
    bindNavigationEvents();
  }
`;
}
