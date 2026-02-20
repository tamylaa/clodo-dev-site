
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
  
  (function initTheme() {
    const saved = localStorage.getItem('cockpit-theme');
    if (saved === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  })();

  window.toggleCockpitTheme = function() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('cockpit-theme', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('cockpit-theme', 'dark');
    }
  };


  // 2. UI MODULE - Toasts, modals, copy, escaping
  
  var pendingNoteCallback = null;

  window.openNoteModal = function(title, callback) {
    document.getElementById('note-modal-title').textContent = title || 'Add a note';
    document.getElementById('note-modal-input').value = '';
    document.getElementById('note-modal').classList.add('open');
    document.getElementById('note-modal-input').focus();
    pendingNoteCallback = callback;
  };

  window.closeNoteModal = function() {
    document.getElementById('note-modal').classList.remove('open');
    pendingNoteCallback = null;
  };

  window.submitNote = function() {
    var text = document.getElementById('note-modal-input').value.trim();
    if (pendingNoteCallback) pendingNoteCallback(text);
    closeNoteModal();
  };

  function showToast(msg) {
    var el = document.getElementById('cockpit-toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(function() { el.classList.remove('show'); }, 3000);
  }
  window.showToast = showToast;

  function celebrate() {
    var container = document.getElementById('celebration');
    container.classList.add('active');
    container.innerHTML = '';
    var colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];
    for (var i = 0; i < 40; i++) {
      var conf = document.createElement('div');
      conf.className = 'confetti';
      conf.style.left = (Math.random() * 100) + '%';
      conf.style.top = '-10px';
      conf.style.background = colors[Math.floor(Math.random() * colors.length)];
      conf.style.animationDelay = (Math.random() * 0.5) + 's';
      conf.style.animationDuration = (1 + Math.random()) + 's';
      container.appendChild(conf);
    }
    setTimeout(function() { container.classList.remove('active'); container.innerHTML = ''; }, 2500);
  }
  window.celebrate = celebrate;

  window.copyText = function(btn, text) {
    navigator.clipboard.writeText(text).then(function() {
      var orig = btn.textContent;
      btn.textContent = '✓ Copied';
      setTimeout(function() { btn.textContent = orig; }, 1500);
    }).catch(function() {
      showToast('Copy failed — try manually');
    });
  };

  window.copySibling = function(btn) {
    var container = btn.closest('.apc-compare');
    var box = container ? container.querySelector('.apc-compare-box') : null;
    if (!box) {
      var parent = btn.parentElement;
      box = parent ? parent.querySelector('pre, .apc-code-block') : null;
    }
    if (!box && btn.parentElement) {
      var rwParent = btn.closest('.ai-rw-after');
      if (rwParent) {
        var clone = rwParent.cloneNode(true);
        var btns = clone.querySelectorAll('button');
        btns.forEach(function(b) { b.remove(); });
        var text = clone.textContent.trim();
        if (text) {
          navigator.clipboard.writeText(text).then(function() {
            var orig = btn.textContent;
            btn.textContent = '✓ Copied';
            setTimeout(function() { btn.textContent = orig; }, 1500);
          }).catch(function() {
            showToast('Copy failed — try manually');
          });
          return;
        }
      }
    }
    var text = box ? box.textContent.trim() : '';
    if (!text) { showToast('Nothing to copy'); return; }
    navigator.clipboard.writeText(text).then(function() {
      var orig = btn.textContent;
      btn.textContent = '✓ Copied';
      setTimeout(function() { btn.textContent = orig; }, 1500);
    }).catch(function() {
      showToast('Copy failed — try manually');
    });
  };

  function escH(s) { 
    var d = document.createElement('div'); 
    d.textContent = s || ''; 
    return d.innerHTML; 
  }
  window.escH = escH;

  function rwStr(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
    return String(v);
  }
  window.rwStr = rwStr;

  window.toggleDataAttribution = function() {
    var tooltip = document.getElementById('data-attribution-tooltip');
    if (tooltip) {
      tooltip.classList.toggle('show');
    }
  };

  window.toggleSiteHealthPanel = function() {
    var panel = document.getElementById('site-health-drilldown');
    var card = panel ? panel.closest('.site-health-card') : null;
    var trigger = card ? card.querySelector('.sh-card-clickable') : null;
    if (!panel) return;
    var isOpen = panel.style.display !== 'none';
    panel.style.display = isOpen ? 'none' : 'block';
    if (trigger) trigger.setAttribute('aria-expanded', String(!isOpen));
    var hint = card ? card.querySelector('.sh-expand-hint') : null;
    if (hint) hint.textContent = isOpen ? '▾' : '▴';
  };

  // ── Weekly Mission: Inline Expansion ──────────────────────────
  window.expandWeeklyMission = function(taskId) {
    var panel = document.getElementById('wm-expand-' + taskId);
    var btn = document.getElementById('wm-start-' + taskId);
    if (!panel) return;
    var isOpen = panel.style.display !== 'none';
    panel.style.display = isOpen ? 'none' : 'block';
    if (btn) btn.textContent = isOpen ? 'Start this task' : 'Collapse';
    // Persist expanded state
    try { localStorage.setItem('wm-expanded-' + taskId, String(!isOpen)); } catch(e) {}
    // Notify backend on FIRST expand (start action → captures baseline)
    if (!isOpen) {
      var startedKey = 'wm-started-' + taskId;
      try {
        if (!localStorage.getItem(startedKey)) {
          localStorage.setItem(startedKey, Date.now().toString());
          fetch('/dashboard/actions/start/' + encodeURIComponent(taskId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'weekly-mission', description: 'Started from weekly mission card' })
          }).catch(function() { /* silent — best-effort */ });
        }
      } catch(e) {}
    }  };

  // ── Weekly Mission: Mark Complete ─────────────────────────────
  window.completeWeeklyMission = function(taskId) {
    var section = document.querySelector('.weekly-mission[data-task-id="' + taskId + '"]');
    if (!section) return;
    // Store completion in localStorage
    var weekKey = _getWeekKey();
    var state = _loadWeekState(weekKey);
    state.completed.push(taskId);
    _saveWeekState(weekKey, state);

    // Notify backend: mark recommendation as completed (triggers impact tracking)
    fetch('/dashboard/actions/complete/' + encodeURIComponent(taskId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: 'Completed via weekly mission card' })
    }).catch(function() { /* silent */ });

    // Sync weekly state to KV for cross-device persistence
    fetch('/dashboard/weekly-mission/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekKey: weekKey, completed: state.completed })
    }).catch(function() { /* silent */ });

    // Animate out
    section.style.transition = 'opacity 0.3s, transform 0.3s';
    section.style.opacity = '0';
    section.style.transform = 'translateY(-20px)';
    setTimeout(function() {
      if (typeof showToast === 'function') showToast('Task marked complete! 🎉');
      location.reload();
    }, 400);
  };

  // ── Weekly Mission: State Persistence ─────────────────────────
  function _getWeekKey() {
    var now = new Date();
    var dayOfWeek = now.getDay();
    var mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    var monday = new Date(now.getTime() + mondayOffset * 86400000);
    return 'wm-week-' + monday.toISOString().split('T')[0];
  }
  function _loadWeekState(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : { completed: [] };
    } catch(e) { return { completed: [] }; }
  }
  function _saveWeekState(key, state) {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch(e) {}
  }

  // Infer which metrics a task category is expected to impact
  function _inferImpactedMetrics(category) {
    var map = {
      snippet_optimization: ['ctr', 'clicks'],
      meta_description: ['ctr', 'clicks'],
      title_tag: ['ctr', 'clicks'],
      content_optimization: ['impressions', 'position', 'clicks'],
      content_creation: ['impressions', 'position'],
      technical_seo: ['impressions', 'position'],
      indexing: ['impressions'],
      internal_linking: ['position', 'impressions'],
      backlinks: ['position', 'impressions']
    };
    return map[category] || ['clicks', 'impressions'];
  }

  // ── Weekly Mission: KV Sync Hydration ─────────────────────────
  // Merge KV-stored state with localStorage on page load
  // This enables cross-device progress sync.
  (function syncWeeklyMissionFromKV() {
    fetch('/dashboard/weekly-mission/state')
      .then(function(r) { return r.ok ? r.json() : null; })
      .then(function(data) {
        if (!data || !data.success || !data.state) return;
        var weekKey = _getWeekKey();
        var local = _loadWeekState(weekKey);
        var kv = data.state;
        // Merge: union of completed arrays
        var merged = new Set(local.completed.concat(kv.completed || []));
        var mergedArr = Array.from(merged);
        if (mergedArr.length > local.completed.length) {
          // KV had completions we didn't know about — update localStorage
          local.completed = mergedArr;
          _saveWeekState(weekKey, local);
          // Re-hydrate the UI with updated state
          window.__weeklyMissionKVSynced = true;
        }
      })
      .catch(function() { /* silent — offline or API unavailable */ });
  })();

  // Hydrate expansion state on load
  document.querySelectorAll('.weekly-mission[data-task-id]').forEach(function(section) {
    var taskId = section.getAttribute('data-task-id');
    try {
      if (localStorage.getItem('wm-expanded-' + taskId) === 'true') {
        var panel = document.getElementById('wm-expand-' + taskId);
        var btn = document.getElementById('wm-start-' + taskId);
        if (panel) panel.style.display = 'block';
        if (btn) btn.textContent = 'Collapse';
      }
    } catch(e) {}
  });

  // Hydrate weekly mission completion state from localStorage before card is shown.
  // This prevents the flash of "1 of 3" when user already completed tasks.
  (function hydrateWeeklyMissionState() {
    try {
      var weekKey = _getWeekKey();
      var state = _loadWeekState(weekKey);
      if (!state.completed || state.completed.length === 0) return;

      var missionContainer = document.getElementById('priority-cards-container');
      if (!missionContainer) return;

      var currentSection = missionContainer.querySelector('.weekly-mission[data-task-id]');
      if (!currentSection) return;

      var currentTaskId = currentSection.getAttribute('data-task-id');
      var isCurrentCompleted = state.completed.indexOf(currentTaskId) >= 0;

      // Update progress dots
      var dots = currentSection.querySelectorAll('.wm-dot');
      dots.forEach(function(dot, i) {
        if (i < state.completed.length) {
          dot.classList.add('wm-dot-done');
          dot.classList.remove('wm-dot-active');
        } else if (i === state.completed.length) {
          dot.classList.add('wm-dot-active');
          dot.classList.remove('wm-dot-done');
        }
      });

      // Update badge text
      var badge = currentSection.querySelector('.wm-badge');
      if (badge && !badge.classList.contains('wm-badge-complete')) {
        var newIndex = state.completed.length + 1;
        var total = dots.length || 3;
        badge.textContent = newIndex + ' of ' + total + ' this week';
      }
    } catch(e) {}
  })();

  // ── Alert Banner: Dismiss + Hydration ─────────────────────────
  window.dismissAlert = function(alertId) {
    var banner = document.getElementById('alert-banner');
    if (banner) {
      banner.style.transition = 'opacity 0.3s, transform 0.3s';
      banner.style.opacity = '0';
      banner.style.transform = 'translateY(-10px)';
      setTimeout(function() { banner.style.display = 'none'; }, 300);
    }
    try { localStorage.setItem('dismissed-' + alertId, Date.now().toString()); } catch(e) {}
  };

  // Show alert banner if not previously dismissed
  (function hydrateAlertBanner() {
    var banner = document.getElementById('alert-banner');
    if (!banner) return;
    var alertId = banner.getAttribute('data-alert-id');
    if (!alertId) return;
    try {
      var dismissedAt = localStorage.getItem('dismissed-' + alertId);
      if (dismissedAt) {
        // Stay hidden if dismissed within the last 24 hours
        var elapsed = Date.now() - parseInt(dismissedAt, 10);
        if (elapsed < 86400000) return;
      }
    } catch(e) {}
    // Show the banner with a subtle slide-in
    banner.style.display = 'block';
    banner.style.opacity = '0';
    banner.style.transform = 'translateY(-10px)';
    requestAnimationFrame(function() {
      banner.style.transition = 'opacity 0.3s, transform 0.3s';
      banner.style.opacity = '1';
      banner.style.transform = 'translateY(0)';
    });
  })();

  // ── First-Visit Banner: show on first visit, dismiss forever ──
  window.dismissFirstVisitBanner = function() {
    var banner = document.getElementById('first-visit-banner');
    if (banner) {
      banner.style.transition = 'opacity 0.3s, transform 0.3s';
      banner.style.opacity = '0';
      banner.style.transform = 'translateY(-8px)';
      setTimeout(function() { banner.style.display = 'none'; }, 300);
    }
    try { localStorage.setItem('va-first-visit-dismissed', '1'); } catch(e) {}
  };

  (function hydrateFirstVisitBanner() {
    var banner = document.getElementById('first-visit-banner');
    if (!banner) return;
    try {
      if (localStorage.getItem('va-first-visit-dismissed')) return;
    } catch(e) {}
    banner.style.display = 'flex';
    banner.style.opacity = '0';
    banner.style.transform = 'translateY(-8px)';
    requestAnimationFrame(function() {
      banner.style.transition = 'opacity 0.4s, transform 0.4s';
      banner.style.opacity = '1';
      banner.style.transform = 'translateY(0)';
    });
  })();

  // ── Manual Refresh: trigger data re-fetch from sources ────────
  window.triggerManualRefresh = function() {
    var btn = document.querySelector('.freshness-refresh-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    showToast('Starting data refresh…');
    fetch('/dashboard/trigger-refresh', { method: 'POST' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.success) {
          showToast('Refresh started — reloading in a moment…');
          setTimeout(function() { location.reload(); }, 3000);
        } else {
          showToast('Refresh failed: ' + (data.error || 'unknown'));
          if (btn) { btn.disabled = false; btn.textContent = '↻'; }
        }
      })
      .catch(function(err) {
        showToast('Refresh error: ' + err.message);
        if (btn) { btn.disabled = false; btn.textContent = '↻'; }
      });
  };


  // 3. API MODULE - Fetch with retry & error handling
  
  var saveIndicator = null;
  function showSaveStatus(status) {
    if (!saveIndicator) {
      saveIndicator = document.createElement('div');
      saveIndicator.className = 'save-indicator';
      document.body.appendChild(saveIndicator);
    }
    saveIndicator.textContent = status === 'saving' ? '💾 Saving…' : status === 'saved' ? '✓ Saved' : '✗ Save failed';
    saveIndicator.className = 'save-indicator si-' + status;
    saveIndicator.style.display = 'block';
    if (status === 'saved') {
      setTimeout(function() { saveIndicator.style.display = 'none'; }, 2000);
    }
  }

  function callAPI(method, path, body, callback) {
    var attempts = 0;
    var maxRetries = 2;
    var triggerBtn = document.activeElement;

    // Disable the trigger button to prevent double-clicks
    if (triggerBtn && triggerBtn.tagName === 'BUTTON') {
      triggerBtn.disabled = true;
      triggerBtn.dataset.originalText = triggerBtn.textContent;
      triggerBtn.textContent = '⏳ Working…';
    }

    function restoreButton() {
      if (triggerBtn && triggerBtn.tagName === 'BUTTON' && triggerBtn.dataset.originalText) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = triggerBtn.dataset.originalText;
        delete triggerBtn.dataset.originalText;
      }
    }

    function attempt() {
      attempts++;
      showSaveStatus('saving');
      var opts = { method: method, headers: { 'Content-Type': 'application/json' } };
      if (body) opts.body = JSON.stringify(body);
      fetch(path, opts).then(function(r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function(data) {
        if (data.success === false) throw new Error(data.error || 'Server error');
        showSaveStatus('saved');
        restoreButton();
        if (callback) callback(true, data);
      }).catch(function(err) {
        if (attempts <= maxRetries) {
          setTimeout(attempt, attempts * 1000);
        } else {
          showSaveStatus('failed');
          restoreButton();
          window.showToast('⚠️ Failed to save: ' + (err.message || 'network error') + '. Your progress may not be recorded.');
          if (callback) callback(false, null);
        }
      });
    }
    attempt();
  }
  window.callAPI = callAPI;

  window.triggerRefresh = function() {
    var btn = document.getElementById('refresh-btn') || event?.target?.closest?.('.icon-btn') || document.querySelector('button[onclick*="triggerRefresh"]');
    var labelEl = btn ? btn.querySelector('.btn-label') : null;
    var originalLabel = labelEl ? labelEl.textContent : null;
    var startTime = Date.now();

    if (btn) {
      btn.disabled = true;
      btn.classList.add('refreshing');
      if (labelEl) labelEl.textContent = 'Refreshing…';
    }

    fetch('/dashboard/trigger-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
      .then(function(r) { return r.json(); })
      .then(function(result) {
        if (result.success) {
          var elapsed = Math.round((Date.now() - startTime) / 1000);
          var timeStr = elapsed < 2 ? 'just now' : elapsed + 's';
          if (labelEl) labelEl.textContent = 'Updated ' + timeStr;
          if (btn) btn.classList.remove('refreshing');
          if (btn) btn.classList.add('refresh-done');
          window.showToast('✓ Data refreshed! Reloading…');
          setTimeout(function() { location.reload(); }, 2000);
        } else {
          throw new Error(result.error || 'Failed to refresh data');
        }
      })
      .catch(function(err) {
        window.showToast('⚠️ Refresh failed: ' + err.message);
        if (btn) {
          btn.disabled = false;
          btn.classList.remove('refreshing');
          if (labelEl) labelEl.textContent = originalLabel || 'Refresh';
        }
      });
  };


  // 4. KEYBOARD MODULE - Keyboard shortcuts (1-4, ESC)
  
  document.addEventListener('keydown', function(e) {
    // Don't capture when typing in inputs
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === '1') window.switchView('pulse');
    if (e.key === '2') window.switchView('action');
    if (e.key === '3') window.switchView('explore');
    if (e.key === '4') window.switchView('ai');
    if (e.key === 'Escape') {
      if (document.getElementById('note-modal').classList.contains('open')) {
        window.closeNoteModal();
      } else if (document.getElementById('action-flow').style.display !== 'none') {
        window.exitActionView();
      }
    }
  });


  // 5. NAVIGATION MODULE - View switching, filtering, full list toggle
  
  window.switchView = function(view, section) {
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

    // Dismiss notification dot when Action tab is clicked
    if (view === 'action') {
      dismissActionNotification();
      // Lazy-load AI learning panel
      if (window._loadAILearningOnce) window._loadAILearningOnce();
    }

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

    // Load existing AI data on first AI tab visit (don't auto-generate)
    if (view === 'ai' && !window.__aiDataLoaded) {
      // Load existing forecasts from cache (no API call)
      loadForecasts();
      // Load existing content rewrites from cache (no API call)
      window.loadContentRewrites && window.loadContentRewrites();
      window.__aiDataLoaded = true;
    }

    // Initialize AI chat with proactive message on first AI tab visit
    if (view === 'ai' && !window.__aiChatInitialized) {
      initializeAIChat();
      window.__aiChatInitialized = true;
    }

    // Handle section scrolling after view switch
    if (section) {
      setTimeout(() => scrollToSection(view, section), 100);
    }

    // Apply cross-tab context if present
    if (window.__crossTabContext) {
      setTimeout(() => _applyCrossTabContext(window.__crossTabContext), 200);
      window.__crossTabContext = null;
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

  /**
   * Apply context data after a cross-tab navigation.
   * Highlights matching keywords, filters by severity, etc.
   */
  function _applyCrossTabContext(ctx) {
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
    const onclick = targetSection
      ? 'switchView("' + targetView + '", "' + targetSection + '")'
      : 'switchView("' + targetView + '")';

    return '<a href="#" class="' + className + '" onclick="' + onclick + '" role="button">' +
           linkText + ' ' + icon +
           '</a>';
  };

  window.createActionTaskLink = function(taskId, taskName) {
    return createCrossTabLink('action', 'task-' + taskId, 'Start task: ' + taskName, { icon: '▶' });
  };

  window.createExploreKeywordLink = function(keyword) {
    const section = 'keyword-' + keyword.replace(/s+/g, '-').toLowerCase();
    return createCrossTabLink('explore', section, 'See keyword in Explore', { icon: '◈' });
  };

  window.createFixThisLink = function(taskId) {
    return createCrossTabLink('action', 'task-' + taskId, '→ Fix this', { className: 'fix-link' });
  };

  // toggleFullList and filterOpportunities are defined in full-list.mjs

  window.exitActionView = function() {
    document.getElementById('action-flow').style.display = 'none';
    document.getElementById('action-empty').style.display = '';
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

    // Initialize notification state on page load
    setTimeout(function() {
      window.updateActionNotification && window.updateActionNotification();
    }, 100);
  });


  // 6. ACTIONS MODULE - Priority flows, step management, task completion
  
  // ══════════════════════════════════════════════════════════════
  // PRIORITY → ACTION FLOW (with resume + co-pilot rewrites)
  // ══════════════════════════════════════════════════════════════

  var contentRewrites = D.contentRewrites || {};
  var rewritesByUrl = {};
  (function buildRewriteIndex() {
    var rws = contentRewrites.rewrites || contentRewrites.pages || [];
    if (Array.isArray(rws)) {
      rws.forEach(function(rw) {
        if (rw.url) {
          rewritesByUrl[rw.url] = rw;
          var path = rw.url.replace(new RegExp('^https?://[^/]+'), '');
          if (path) rewritesByUrl[path] = rw;
        }
      });
    }
  })();

  window.startPriority = function(id) {
    const priority = ranked.find(p => p.id === id);
    if (!priority) return window.showToast('Priority not found');

    currentPriority = priority;
    currentPageIndex = 0;
    var previousStepStates = {};

    window.switchView('action');
    document.getElementById('action-empty').style.display = 'none';
    document.getElementById('action-flow').style.display = 'block';

    // Hide progress bar until fetch restores actual position (prevents 0% flash)
    var progressFill = document.getElementById('action-progress-fill');
    if (progressFill) progressFill.style.transition = 'none';

    document.getElementById('action-title').textContent = priority.title;
    document.getElementById('action-meta').textContent =
      (priority.pageCount > 0 ? priority.pageCount + ' pages' : '') +
      (priority.effortTime ? ' · ' + priority.effortTime : '') +
      (priority.severity ? ' · ' + priority.severity + ' priority' : '');

    var ctxEl = document.getElementById('action-context');
    if (ctxEl && priority.why) {
      ctxEl.innerHTML = '<div class="action-context-box"><strong>Why this matters:</strong> ' + window.escH(priority.why) + '</div>';
    } else if (ctxEl) {
      ctxEl.innerHTML = '';
    }

    // Show projected outcome BEFORE instructions
    var outcomeEl = document.getElementById('action-outcome-preview');
    var outcomeContentEl = document.getElementById('outcome-content');
    if (outcomeEl && outcomeContentEl) {
      var outcomeHTML = '';
      // Show whatDoneLooksLike (definition of done) first
      if (priority.whatDoneLooksLike) {
        outcomeHTML += '<div class="outcome-done-looks-like">' +
          '<span class="outcome-done-label">🏁 Definition of Done</span>' +
          '<p>' + window.escH(priority.whatDoneLooksLike) + '</p>' +
          '</div>';
      }
      if (priority.projectedImpact && priority.projectedImpact.projectedValue && priority.projectedImpact.currentValue) {
        var metric = priority.projectedImpact.metric || 'clicks';
        var current = priority.projectedImpact.currentValue;
        var projected = priority.projectedImpact.projectedValue;
        var confidence = priority.projectedImpact.confidence ? ' (' + Math.round(priority.projectedImpact.confidence * 100) + '% confidence)' : '';
        outcomeHTML += '<div class="outcome-metric"><strong>' + metric + ' expected:</strong> ' + current + ' → ' + projected + confidence + '</div>';
      } else if (priority.expectedOutcome) {
        outcomeHTML += '<div class="outcome-description">' + window.escH(priority.expectedOutcome) + '</div>';
      } else if (!priority.whatDoneLooksLike) {
        outcomeHTML = '<div class="outcome-description">Complete this task to improve your search visibility and drive more organic traffic.</div>';
      }
      outcomeContentEl.innerHTML = outcomeHTML;
      outcomeEl.style.display = 'block';
    }

    fetch('/dashboard/actions/progress-state/' + encodeURIComponent(id))
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.success && data.progress) {
          var pg = data.progress;
          if (pg.currentPageIndex != null && pg.currentPageIndex > 0) {
            currentPageIndex = pg.currentPageIndex;
            window.showToast('📋 Resuming from page ' + (currentPageIndex + 1) + ' — your progress was saved');
          }
          if (pg.stepStates) {
            stepStates = pg.stepStates;
          }
          var pages = priority.pageDetails || [];
          while (currentPageIndex < pages.length && pg.pages && pg.pages[currentPageIndex] && pg.pages[currentPageIndex].status === 'completed') {
            currentPageIndex++;
          }
        } else {
          stepStates = {};
        }
        // Restore smooth transitions after initial render
        var pf = document.getElementById('action-progress-fill');
        if (pf) setTimeout(function() { pf.style.transition = ''; }, 50);
        renderCurrentPage();
      })
      .catch(function() {
        stepStates = {};
        var pf = document.getElementById('action-progress-fill');
        if (pf) setTimeout(function() { pf.style.transition = ''; }, 50);
        renderCurrentPage();
      });

    window.callAPI('POST', '/dashboard/actions/start/' + encodeURIComponent(id), {
      type: 'cockpit',
      description: 'Started from cockpit: ' + priority.title,
      title: priority.title
    });
  };

  window.startQuickWin = function(insightId, url) {
    if (url) {
      window.open(url, '_blank');
      window.callAPI('POST', '/dashboard/actions/start/' + encodeURIComponent(insightId), {
        type: 'quick_win',
        url: url
      });
    }
  };

  function renderCurrentPage() {
    const p = currentPriority;
    if (!p) return;

    const pages = p.pageDetails || [];
    const total = Math.max(pages.length, 1);
    const idx = currentPageIndex;

    const pct = total > 0 ? Math.round(((idx) / total) * 100) : 0;
    document.getElementById('action-progress-fill').style.width = pct + '%';

    if (pages.length === 0) {
      const card = document.getElementById('action-page-card');
      card.innerHTML = renderInsightActions(p);
      document.getElementById('action-done').textContent = 'Mark Complete';
      document.getElementById('action-skip').style.display = 'none';
      return;
    }

    if (idx >= pages.length) {
      allPagesComplete();
      return;
    }

    const page = pages[idx];
    document.getElementById('action-page-card').innerHTML = renderPageCard(page, idx, total);
    document.getElementById('action-done').textContent =
      idx < pages.length - 1 ? 'Done → Next Page' : 'Done — Complete!';
    document.getElementById('action-skip').style.display = '';
  }

  function renderPageCard(page, idx, total) {
    const url = page.url || '';
    const path = page.path || url.replace(new RegExp('^https?://[^/]+'), '') || '/';
    const steps = page.whatToDo || [];
    const problem = page.problem || '';
    const stepKey = currentPriority.id + '::' + idx;

    var aiRewrite = rewritesByUrl[url] || rewritesByUrl[path] || null;

    let compareHTML = '';
    if (page.currentTitle && page.suggestedTitle) {
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current title</div>';
      compareHTML += '<div class="apc-compare-box before">' + window.escH(window.rwStr(page.currentTitle)) + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Suggested title <button class="copy-btn" onclick="window.copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + window.escH(window.rwStr(page.suggestedTitle)) + '</div>';
      compareHTML += '</div>';
    } else if (aiRewrite && window.rwStr(aiRewrite.title)) {
      compareHTML += '<div class="apc-ai-rewrite-badge">⬡ AI Engine Suggestion</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current title</div>';
      compareHTML += '<div class="apc-compare-box before">' + window.escH(window.rwStr(aiRewrite.originalTitle) || window.rwStr(aiRewrite.currentTitle) || '(unknown)') + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">AI-written title <button class="copy-btn" onclick="window.copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + window.escH(window.rwStr(aiRewrite.title)) + '</div>';
      compareHTML += '</div>';
      if (aiRewrite.confidence) {
        var rwConf = Math.round(aiRewrite.confidence > 1 ? aiRewrite.confidence : aiRewrite.confidence * 100);
        compareHTML += '<div class="apc-ai-confidence">' + rwConf + '% confidence</div>';
      }
    }
    if (page.currentDescription && page.suggestedDescription) {
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current description</div>';
      compareHTML += '<div class="apc-compare-box before">' + window.escH(page.currentDescription) + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Suggested description <button class="copy-btn" onclick="window.copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + window.escH(window.rwStr(page.suggestedDescription)) + '</div>';
      compareHTML += '</div>';
    } else if (aiRewrite && window.rwStr(aiRewrite.description) && !page.currentDescription) {
      compareHTML += (compareHTML.indexOf('AI Engine') < 0 ? '<div class="apc-ai-rewrite-badge">⬡ AI Engine Suggestion</div>' : '');
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current description</div>';
      compareHTML += '<div class="apc-compare-box before">' + window.escH(window.rwStr(aiRewrite.originalDescription) || window.rwStr(aiRewrite.currentDescription) || '(unknown)') + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">AI-written description <button class="copy-btn" onclick="window.copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + window.escH(window.rwStr(aiRewrite.description)) + '</div>';
      compareHTML += '</div>';
    }
    if (aiRewrite && window.rwStr(aiRewrite.reasoning) && compareHTML.indexOf('AI Engine') >= 0) {
      compareHTML += '<div class="apc-ai-reasoning"><strong>AI reasoning:</strong> ' + window.escH(window.rwStr(aiRewrite.reasoning)) + '</div>';
    }

    let kwHTML = '';
    const kws = page.keywords || [];
    if (kws.length > 0) {
      var kwLimit = 4;
      kwHTML = '<div class="apc-keywords">';
      kwHTML += '<span class="apc-keywords-label">RANKING KEYWORDS</span>';
      kwHTML += '<div class="apc-keywords-list">';
      kws.slice(0, kwLimit).forEach(function(kw) {
        const q = typeof kw === 'string' ? kw : kw.query || '';
        const pos = typeof kw === 'object' && kw.position ? ' pos ' + kw.position.toFixed(1) : '';
        const imp = typeof kw === 'object' && kw.impressions ? ' · ' + kw.impressions + ' imp' : '';
        kwHTML += '<span class="apc-keyword-pill">' + window.escH(q) + '<small class="apc-keyword-detail">' + pos + imp + '</small></span>';
      });
      if (kws.length > kwLimit) {
        kwHTML += '<details class="apc-kw-more"><summary class="apc-kw-toggle">+' + (kws.length - kwLimit) + ' more</summary><div class="apc-kw-expanded">';
        kws.slice(kwLimit, 12).forEach(function(kw) {
          const q = typeof kw === 'string' ? kw : kw.query || '';
          const pos = typeof kw === 'object' && kw.position ? ' pos ' + kw.position.toFixed(1) : '';
          const imp = typeof kw === 'object' && kw.impressions ? ' · ' + kw.impressions + ' imp' : '';
          kwHTML += '<span class="apc-keyword-pill">' + window.escH(q) + '<small class="apc-keyword-detail">' + pos + imp + '</small></span>';
        });
        if (kws.length > 12) kwHTML += '<span class="apc-keywords-overflow">+' + (kws.length - 12) + ' more</span>';
        kwHTML += '</div></details>';
      }
      kwHTML += '</div></div>';
    }

    let metricsHTML = '';
    var pos = parseFloat(page.position);
    var imp = parseInt(page.impressions);
    var clk = parseInt(page.clicks);
    if (pos || imp || !isNaN(clk)) {
      metricsHTML = '<div class="apc-metrics-row">';
      if (pos) metricsHTML += '<span>Position ' + pos.toFixed(1) + '</span>';
      if (imp) metricsHTML += '<span>' + imp.toLocaleString() + ' impressions</span>';
      if (!isNaN(clk)) metricsHTML += '<span>' + clk + ' clicks</span>';
      metricsHTML += '</div>';
    }

    var urlHTML;
    if (url && (url.indexOf('http://') === 0 || url.indexOf('https://') === 0)) {
      urlHTML = '<a href="' + window.escH(url) + '" target="_blank" rel="noopener">' + window.escH(path) + '</a>';
    } else {
      urlHTML = '<span class="apc-scope">' + window.escH(path || url || 'Site-wide') + '</span>';
    }

    return '<div class="apc-url">' + urlHTML + ' <span class="apc-page-counter">Page ' + (idx + 1) + ' of ' + total + '</span></div>'
      + metricsHTML
      + (problem ? '<div class="apc-problem">' + window.escH(problem) + '</div>' : '')
      + kwHTML
      + compareHTML
      + '<div class="apc-steps">'
      + (function() {
          var stepLimit = 3;
          var visibleSteps = steps.slice(0, steps.length > stepLimit + 1 ? stepLimit : steps.length);
          var hiddenSteps = steps.length > stepLimit + 1 ? steps.slice(stepLimit) : [];
          var html = visibleSteps.map(function(step, si) {
            var key = stepKey + '::' + si;
            var checked = stepStates[key] || false;
            var isCode = step.charAt(0) === '<' || step.charAt(0) === '{' || step.charAt(0) === '[' || step.indexOf('<meta') >= 0 || step.indexOf('<link') >= 0 || step.indexOf('<script') >= 0 || step.indexOf('<h1') >= 0 || step.indexOf('<a ') >= 0 || step.indexOf('<div') >= 0 || step.indexOf('<title') >= 0 || step.indexOf('<img') >= 0 || step.indexOf('<style') >= 0 || step.indexOf('<p>') >= 0 || step.indexOf('<header') >= 0 || step.indexOf('<nav') >= 0 || step.indexOf('<section') >= 0;
            if (isCode) {
              return '<div class="apc-step">'
                + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\'' + key + '\', this)">' + (checked ? '✓' : '') + '</div>'
                + '<div class="apc-code-wrapper"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
                + '<button class="copy-btn apc-code-copy" onclick="window.copySibling(this)">📋 Copy</button></div></div>';
            }
            return '<div class="apc-step">'
              + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\'' + key + '\', this)">' + (checked ? '✓' : '') + '</div>'
              + '<span class="apc-step-text' + (checked ? ' checked' : '') + '">' + window.escH(step) + '</span></div>';
          }).join('');
          if (hiddenSteps.length > 0) {
            html += '<details class="apc-steps-more"><summary class="apc-steps-toggle">Show ' + hiddenSteps.length + ' more steps</summary><div class="apc-steps-extra">';
            html += hiddenSteps.map(function(step, si) {
              var realIdx = si + stepLimit;
              var key = stepKey + '::' + realIdx;
              var checked = stepStates[key] || false;
              var isCode = step.charAt(0) === '<' || step.charAt(0) === '{' || step.charAt(0) === '[' || step.indexOf('<meta') >= 0 || step.indexOf('<link') >= 0 || step.indexOf('<script') >= 0 || step.indexOf('<h1') >= 0 || step.indexOf('<a ') >= 0 || step.indexOf('<div') >= 0 || step.indexOf('<title') >= 0 || step.indexOf('<img') >= 0 || step.indexOf('<style') >= 0 || step.indexOf('<p>') >= 0 || step.indexOf('<header') >= 0 || step.indexOf('<nav') >= 0 || step.indexOf('<section') >= 0;
              if (isCode) {
                return '<div class="apc-step">'
                  + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\'' + key + '\', this)">' + (checked ? '✓' : '') + '</div>'
                  + '<div class="apc-code-wrapper"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
                  + '<button class="copy-btn apc-code-copy" onclick="window.copySibling(this)">📋 Copy</button></div></div>';
              }
              return '<div class="apc-step">'
                + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\'' + key + '\', this)">' + (checked ? '✓' : '') + '</div>'
                + '<span class="apc-step-text' + (checked ? ' checked' : '') + '">' + window.escH(step) + '</span></div>';
            }).join('');
            html += '</div></details>';
          }
          return html;
        })()
      + '</div>'
      + '<div class="apc-note-area"><input class="apc-note-input" placeholder="📝 Add a note about this page..." id="page-note-input"></div>';
  }

  function renderInsightActions(p) {
    var actions = p.actions || [];
    if (actions.length === 0 && !p.why) {
      return '<div class="apc-insight-empty">'
        + '<p class="apc-insight-empty-icon">📋</p>'
        + '<p class="apc-insight-empty-text">No specific steps for this task. Review the guidance above and mark as complete when done.</p>'
        + '</div>';
    }
    return '<div class="apc-insight-fallback">'
      + (p.why ? '<p class="apc-insight-why">' + window.escH(p.why) + '</p>' : '')
      + '<div class="apc-steps">'
      + actions.map(function(a, i) {
          return '<div class="apc-step"><div class="apc-step-check" onclick="window.toggleStep(' + '\'action-'+i+'\'' + ', this)"></div><span class="apc-step-text">' + window.escH(a) + '</span></div>';
        }).join('')
      + '</div></div>';
  }

  function saveProgress() {
    if (!currentPriority) return;
    var id = currentPriority.id;
    window.callAPI('POST', '/dashboard/actions/progress-state/' + encodeURIComponent(id), {
      currentPageIndex: currentPageIndex,
      stepStates: stepStates
    });
  }

  window.toggleStep = function(key, el) {
    stepStates[key] = !stepStates[key];
    if (stepStates[key]) {
      el.classList.add('checked');
      el.textContent = '✓';
      el.nextElementSibling.classList.add('checked');
    } else {
      el.classList.remove('checked');
      el.textContent = '';
      el.nextElementSibling.classList.remove('checked');
    }
    saveProgress();
  };

  window.actionDonePage = function() {
    var p = currentPriority;
    if (!p) return;

    var note = document.getElementById('page-note-input')?.value || '';
    var pages = p.pageDetails || [];

    var subId = encodeURIComponent(p.id + '::page-' + currentPageIndex);
    window.callAPI('POST', '/dashboard/actions/complete/' + subId, {
      notes: note || 'Completed from cockpit'
    }, function(ok) {
      if (!ok) window.showToast('⚠️ Page completion may not have been saved — check your connection');
    });

    currentPageIndex++;
    saveProgress();

    if (currentPageIndex >= pages.length || pages.length === 0) {
      allPagesComplete();
    } else {
      renderCurrentPage();
      window.showToast('Page marked done — ' + (pages.length - currentPageIndex) + ' remaining');
    }
  };

  window.actionSkipPage = function() {
    var p = currentPriority;
    if (!p) return;
    var pages = p.pageDetails || [];

    var subId = encodeURIComponent(p.id + '::page-' + currentPageIndex);
    window.callAPI('POST', '/dashboard/actions/dismiss/' + subId, {
      reason: 'skipped_from_cockpit'
    });

    currentPageIndex++;
    saveProgress();

    if (currentPageIndex >= pages.length) {
      allPagesComplete();
    } else {
      renderCurrentPage();
    }
  };

  function showCompletionConfirmation(taskTitle) {
    var modal = document.createElement('div');
    modal.className = 'completion-modal';
    modal.innerHTML = '<div class="completion-modal-content">' +
      '<div class="completion-header">' +
        '<div class="completion-icon">🎉</div>' +
        '<h3>"' + window.escH(taskTitle) + '" is marked complete</h3>' +
      '</div>' +
      '<div class="completion-body">' +
        '<p>We will measure the impact at <strong>7</strong>, <strong>14</strong>, and <strong>28 days</strong>.</p>' +
        '<p class="completion-meta">Results will appear in your Pulse overview and Impact Ledger.</p>' +
      '</div>' +
      '<div class="completion-actions">' +
        '<button class="btn btn-primary" onclick="this.parentElement.parentElement.parentElement.remove()">Continue</button>' +
      '</div>' +
    '</div>';
    document.body.appendChild(modal);
    
    setTimeout(function() {
      if (modal.parentElement) modal.remove();
    }, 5000);
  }

  function updateProgressTracker() {
    var progressEl = document.querySelector('.progress-summary');
    if (progressEl) {
      window.callAPI('GET', '/dashboard/actions/summary', null, function(data) {
        if (data && data.success) {
          var completedEl = progressEl.querySelector('.progress-completed');
          var readyEl = progressEl.querySelector('.progress-ready');
          
          if (completedEl) completedEl.textContent = data.completed || 0;
          if (readyEl) readyEl.textContent = data.ready || 0;
        }
      });
    }
  }

  function unlockNextPriority() {
    // Use the existing ranked data instead of making an API call
    // since ranked is computed client-side from the consolidated data
    if (ranked && ranked.length > 0) {
      var nextPriority = ranked.find(function(p) {
        return p.status !== 'completed' && p.status !== 'dismissed';
      });
      
      if (nextPriority) {
        window.showToast('💡 Next priority ready: "' + (nextPriority.title || 'Task') + '"', 4000);
        
        setTimeout(function() {
          var priorityCards = document.querySelectorAll('.priority-card');
          priorityCards.forEach(function(card, index) {
            if (index === 0) {
              card.style.boxShadow = '0 0 0 2px var(--primary), 0 4px 12px rgba(0,0,0,0.15)';
              setTimeout(function() {
                card.style.boxShadow = '';
              }, 3000);
            }
          });
        }, 1000);
      }
    }
  }

  function allPagesComplete() {
    var parentId = encodeURIComponent(currentPriority.id);
    var taskTitle = currentPriority.title || 'Task';
    window.callAPI('POST', '/dashboard/actions/complete/' + parentId, {
      notes: 'All pages processed from cockpit'
    }, function(ok) {
      if (!ok) {
        window.showToast('⚠️ Completion may not have been recorded — please check and retry');
        return;
      }

      showCompletionConfirmation(taskTitle);
      updateProgressTracker();
      unlockNextPriority();
    });

    // Return to the Action dashboard after a brief celebration
    window.celebrate();

    // Update local state so dashboard reflects completion without reload
    if (currentPriority) {
      currentPriority.status = 'completed';
      window._updateDashboardStatus(currentPriority.id, 'completed');
    }

    // Reset AI Learning cache so next Action tab visit re-fetches fresh data
    window._aiLearnLoaded = false;
    var finishedId = currentPriority ? currentPriority.id : null;
    currentPriority = null;
    setTimeout(function() {
      window.exitActionView();
    }, 1200);
  }

  function findSimilarPages(priority) {
    var completedPages = {};
    var pages = priority.pageDetails || [];
    pages.forEach(function(pg) { if (pg.url) completedPages[pg.url] = true; });

    var similar = [];
    var category = priority.category || '';

    ranked.forEach(function(r) {
      if (r.id === priority.id) return;
      if (r.status === 'completed' || r.status === 'dismissed') return;
      var catMatch = category && r.category === category;
      var titleMatch = priority.title && r.title && (
        r.title.toLowerCase().indexOf(priority.title.toLowerCase().split(' ').slice(0, 3).join(' ')) >= 0 ||
        priority.title.toLowerCase().indexOf(r.title.toLowerCase().split(' ').slice(0, 3).join(' ')) >= 0
      );
      if (catMatch || titleMatch) {
        (r.pageDetails || []).forEach(function(pd) {
          if (pd.url && !completedPages[pd.url]) {
            similar.push({ url: pd.url, path: pd.path, problem: pd.problem, parentId: r.id, parentTitle: r.title });
          }
        });
      }
    });

    return similar;
  }

  window.applyPatternToSimilar = function() {
    if (window.__completionTimer) clearTimeout(window.__completionTimer);

    var similar = findSimilarPages(currentPriority);
    if (similar.length === 0) return window.showToast('No similar pages found');

    var firstParent = similar[0].parentId;
    if (firstParent) {
      window.showToast('Starting next similar task…');
      currentPriority = null;
      window.startPriority(firstParent);
    }
  };

  window.dismissPattern = function() {
    if (window.__completionTimer) clearTimeout(window.__completionTimer);
    currentPriority = null;
    window.exitActionView();
  };

  // ══════════════════════════════════════════════════════════════
  // CLIENT-SIDE STATUS UPDATES (avoid stale UI)
  // ══════════════════════════════════════════════════════════════

  window._updateDashboardStatus = function(taskId, newStatus) {
    // Update mission cards
    var card = document.querySelector('.mission-card[data-priority-id="' + taskId + '"]');
    if (card) {
      card.setAttribute('data-status', newStatus);
      var btn = card.querySelector('.mc-start');
      if (btn && newStatus === 'completed') {
        btn.textContent = 'Done';
      } else if (btn && (newStatus === 'acted' || newStatus === 'in-progress')) {
        btn.textContent = 'Resume →';
      }
    }
    // Update full-list rows
    var rows = document.querySelectorAll('.fl-row');
    rows.forEach(function(row) {
      var startBtn = row.querySelector('.fl-start button');
      if (startBtn && startBtn.getAttribute('onclick') && startBtn.getAttribute('onclick').indexOf(taskId) >= 0) {
        row.setAttribute('data-status', newStatus);
        if (newStatus === 'completed') {
          startBtn.textContent = 'Done';
        } else if (newStatus === 'acted' || newStatus === 'in-progress') {
          startBtn.textContent = 'Resume';
        }
      }
    });
    // Update local ranked array
    var item = ranked.find(function(p) { return p.id === taskId; });
    if (item) item.status = newStatus;
  };


  // 7. PROGRESSIVE LOADING - Prioritized content loading with skeletons
  
  // ══════════════════════════════════════════════════════════════
  // PROGRESSIVE LOADING — Prioritized content loading
  // ══════════════════════════════════════════════════════════════

  // Priority 2: Load within 1 second (show skeleton while loading)
  function loadPriority2Content() {
    // Load priority card content
    setTimeout(() => {
      const skeleton = document.getElementById('priority-card-skeleton');
      const content = document.getElementById('priority-cards-container');
      if (skeleton && content) {
        skeleton.style.display = 'none';
        content.style.display = 'block';
      }
    }, 100);

    // Load AI outlook content
    setTimeout(() => {
      const skeleton = document.getElementById('ai-outlook-skeleton');
      const content = document.getElementById('ai-outlook-container');
      if (skeleton && content) {
        skeleton.style.display = 'none';
        content.style.display = 'block';
      }
    }, 200);
  }

  // Priority 3: Load within 3 seconds (show skeleton while loading)
  function loadPriority3Content() {
    // Load mini trend chart — data is already in D, render ASAP
    requestAnimationFrame(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const content = document.getElementById('mini-trend-container');
      if (skeleton && content) {
        // Trigger chart rendering first so the SVG is ready before reveal
        if (window.renderMiniTrendChart) {
          window.renderMiniTrendChart();
        }
        skeleton.style.display = 'none';
        content.style.display = 'block';
      }
    });

    // Load health score breakdown (if exists)
    setTimeout(() => {
      // Health breakdown loading logic would go here
    }, 1000);

    // Load content rewrites section (if exists)
    setTimeout(() => {
      // Content rewrites loading logic would go here
    }, 1500);
  }

  // Priority 4: Load on demand (only when tab is opened)
  function loadPriority4Content(tabName) {
    switch(tabName) {
      case 'explore':
        // Load keyword opportunity map, geographic reach map, device breakdown
        if (!window.__exploreLoaded) {
          setTimeout(() => {
            // Load traffic trend chart
            const trafficSkeleton = document.getElementById('explore-traffic-trend-skeleton');
            const trafficContent = document.getElementById('explore-traffic-trend-content');
            if (trafficSkeleton && trafficContent) {
              trafficSkeleton.style.display = 'none';
              trafficContent.style.display = 'block';
            }

            // Load keyword opportunity map
            const keywordSkeleton = document.getElementById('keyword-opportunity-skeleton');
            const keywordContent = document.getElementById('keyword-opportunity-content');
            if (keywordSkeleton && keywordContent) {
              keywordSkeleton.style.display = 'none';
              keywordContent.style.display = 'block';
            }

            // Trigger chart rendering if explore charts are enabled
            if (window.renderExploreCharts) {
              window.renderExploreCharts();
            }
            window.__exploreLoaded = true;
          }, 100);
        }
        break;

      case 'ai':
        // Load AI chat history, traffic forecasts
        if (!window.__aiChatLoaded) {
          setTimeout(() => {
            if (window.initializeAIChat) {
              window.initializeAIChat();
            }
            window.__aiChatLoaded = true;
          }, 100);
        }
        break;
    }
  }

  // Priority 5: Never block render (lazy load or defer)
  function loadPriority5Content() {
    // Load content briefs with intersection observer
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const target = entry.target;
            if (target.id === 'content-briefs-placeholder') {
              // Load content briefs
              setTimeout(() => {
                const placeholder = document.getElementById('content-briefs-placeholder');
                const content = document.getElementById('content-briefs-content');
                if (placeholder && content) {
                  placeholder.style.display = 'none';
                  content.style.display = 'block';
                }
              }, 100);
              observer.unobserve(target);
            }
          }
        });
      }, { rootMargin: '50px' });

      // Observe placeholders
      document.querySelectorAll('.lazy-load-placeholder').forEach(el => {
        observer.observe(el);
      });
    } else {
      // Fallback for browsers without IntersectionObserver
      setTimeout(() => {
        document.querySelectorAll('.lazy-load-placeholder').forEach(el => {
          if (el.id === 'content-briefs-placeholder') {
            const placeholder = document.getElementById('content-briefs-placeholder');
            const content = document.getElementById('content-briefs-content');
            if (placeholder && content) {
              placeholder.style.display = 'none';
              content.style.display = 'block';
            }
          }
        });
      }, 2000);
    }
  }

  // Initialize progressive loading
  window.initializeProgressiveLoading = function() {
    // Start loading priority 2 content immediately
    loadPriority2Content();

    // Load priority 3 content after a short delay
    setTimeout(loadPriority3Content, 1000);

    // Load priority 5 content (lazy loading)
    loadPriority5Content();

    // Set up tab change listeners for priority 4 content
    const originalSwitchView = window.switchView;
    window.switchView = function(viewName, ...args) {
      // Call original function
      originalSwitchView.apply(this, [viewName, ...args]);

      // Load priority 4 content for the new tab
      loadPriority4Content(viewName);
    };
  };
  

  // ═════════════════════════════════════════════════════════════
  // WIP MODULES - To be extracted
  // ═════════════════════════════════════════════════════════════

  // 7. EXPLORE CHARTS - Chart rendering, filtering, sparklines, trends
  
  // ══════════════════════════════════════════════════════════════  
  // EXPLORE CHARTS
  // ══════════════════════════════════════════════════════════════

  // ── Country code mapping ──────────────────────────────────────
  var COUNTRY_NAMES = {
    usa:'United States',gbr:'United Kingdom',can:'Canada',aus:'Australia',deu:'Germany',
    fra:'France',jpn:'Japan',bra:'Brazil',ind:'India',nld:'Netherlands',ita:'Italy',
    esp:'Spain',mex:'Mexico',kor:'South Korea',idn:'Indonesia',tur:'Turkey',phl:'Philippines',
    tha:'Thailand',vnm:'Vietnam',pol:'Poland',arg:'Argentina',col:'Colombia',zaf:'South Africa',
    chn:'China',twn:'Taiwan',hkg:'Hong Kong',sgp:'Singapore',mys:'Malaysia',swe:'Sweden',
    nor:'Norway',dnk:'Denmark',fin:'Finland',bel:'Belgium',aut:'Austria',che:'Switzerland',
    irl:'Ireland',prt:'Portugal',cze:'Czechia',rou:'Romania',hun:'Hungary',grc:'Greece',
    isr:'Israel',are:'United Arab Emirates',sau:'Saudi Arabia',egy:'Egypt',nga:'Nigeria',
    ken:'Kenya',pak:'Pakistan',bgd:'Bangladesh',lka:'Sri Lanka',nzl:'New Zealand',
    chl:'Chile',per:'Peru',ukr:'Ukraine',rus:'Russia',bgr:'Bulgaria',hrv:'Croatia',
    srb:'Serbia',svk:'Slovakia',svn:'Slovenia',ltu:'Lithuania',lva:'Latvia',est:'Estonia'
  };

  function countryName(code) {
    if (!code) return 'Unknown';
    var lower = code.toLowerCase();
    return COUNTRY_NAMES[lower] || code.toUpperCase();
  }

  window.forceRerenderExploreCharts = function() {
    window.__exploreLoaded = false;
    window.__lastExploreDataHash = null;
    renderExploreCharts();
    window.__exploreLoaded = true;
  };

  window.filterExplore = function(severity, btn) {
    document.querySelectorAll('.explore-filter-bar .filter-btn[data-type="severity"]').forEach(function(b) { b.classList.remove('active'); });
    btn.classList.add('active');
    applyExploreFilters();
  };

  var activeStatusFilter = 'all';

  window.filterExploreStatus = function(status, btn) {
    document.querySelectorAll('.explore-filter-bar .filter-btn[data-type="status"]').forEach(function(b) { b.classList.remove('active'); });
    if (activeStatusFilter === status) {
      activeStatusFilter = 'all';
    } else {
      activeStatusFilter = status;
      btn.classList.add('active');
    }
    applyExploreFilters();
  };

  window.searchExplore = function(text) {
    var q = (text || '').toLowerCase();
    document.querySelectorAll('.explore-row').forEach(function(row) {
      var title = (row.querySelector('.er-title')?.textContent || '').toLowerCase();
      if (!q || title.indexOf(q) >= 0) {
        row.dataset.searchHidden = '';
      } else {
        row.dataset.searchHidden = 'true';
      }
    });
    applyExploreFilters();
  };

  function applyExploreFilters() {
    var sevFilter = 'all';
    var activeSevBtn = document.querySelector('.explore-filter-bar .filter-btn[data-type="severity"].active');
    if (activeSevBtn) sevFilter = activeSevBtn.dataset.filter;

    document.querySelectorAll('.explore-row').forEach(function(row) {
      var sevOk = sevFilter === 'all' || row.dataset.severity === sevFilter;
      var statOk = activeStatusFilter === 'all' || row.dataset.status === activeStatusFilter;
      var searchOk = row.dataset.searchHidden !== 'true';
      row.style.display = (sevOk && statOk && searchOk) ? '' : 'none';
    });
  }

  function renderExploreCharts() {
    // Hide skeletons and show content containers for explore charts
    var exploreTrendSkeleton = document.getElementById('explore-traffic-trend-skeleton');
    var exploreTrendContent = document.getElementById('explore-traffic-trend-content');
    if (exploreTrendSkeleton && exploreTrendContent) {
      exploreTrendSkeleton.style.display = 'none';
      exploreTrendContent.style.display = 'block';
    }

    var komSkeleton = document.getElementById('keyword-opportunity-skeleton');
    var komContent = document.getElementById('keyword-opportunity-content');
    if (komSkeleton && komContent) {
      komSkeleton.style.display = 'none';
      komContent.style.display = 'block';
    }

    // Sparklines (optional - for keyword ranking section if implemented)
    var sparklines = D.sparklines || {};
    var sparkKws = sparklines.sparklines || sparklines.keywords || [];
    var sparkContainer = document.getElementById('explore-sparklines');
    if (sparkContainer) {
      if (sparkKws.length === 0) {
        sparkContainer.innerHTML = '<p class="empty-state">No keyword trend data yet.</p>';
      } else {
        var html = '<div class="sparkline-grid">';
        sparkKws.forEach(function(kw) {
          var dir = kw.direction || 'stable';
          var dirClass = dir === 'improving' ? 'spark-up' : dir === 'declining' ? 'spark-down' : 'spark-stable';
          var dirIcon = dir === 'improving' ? '↑' : dir === 'declining' ? '↓' : '→';
          var positions = kw.positions || kw.values || [];
          var current = positions.length > 0 ? positions[positions.length - 1] : null;
          // Mini SVG sparkline
          var miniSvg = '';
          if (positions.length >= 2) {
            var minV = Math.min.apply(null, positions);
            var maxV = Math.max.apply(null, positions);
            var range = maxV - minV || 1;
            var sw = 80, sh = 24;
            var pts = positions.map(function(v, i) {
              return (i / (positions.length - 1) * sw).toFixed(1) + ',' + (sh - (v - minV) / range * sh).toFixed(1);
            }).join(' ');
            var lineColor = dir === 'improving' ? 'var(--success)' : dir === 'declining' ? 'var(--sev-critical)' : 'var(--text-tertiary)';
            miniSvg = '<svg viewBox="0 0 ' + sw + ' ' + sh + '" class="spark-svg"><polyline points="' + pts + '" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
            
            // Action markers
            var kwName = (kw.query || kw.keyword || '').toLowerCase();
            var events = D.actionEvents || [];
            var dates = kw.dates || [];
            events.forEach(function(evt) {
              if (!evt.keywords) return;
              var match = evt.keywords.some(function(k) { return k.toLowerCase() === kwName; });
              if (!match) return;
              var evtIdx = -1;
              if (dates.length > 0) {
                for (var di = 0; di < dates.length; di++) {
                  if (dates[di] >= evt.date) { evtIdx = di; break; }
                }
                if (evtIdx < 0) evtIdx = dates.length - 1;
              } else {
                evtIdx = Math.floor(positions.length * 0.7);
              }
              if (evtIdx >= 0 && evtIdx < positions.length) {
                var mx = (evtIdx / (positions.length - 1) * sw);
                var my = (sh - (positions[evtIdx] - minV) / range * sh);
                miniSvg += '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="3" fill="var(--accent)" stroke="#fff" stroke-width="1"><title>Action: ' + escH(evt.title) + '</title></circle>';
              }
            });
            miniSvg += '</svg>';
          }
          html += '<div class="spark-card ' + dirClass + '">';
          html += '<div class="spark-kw">' + escH(kw.query || kw.keyword || '') + '</div>';
          html += '<div class="spark-middle">' + miniSvg + '</div>';
          html += '<div class="spark-pos">' + (current !== null ? current.toFixed(1) : '—') + ' <span class="spark-dir">' + dirIcon + '</span></div>';
          html += '</div>';
        });
        html += '</div>';
        sparkContainer.innerHTML = html;
      }
    }

    // Enhanced Keyword Opportunity Map (SVG)
    var scatter = D.scatter || {};
    var points = scatter.points || [];
    var container = document.getElementById('keyword-opportunity-chart');
    if (!container) return;
    
    if (points.length === 0) {
      container.innerHTML = '<p class="empty-state">No keyword data yet. Run an analysis first.</p>';
    } else {
      var w = 800, h = 500, pad = 60;
      var maxImp = Math.max.apply(null, points.map(function(p) { return p.x; })) || 100;
      var maxPos = Math.max.apply(null, points.map(function(p) { return p.y; })) || 50;
      
      // Calculate biggest opportunities (bottom-right: high impressions, low position)
      var biggestOpps = points.filter(function(p) { return p.x > maxImp * 0.5 && p.y > 10; });
      var narrativeText = '';
      if (biggestOpps.length > 0) {
        narrativeText = '<div class="kom-narrative">📌 Your biggest opportunity is in the bottom-right: <strong>' + biggestOpps.length + ' keywords</strong> with high visibility but below page 1. These will drive the most impact.</div>';
      }
      
      var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:500px">';
      
      // Quadrant lines
      var midX = pad + (w - pad * 2) / 2;
      var midY = pad + (h - pad * 2) / 2;
      svg += '<line x1="' + midX + '" y1="' + pad + '" x2="' + midX + '" y2="' + (h - pad) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="4"/>';
      svg += '<line x1="' + pad + '" y1="' + midY + '" x2="' + (w - pad) + '" y2="' + midY + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="4"/>';
      
      // Axes
      svg += '<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="var(--text-secondary)" stroke-width="1"/>';
      svg += '<line x1="' + pad + '" y1="' + pad + '" x2="' + pad + '" y2="' + (h - pad) + '" stroke="var(--text-secondary)" stroke-width="1"/>';
      
      // Axis labels
      svg += '<text x="' + (w / 2) + '" y="' + (h - 15) + '" text-anchor="middle" fill="var(--text-secondary)" font-size="12">Impressions →</text>';
      svg += '<text x="15" y="' + (h / 2) + '" text-anchor="middle" fill="var(--text-secondary)" font-size="12" transform="rotate(-90 15 ' + (h / 2) + ')">Position ↓</text>';
      
      // Grid lines
      for (var i = 1; i < 4; i++) {
        var gx = pad + (i * (w - pad * 2) / 4);
        var gy = pad + (i * (h - pad * 2) / 4);
        svg += '<line x1="' + gx + '" y1="' + pad + '" x2="' + gx + '" y2="' + (h - pad) + '" stroke="var(--border)" stroke-width="0.5" opacity="0.3"/>';
        svg += '<line x1="' + pad + '" y1="' + gy + '" x2="' + (w - pad) + '" y2="' + gy + '" stroke="var(--border)" stroke-width="0.5" opacity="0.3"/>';
      }
      
      // Quadrant labels
      var q1_x = pad + (w - pad * 2) * 0.75, q1_y = pad + (h - pad * 2) * 0.15; // top-right
      var q2_x = pad + (w - pad * 2) * 0.25, q2_y = pad + (h - pad * 2) * 0.15; // top-left
      var q3_x = pad + (w - pad * 2) * 0.25, q3_y = pad + (h - pad * 2) * 0.85; // bottom-left
      var q4_x = pad + (w - pad * 2) * 0.75, q4_y = pad + (h - pad * 2) * 0.85; // bottom-right
      
      svg += '<text x="' + q4_x + '" y="' + q4_y + '" text-anchor="middle" fill="var(--accent)" font-size="11" font-weight="bold" opacity="0.8">Biggest opportunities</text>';
      svg += '<text x="' + q4_x + '" y="' + (q4_y + 14) + '" text-anchor="middle" fill="var(--accent)" font-size="10" opacity="0.6">High visibility, not ranking</text>';
      
      svg += '<text x="' + q1_x + '" y="' + q1_y + '" text-anchor="middle" fill="var(--success)" font-size="11" font-weight="bold" opacity="0.8">Your winners</text>';
      svg += '<text x="' + q1_x + '" y="' + (q1_y + 14) + '" text-anchor="middle" fill="var(--success)" font-size="10" opacity="0.6">Protect these</text>';
      
      svg += '<text x="' + q2_x + '" y="' + q2_y + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="11" font-weight="bold" opacity="0.8">Long-tail wins</text>';
      svg += '<text x="' + q2_x + '" y="' + (q2_y + 14) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="10" opacity="0.6">Niche but valuable</text>';
      
      svg += '<text x="' + q3_x + '" y="' + q3_y + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="11" font-weight="bold" opacity="0.8">Low priority</text>';
      svg += '<text x="' + q3_x + '" y="' + (q3_y + 14) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="10" opacity="0.6">Not worth optimizing</text>';
      
      
      // Points with interactivity
      points.forEach(function(p, index) {
        var x = pad + ((p.x / maxImp) * (w - pad * 2));
        var y = h - pad - ((p.y / maxPos) * (h - pad * 2));
        var col = p.y <= 3 ? 'var(--success)' : p.y <= 10 ? 'var(--sev-medium)' : p.y <= 20 ? 'var(--sev-high)' : 'var(--sev-critical)';
        var r = Math.max(6, Math.min(16, 6 + (p.x / maxImp) * 10));
        
        // Clickable circle with data attributes
        svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" opacity="0.8" class="kom-point" data-index="' + index + '" data-keyword="' + escH(p.keyword || '') + '" data-position="' + (p.y || 0).toFixed(1) + '" data-impressions="' + (p.x || 0) + '" data-clicks="' + (p.clicks || 0) + '" data-ctr="' + ((p.ctr || 0) * 100).toFixed(1) + '" style="cursor:pointer"><title>' + escH(p.keyword || '') + ' — Pos: ' + (p.y || 0).toFixed(1) + ', Imp: ' + (p.x || 0) + '</title></circle>';
      });
      
      // Callout annotations for top opportunities (bottom-right quadrant)
      // Target: high impressions + low ranking (not on page 1)
      var topOpportunities = points
        .filter(function(p) { return p.x > maxImp * 0.5 && p.y > 10; })
        .sort(function(a, b) { return (b.x) - (a.x); })
        .slice(0, 3);
      
      topOpportunities.forEach(function(p, i) {
        var x = pad + ((p.x / maxImp) * (w - pad * 2));
        var y = h - pad - ((p.y / maxPos) * (h - pad * 2));
        var offsetX = i === 0 ? 30 : i === 1 ? -30 : 0;
        var offsetY = i === 0 ? -20 : i === 1 ? -20 : -40;
        
        // Callout line
        svg += '<line x1="' + x + '" y1="' + y + '" x2="' + (x + offsetX) + '" y2="' + (y + offsetY) + '" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrowhead)"/>';
        
        // Callout text
        svg += '<text x="' + (x + offsetX + 5) + '" y="' + (y + offsetY - 5) + '" fill="var(--accent)" font-size="11" font-weight="bold">Start here</text>';
      });
      
      // Arrow marker for callouts
      svg += '<defs><marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0, 10 3.5, 0 7" fill="var(--accent)"/></marker></defs>';
      
      svg += '</svg>';
      container.innerHTML = narrativeText + svg;
      
      // Add click handlers for interactivity
      var svgElement = container.querySelector('svg');
      if (svgElement) {
        var circles = svgElement.querySelectorAll('circle[data-keyword]');
        circles.forEach(function(circle) {
        circle.addEventListener('click', function() {
          var keyword = this.getAttribute('data-keyword');
          var position = this.getAttribute('data-position');
          var impressions = this.getAttribute('data-impressions');
          var clicks = this.getAttribute('data-clicks');
          var ctr = this.getAttribute('data-ctr');
          
          // Create modal
          var modal = document.createElement('div');
          modal.className = 'kom-modal-overlay';
          modal.innerHTML = '<div class="kom-modal">' +
            '<div class="kom-modal-header">' +
              '<h3>' + escH(keyword) + '</h3>' +
              '<button class="kom-modal-close">&times;</button>' +
            '</div>' +
            '<div class="kom-modal-body">' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">Current Position:</span>' +
                '<span class="kom-modal-value">' + position + '</span>' +
              '</div>' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">Impressions:</span>' +
                '<span class="kom-modal-value">' + parseInt(impressions).toLocaleString() + '</span>' +
              '</div>' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">Clicks:</span>' +
                '<span class="kom-modal-value">' + clicks + '</span>' +
              '</div>' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">CTR:</span>' +
                '<span class="kom-modal-value">' + ctr + '%</span>' +
              '</div>' +
            '</div>' +
            '<div class="kom-modal-footer">' +
              '<button class="kom-modal-action" onclick="switchView("action", "task-1")">→ Fix this keyword</button>' +
            '</div>' +
          '</div>';
          
          document.body.appendChild(modal);
          
          // Close modal handlers
          modal.querySelector('.kom-modal-close').addEventListener('click', function() {
            document.body.removeChild(modal);
          });
          modal.addEventListener('click', function(e) {
            if (e.target === modal) {
              document.body.removeChild(modal);
            }
          });
        });
      });
    }

    // Geo table
    var geo = D.geo || {};
    var geoRows = geo.rows || [];
    var geoContainer = document.getElementById('explore-geo');
    if (geoRows.length === 0) {
      geoContainer.innerHTML = '<p class="empty-state">No geographic data available.</p>';
    } else {
      var table = '<table class="geo-table"><thead><tr><th>Country</th><th>Clicks</th><th>Impressions</th><th>CTR</th><th>Position</th></tr></thead><tbody>';
      geoRows.slice(0, 15).forEach(function(c) {
        table += '<tr><td>' + escH(countryName(c.country)) + '</td><td>' + (c.clicks || 0) + '</td><td>' + (c.impressions || 0).toLocaleString() + '</td><td>' + ((c.avgCTR || 0) * 100).toFixed(1) + '%</td><td>' + (c.avgPosition || 0).toFixed(1) + '</td></tr>';
      });
      table += '</tbody></table>';
      geoContainer.innerHTML = table;
    }

    // KPI Trend Chart (dual-axis: Clicks left, Impressions right)
    var trend = D.kpiTrend;
    if (trend && trend.hasData && trend.days && trend.days.length >= 2) {
      var kpiContainer = document.getElementById('kpi-trend-chart');
      if (kpiContainer) {
        var days = trend.days;
        var w = 600, h = 140, padL = 40, padR = 50, padT = 12, padB = 20;
        var plotW = w - padL - padR;
        var plotH = h - padT - padB;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
        var clicksCeiling = _niceCeiling(maxClicks);
        var impressionsCeiling = _niceCeiling(maxImpressions);

        var kpiSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="KPI trend — clicks (left axis) and impressions (right axis)">';
        // Grid lines with dual-axis ticks
        for (var g = 0; g <= 3; g++) {
          var gy = padT + plotH * (1 - g / 3);
          kpiSvg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          kpiSvg += '<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" fill="var(--accent)" font-size="8">' + Math.round(clicksCeiling * g / 3) + '</text>';
          kpiSvg += '<text x="' + (w - padR + 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="start" fill="var(--sev-medium)" font-size="8">' + _formatAxisLabel(Math.round(impressionsCeiling * g / 3)) + '</text>';
        }
        // Axis labels
        kpiSvg += '<text x="4" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="8" text-anchor="start" transform="rotate(-90, 10, ' + (padT + plotH / 2) + ')">Clicks</text>';
        kpiSvg += '<text x="' + (w - 4) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="8" text-anchor="end" transform="rotate(90, ' + (w - 10) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';

        // Click line (left axis)
        var clickPoints = days.map(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.clicks / clicksCeiling);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + clickPoints + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions line (right axis)
        var impPoints = days.map(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels (first, middle, last)
        var dateIdxs = [0, Math.floor(days.length / 2), days.length - 1];
        dateIdxs.forEach(function(idx) {
          var x = padL + (idx / (days.length - 1)) * plotW;
          var label = days[idx].date.replace(/^d{4}-/, '');
          kpiSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Action event markers on KPI trend
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = padL + (ei / (days.length - 1)) * plotW;
              kpiSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + padT + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              kpiSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (padT - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        kpiSvg += '</svg>';
        kpiContainer.innerHTML = kpiSvg;
      }
    }

    // Explore trend chart (dual-axis: Clicks left, Impressions right)
    if (trend && trend.hasData && trend.days && trend.days.length >= 3) {
      var exploreTrendContainer = document.getElementById('explore-trend-chart');
      if (exploreTrendContainer) {
        var days = trend.days;
        var w = 600, h = 180, padL = 40, padR = 50, padT = 12, padB = 20;
        var plotW = w - padL - padR;
        var plotH = h - padT - padB;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
        var clicksCeiling = _niceCeiling(maxClicks);
        var impressionsCeiling = _niceCeiling(maxImpressions);

        var exploreSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)">';

        // Area fill gradient
        exploreSvg += '<defs><linearGradient id="etg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.12"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

        // Grid lines with dual-axis ticks
        for (var g = 0; g <= 4; g++) {
          var gy = padT + plotH * (1 - g / 4);
          exploreSvg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          exploreSvg += '<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" fill="var(--accent)" font-size="8">' + Math.round(clicksCeiling * g / 4) + '</text>';
          exploreSvg += '<text x="' + (w - padR + 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="start" fill="var(--sev-medium)" font-size="8">' + _formatAxisLabel(Math.round(impressionsCeiling * g / 4)) + '</text>';
        }
        // Axis labels
        exploreSvg += '<text x="4" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="8" text-anchor="start" transform="rotate(-90, 10, ' + (padT + plotH / 2) + ')">Clicks</text>';
        exploreSvg += '<text x="' + (w - 4) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="8" text-anchor="end" transform="rotate(90, ' + (w - 10) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';

        // Click area + line (left axis)
        var clickPts = [];
        var clickCoords = [];
        days.forEach(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.clicks / clicksCeiling);
          clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
          clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
        });
        exploreSvg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#etg)"/>';
        exploreSvg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions line (right axis)
        var impPoints = days.map(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        exploreSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels
        var dateIdxs = [0, Math.floor(days.length / 4), Math.floor(days.length / 2), Math.floor(days.length * 3 / 4), days.length - 1];
        dateIdxs.forEach(function(idx) {
          if (idx >= days.length) return;
          var x = padL + (idx / (days.length - 1)) * plotW;
          var label = days[idx].date.replace(/^d{4}-/, '');
          exploreSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Hover dots with dual-axis tooltip
        clickCoords.forEach(function(pt) {
          var dateLabel = pt.date.replace(/^d{4}-/, '');
          var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
          exploreSvg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
          exploreSvg += '<title>' + dow + ' ' + dateLabel + ': ' + pt.clicks + ' clicks · ' + pt.impressions + ' impressions</title>';
          exploreSvg += '</circle>';
        });

        // Action event markers
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = padL + (ei / (days.length - 1)) * plotW;
              exploreSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + padT + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              exploreSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (padT - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        exploreSvg += '</svg>';
        exploreTrendContainer.innerHTML = exploreSvg;
      }
    }
  }

  // ══════════════════════════════════════════════════════════════
  // MINI TREND CHART (Pulse Layer 1) + TIME RANGE SELECTOR
  // ══════════════════════════════════════════════════════════════

  function _niceCeiling(val) {
    if (val <= 5) return Math.max(5, Math.ceil(val));
    if (val <= 10) return 10;
    if (val <= 50) return Math.ceil(val / 10) * 10;
    if (val <= 100) return Math.ceil(val / 20) * 20;
    if (val <= 500) return Math.ceil(val / 50) * 50;
    if (val <= 1000) return Math.ceil(val / 100) * 100;
    if (val <= 5000) return Math.ceil(val / 500) * 500;
    return Math.ceil(val / 1000) * 1000;
  }
  function _formatAxisLabel(val) {
    if (val >= 1000) return (val / 1000) + 'K';
    return String(val);
  }

  function _renderMiniTrendSlice(days, viewMode) {
    var container = document.getElementById('mini-trend-chart');
    if (!container || !days || days.length < 2) return;

    var isChangeView = viewMode === 'change';
    var w = 400, h = 100, padL = 30, padR = 40, padT = 6, padB = 18;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Transform data for Change % view
    var plotDays = days;
    if (isChangeView) {
      var baseClicks = days[0].clicks || 1;
      var baseImpressions = days[0].impressions || 1;
      plotDays = days.map(function(d) {
        return {
          date: d.date,
          clicks: ((d.clicks / baseClicks) - 1) * 100,
          impressions: ((d.impressions / baseImpressions) - 1) * 100,
          rawClicks: d.clicks,
          rawImpressions: d.impressions
        };
      });
    }

    var clickVals = plotDays.map(function(d) { return d.clicks; });
    var impVals = plotDays.map(function(d) { return d.impressions; });

    var maxClicks, maxImpressions, minClicks, minImpressions, clicksCeiling, impressionsCeiling, clicksFloor, impressionsFloor;
    if (isChangeView) {
      maxClicks = Math.max.apply(null, clickVals);
      minClicks = Math.min.apply(null, clickVals);
      maxImpressions = Math.max.apply(null, impVals);
      minImpressions = Math.min.apply(null, impVals);
      var absMaxC = Math.max(Math.abs(maxClicks), Math.abs(minClicks), 10);
      var absMaxI = Math.max(Math.abs(maxImpressions), Math.abs(minImpressions), 10);
      clicksCeiling = _niceCeiling(absMaxC);
      impressionsCeiling = _niceCeiling(absMaxI);
      clicksFloor = -clicksCeiling;
      impressionsFloor = -impressionsCeiling;
    } else {
      maxClicks = Math.max.apply(null, clickVals) || 1;
      maxImpressions = Math.max.apply(null, impVals) || 1;
      clicksCeiling = _niceCeiling(maxClicks);
      impressionsCeiling = _niceCeiling(maxImpressions);
      clicksFloor = 0;
      impressionsFloor = 0;
    }

    var clickRange = clicksCeiling - clicksFloor;
    var impRange = impressionsCeiling - impressionsFloor;

    var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;cursor:crosshair" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)" id="mini-trend-svg">';
    svg += '<defs><linearGradient id="mtg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.15"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

    // Left Y-axis
    var leftLabel = isChangeView ? 'Clicks %' : 'Clicks';
    var rightLabel = isChangeView ? 'Imp %' : 'Impressions';
    svg += '<text x="2" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="7" text-anchor="start" transform="rotate(-90, 8, ' + (padT + plotH / 2) + ')">' + leftLabel + '</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">' + (isChangeView ? '+' + clicksCeiling + '%' : clicksCeiling) + '</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">' + (isChangeView ? clicksFloor + '%' : '0') + '</text>';

    // Right Y-axis
    svg += '<text x="' + (w - 2) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="end" transform="rotate(90, ' + (w - 8) + ', ' + (padT + plotH / 2) + ')">' + rightLabel + '</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">' + (isChangeView ? '+' + impressionsCeiling + '%' : _formatAxisLabel(impressionsCeiling)) + '</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">' + (isChangeView ? impressionsFloor + '%' : '0') + '</text>';

    // Zero line for Change % view
    if (isChangeView) {
      var zeroY = padT + plotH * (1 - (0 - clicksFloor) / clickRange);
      svg += '<line x1="' + padL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + zeroY.toFixed(1) + '" stroke="var(--text-tertiary)" stroke-width="0.5" stroke-dasharray="2" opacity="0.5"/>';
    }

    // Clicks area + line
    var clickPts = [];
    var clickCoords = [];
    plotDays.forEach(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - (d.clicks - clicksFloor) / clickRange);
      clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
      clickCoords.push({
        x: x, y: y, date: d.date,
        clicks: isChangeView ? d.rawClicks : d.clicks,
        impressions: isChangeView ? d.rawImpressions : d.impressions,
        clicksPct: isChangeView ? d.clicks : null,
        impressionsPct: isChangeView ? d.impressions : null
      });
    });

    if (!isChangeView) {
      svg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#mtg)"/>';
    }
    svg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';

    // Impressions line
    var impPts = plotDays.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - (d.impressions - impressionsFloor) / impRange);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + impPts + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.2" stroke-dasharray="4,2" opacity="0.7"/>';

    // Diagnostic annotations (from actionEvents + detected events)
    var events = D.actionEvents || [];
    var annotations = _buildAnnotations(days, events);
    annotations.forEach(function(ann) {
      for (var ai = 0; ai < days.length; ai++) {
        if (days[ai].date === ann.date) {
          var ax = padL + (ai / (days.length - 1)) * plotW;
          var annColor = ann.type === 'action' ? 'var(--accent)' : ann.type === 'rank-shift' ? 'var(--sev-medium)' : 'var(--sev-critical)';
          svg += '<line x1="' + ax.toFixed(1) + '" y1="' + padT + '" x2="' + ax.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="' + annColor + '" stroke-width="0.8" stroke-dasharray="2" opacity="0.6"/>';
          svg += '<text x="' + ax.toFixed(1) + '" y="' + (padT - 1) + '" fill="' + annColor + '" font-size="5" text-anchor="middle">' + escH(ann.shortLabel) + '</text>';
          break;
        }
      }
    });

    // Interactive hover zones (invisible rects for each day, trigger styled tooltip)
    clickCoords.forEach(function(pt, idx) {
      var barW = plotW / days.length;
      var rx = pt.x - barW / 2;
      svg += '<rect x="' + rx.toFixed(1) + '" y="' + padT + '" width="' + barW.toFixed(1) + '" height="' + plotH + '" fill="transparent" class="chart-hover-zone" data-idx="' + idx + '" />';
    });

    // Date labels
    var firstDate = days[0].date.replace(/^d{4}-/, '');
    var lastDate = days[days.length - 1].date.replace(/^d{4}-/, '');
    svg += '<text x="' + padL + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="start">' + firstDate + '</text>';
    svg += '<text x="' + (w - padR) + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="end">' + lastDate + '</text>';

    // Legend
    svg += '<text x="' + (w / 2 - 25) + '" y="' + (h - 2) + '" fill="var(--accent)" font-size="7" text-anchor="end">● ' + leftLabel + '</text>';
    svg += '<text x="' + (w / 2 + 25) + '" y="' + (h - 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="start">┄ ' + rightLabel + '</text>';

    svg += '</svg>';
    container.innerHTML = svg;

    // Store coords for tooltip handler
    window.__chartCoords = clickCoords;
    window.__chartAnnotations = annotations;
    window.__chartIsChangeView = isChangeView;
    _attachTooltipHandlers();
  }

  /** Build diagnostic annotations from events + inferred signals */
  function _buildAnnotations(days, actionEvents) {
    var annotations = [];
    // User action events
    (actionEvents || []).forEach(function(evt) {
      annotations.push({ date: evt.date, type: 'action', shortLabel: 'Action', detail: evt.title || 'Action taken' });
    });
    // Detect rank shifts: >30% change in clicks day-over-day
    for (var di = 1; di < days.length; di++) {
      var prev = days[di - 1];
      var cur = days[di];
      if (prev.impressions > 10 && cur.impressions > 10) {
        var impChange = Math.abs(cur.impressions - prev.impressions) / prev.impressions;
        if (impChange > 0.5) {
          annotations.push({
            date: cur.date, type: 'rank-shift', shortLabel: 'Shift',
            detail: 'Impressions ' + (cur.impressions > prev.impressions ? 'surged' : 'dropped') + ' ' + Math.round(impChange * 100) + '%'
          });
        }
      }
      if (prev.clicks >= 3 && cur.clicks === 0) {
        annotations.push({ date: cur.date, type: 'traffic-drop', shortLabel: 'Drop', detail: 'Clicks dropped to zero (was ' + prev.clicks + ')' });
      }
    }
    // Deduplicate by date (keep first per date)
    var seen = {};
    return annotations.filter(function(a) {
      if (seen[a.date]) return false;
      seen[a.date] = true;
      return true;
    });
  }

  /** Attach mouseover/mouseout handlers for styled tooltip */
  function _attachTooltipHandlers() {
    var tooltip = document.getElementById('chart-tooltip');
    var svgEl = document.getElementById('mini-trend-svg');
    if (!tooltip || !svgEl) return;

    svgEl.addEventListener('mousemove', function(e) {
      var zones = svgEl.querySelectorAll('.chart-hover-zone');
      var rect = svgEl.getBoundingClientRect();
      var scaleX = 400 / rect.width;
      var localX = (e.clientX - rect.left) * scaleX;

      // Find closest day index
      var coords = window.__chartCoords || [];
      if (!coords.length) return;
      var closest = 0;
      var minDist = Infinity;
      for (var ci = 0; ci < coords.length; ci++) {
        var dist = Math.abs(coords[ci].x - localX);
        if (dist < minDist) { minDist = dist; closest = ci; }
      }
      var pt = coords[closest];
      if (!pt) return;

      var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
      var dateLabel = pt.date.replace(/^d{4}-/, '');
      var isChange = window.__chartIsChangeView;

      var html = '<strong>' + dow + ' ' + dateLabel + '</strong>';
      if (isChange && pt.clicksPct != null) {
        html += '<br><span style="color:var(--accent)">Clicks: ' + pt.clicks + ' (' + (pt.clicksPct >= 0 ? '+' : '') + pt.clicksPct.toFixed(1) + '% from baseline)</span>';
        html += '<br><span style="color:var(--sev-medium)">Impressions: ' + pt.impressions.toLocaleString() + ' (' + (pt.impressionsPct >= 0 ? '+' : '') + pt.impressionsPct.toFixed(1) + '% from baseline)</span>';
      } else {
        html += '<br><span style="color:var(--accent)">' + pt.clicks + ' clicks (left axis)</span>';
        html += '<br><span style="color:var(--sev-medium)">' + pt.impressions.toLocaleString() + ' impressions (right axis)</span>';
      }

      // Check for annotations on this date
      var anns = window.__chartAnnotations || [];
      for (var ai = 0; ai < anns.length; ai++) {
        if (anns[ai].date === pt.date) {
          html += '<br><span style="color:var(--sev-medium);font-style:italic">📌 ' + escH(anns[ai].detail) + '</span>';
        }
      }

      tooltip.innerHTML = html;
      tooltip.style.display = 'block';

      // Position tooltip near cursor
      var container = document.getElementById('mini-trend-container');
      if (container) {
        var contRect = container.getBoundingClientRect();
        var left = e.clientX - contRect.left + 12;
        var top = e.clientY - contRect.top - 10;
        if (left + 200 > contRect.width) left = left - 220;
        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
      }
    });

    svgEl.addEventListener('mouseleave', function() {
      if (tooltip) tooltip.style.display = 'none';
    });
  }

  // ── Chart view mode state ──────────────────────────────────────
  var __chartViewMode = 'values';
  var __chartRangeDays = null;

  window.renderMiniTrendChart = function() {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days || trend.days.length < 3) return;
    __chartRangeDays = trend.days.length;
    _renderMiniTrendSlice(trend.days, __chartViewMode);
  };

  window.setChartRange = function(rangeDays) {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days) return;

    var allDays = trend.days;
    var days = rangeDays >= allDays.length ? allDays : allDays.slice(allDays.length - rangeDays);
    __chartRangeDays = rangeDays;

    // Update active button
    document.querySelectorAll('.chart-range-selector .range-btn').forEach(function(btn) {
      var btnRange = parseInt(btn.getAttribute('data-range'), 10);
      btn.classList.toggle('active', btnRange === rangeDays);
    });

    // Update day count label
    var dayLabel = document.getElementById('chart-day-count');
    if (dayLabel) dayLabel.textContent = days.length + ' days';

    _renderMiniTrendSlice(days, __chartViewMode);
  };

  window.setChartView = function(mode) {
    __chartViewMode = mode;
    // Update active button
    document.querySelectorAll('.chart-view-toggle .view-btn').forEach(function(btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === mode);
    });
    // Re-render with current range
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days) return;
    var allDays = trend.days;
    var days = __chartRangeDays && __chartRangeDays < allDays.length
      ? allDays.slice(allDays.length - __chartRangeDays)
      : allDays;
    _renderMiniTrendSlice(days, mode);
  };

  // Expose renderExploreCharts globally
  window.renderExploreCharts = renderExploreCharts;
  }


  // 8. PAGESPEED MODULE - On-demand testing, trends, custom URLs
  
  // ══════════════════════════════════════════════════════════════
  // PAGESPEED — On-demand testing & trends
  // ══════════════════════════════════════════════════════════════

  window.retestPageSpeed = function(strategy) {
    var btn = document.getElementById('cwv-retest-btn');
    var grid = document.getElementById('cwv-results-grid');
    strategy = strategy || document.querySelector('.cwv-strat-btn.active')?.textContent?.includes('Desktop') ? 'desktop' : 'mobile';

    if (btn) { btn.disabled = true; btn.textContent = '⏳ Testing…'; }
    if (grid) { grid.style.opacity = '0.5'; }

    showToast('Running PageSpeed test (' + strategy + ')… this takes ~60s');

    fetch('/dashboard/pagespeed-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategy: strategy })
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (!data.success) throw new Error(data.error || 'Test failed');
      showToast('✓ ' + data.pagesAudited + ' pages tested — avg score ' + Math.round(data.avgScore) + '/100. Reloading…');
      setTimeout(function() { location.reload(); }, 1500);
    })
    .catch(function(err) {
      showToast('⚠️ PageSpeed test failed: ' + err.message);
      if (btn) { btn.disabled = false; btn.textContent = '⟳ Retest'; }
      if (grid) { grid.style.opacity = '1'; }
    });
  };

  window.testCustomUrl = function(e) {
    if (e) e.preventDefault();
    var input = document.getElementById('cwv-url-input');
    var url = (input?.value || '').trim();
    if (!url) { showToast('Enter a URL to test'); return; }
    if (!url.startsWith('http')) url = 'https://' + url;

    var strategy = document.querySelector('.cwv-strat-btn.active')?.textContent?.includes('Desktop') ? 'desktop' : 'mobile';

    showToast('Testing ' + url + ' (' + strategy + ')…');

    fetch('/dashboard/pagespeed-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: [url], strategy: strategy })
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (!data.success) throw new Error(data.error || 'Test failed');
      if (data.pages && data.pages[0]) {
        var p = data.pages[0];
        var score = Math.round(p.score);
        var color = score >= 90 ? '#22c55e' : score >= 50 ? '#f59e0b' : '#ef4444';
        var cwv = p.cwv || {};
        var metricsHtml = '';
        if (cwv.lcp?.value != null) metricsHtml += '<span class="cwv-metric cwv-' + (cwv.lcp.rating || 'unknown') + '">LCP ' + (cwv.lcp.value / 1000).toFixed(2) + 's</span>';
        if (cwv.inp?.value != null) metricsHtml += '<span class="cwv-metric cwv-' + (cwv.inp.rating || 'unknown') + '">INP ' + Math.round(cwv.inp.value) + 'ms</span>';
        if (cwv.cls?.value != null) metricsHtml += '<span class="cwv-metric cwv-' + (cwv.cls.rating || 'unknown') + '">CLS ' + cwv.cls.value.toFixed(3) + '</span>';

        var path = url;
        try { path = new URL(url).pathname; } catch(ex) {}

        var card = '<div class="cwv-page-card cwv-custom-result" style="border-color:' + color + '">'
          + '<div class="cwv-page-header"><span class="cwv-page-path">' + path + ' <span class="cwv-custom-badge">custom</span></span>'
          + '<span class="cwv-page-score" style="color:' + color + '">' + score + '/100</span></div>'
          + '<div class="cwv-metrics">' + metricsHtml + '</div></div>';

        var grid = document.getElementById('cwv-results-grid');
        if (grid) grid.insertAdjacentHTML('afterbegin', card);
        showToast('✓ ' + path + ' → ' + score + '/100');
      } else {
        showToast('Test completed but no scores returned');
      }
      if (input) input.value = '';
    })
    .catch(function(err) {
      showToast('⚠️ Test failed: ' + err.message);
    });
  };

  window.loadPageSpeedTrends = function() {
    var area = document.getElementById('cwv-trend-area');
    var btn = document.getElementById('cwv-trend-btn');
    if (!area) return;

    // Toggle: if already visible, hide and return
    if (area.style.display !== 'none') {
      area.style.display = 'none';
      if (btn) btn.textContent = '📈 Trends';
      return;
    }

    area.style.display = 'block';
    area.innerHTML = '<div style="text-align:center;padding:var(--space-md);color:var(--text-tertiary)">Loading trends…</div>';
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Loading…'; }

    fetch('/dashboard/pagespeed-history')
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (btn) { btn.disabled = false; btn.textContent = '📈 Trends'; }
      if (!data.success || !data.history || data.history.length === 0) {
        area.innerHTML = '<div class="cwv-trend-empty">No trend data yet — scores will accumulate after each test run.</div>';
        return;
      }
      renderTrendChart(area, data.history);
    })
    .catch(function(err) {
      if (btn) { btn.disabled = false; btn.textContent = '📈 Trends'; }
      area.innerHTML = '<div class="cwv-trend-empty">Failed to load trends: ' + err.message + '</div>';
    });
  };

  function renderTrendChart(container, history) {
    // history = [{auditedAt, strategy, avgScore, pages: [{url, score, lcp, inp, cls, fcp}]}, ...]
    if (history.length < 2) {
      container.innerHTML = '<div class="cwv-trend-empty">Need at least 2 test runs to show trends. Current: ' + history.length + ' run(s).</div>';
      return;
    }

    // Build avg score line + per-page lines
    var dates = history.map(function(h) {
      var d = new Date(h.auditedAt);
      return (d.getMonth()+1) + '/' + d.getDate();
    });
    var avgScores = history.map(function(h) { return h.avgScore || 0; });

    // Gather all unique URLs across history
    var urlSet = {};
    history.forEach(function(h) { (h.pages || []).forEach(function(p) { urlSet[p.url] = true; }); });
    var urls = Object.keys(urlSet);

    // Build per-URL score series
    var urlSeries = urls.map(function(url) {
      return {
        url: url,
        path: (function() { try { return new URL(url).pathname; } catch(e) { return url; } })(),
        scores: history.map(function(h) {
          var page = (h.pages || []).find(function(p) { return p.url === url; });
          return page ? page.score : null;
        })
      };
    });

    // SVG sparkline for avg score
    var w = 400, h = 80, pad = 5;
    var minS = Math.min.apply(null, avgScores.filter(function(s) { return s > 0; })) - 5;
    var maxS = Math.max.apply(null, avgScores) + 5;
    if (minS < 0) minS = 0;
    if (maxS > 100) maxS = 100;
    var range = maxS - minS || 1;

    var points = avgScores.map(function(s, i) {
      var x = pad + (i / (avgScores.length - 1)) * (w - 2 * pad);
      var y = pad + (1 - (s - minS) / range) * (h - 2 * pad);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');

    var latest = avgScores[avgScores.length - 1];
    var prev = avgScores[avgScores.length - 2];
    var delta = latest - prev;
    var deltaStr = delta > 0 ? '+' + delta : '' + delta;
    var deltaColor = delta >= 0 ? 'var(--success)' : 'var(--sev-critical)';

    var html = '<div class="cwv-trend-header">'
      + '<h3 class="subsection-heading">📈 Performance Trends</h3>'
      + '<span class="cwv-trend-summary">Latest avg: <strong>' + Math.round(latest) + '</strong>/100'
      + ' <span style="color:' + deltaColor + '">(' + deltaStr + ')</span>'
      + ' over ' + history.length + ' tests</span>'
      + '</div>';

    // SVG chart
    var lineColor = latest >= 90 ? '#22c55e' : latest >= 50 ? '#f59e0b' : '#ef4444';
    html += '<div class="cwv-trend-chart">'
      + '<svg viewBox="0 0 ' + w + ' ' + h + '" class="cwv-sparkline-svg">'
      + '<polyline points="' + points + '" fill="none" stroke="' + lineColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

    // Dots
    avgScores.forEach(function(s, i) {
      var x = pad + (i / (avgScores.length - 1)) * (w - 2 * pad);
      var y = pad + (1 - (s - minS) / range) * (h - 2 * pad);
      html += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3" fill="' + lineColor + '"/>';
    });
    html += '</svg>';

    // X-axis labels
    html += '<div class="cwv-trend-dates">';
    dates.forEach(function(d, i) {
      if (i === 0 || i === dates.length - 1 || dates.length <= 5 || i % Math.ceil(dates.length / 5) === 0) {
        var pct = (i / (dates.length - 1)) * 100;
        html += '<span style="left:' + pct + '%">' + d + '</span>';
      }
    });
    html += '</div></div>';

    // Per-page table
    if (urlSeries.length > 0) {
      html += '<div class="cwv-trend-pages"><table class="cwv-trend-table"><thead><tr><th>Page</th>';
      dates.forEach(function(d) { html += '<th>' + d + '</th>'; });
      html += '</tr></thead><tbody>';
      urlSeries.forEach(function(us) {
        html += '<tr><td class="cwv-trend-page-path" title="' + us.url + '">' + us.path + '</td>';
        us.scores.forEach(function(s) {
          if (s == null) { html += '<td class="cwv-trend-na">—</td>'; return; }
          var c = s >= 90 ? 'var(--success)' : s >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
          html += '<td style="color:' + c + ';font-weight:600">' + Math.round(s) + '</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table></div>';
    }

    container.innerHTML = html;
  }


  // 9. PERIOD TOGGLE MODULE - 7d/28d period switching for Pulse
  
  // ═════════════════════════════════════════════════════════════
  // PERIOD TOGGLE — Unified time window switching
  // ═════════════════════════════════════════════════════════════

  (function initPeriodToggle() {
    var saved = localStorage.getItem('cockpit-period');
    if (saved === '28d') {
      // Will be applied after DOM ready
      window.__pendingPeriod = '28d';
    }
  })();

  /**
   * Switch the Pulse tab to a different time period.
   * Re-computes all KPIs from the embedded daily data and updates DOM atomically.
   */
  // Cache the server-rendered 7d diagnosis so we can restore it when toggling back
  var __serverDiagnosis7d = D.diagnosis || null;

  window.switchPeriod = function(mode) {
    if (mode !== '7d' && mode !== '28d') return;

    var kpiTrend = D.kpiTrend;
    if (!kpiTrend || !kpiTrend.hasData || !kpiTrend.days || kpiTrend.days.length < 8) {
      window.showToast && window.showToast('Not enough data for period switch', 'warning');
      return;
    }

    localStorage.setItem('cockpit-period', mode);

    // Update toggle UI
    var btns = document.querySelectorAll('.period-btn');
    btns.forEach(function(btn) {
      btn.classList.toggle('active', btn.getAttribute('data-period') === mode);
    });

    // Compute new time context
    var ctx = _buildClientTimeContext(kpiTrend, mode);
    if (!ctx) {
      window.showToast && window.showToast('Insufficient data for ' + mode + ' view', 'warning');
      return;
    }

    // Compute period KPIs
    var pk = _computeClientPeriodKPIs(ctx);

    // For 7d: prefer the server-rendered diagnosis (it uses full scatter data)
    // For 28d: compute client-side since the server only computed 7d
    var diagnosis;
    if (mode === '7d' && __serverDiagnosis7d) {
      diagnosis = __serverDiagnosis7d;
    } else {
      diagnosis = _clientDiagnose(pk, D);
    }

    // Update DOM atomically
    _updatePulseDOM(pk, ctx, diagnosis, mode);

    // Annotate chart with period markers
    if (window.annotateTrendChart) window.annotateTrendChart(mode);
  };

  /**
   * Initialize period toggle on DOM ready — apply saved preference
   */
  window.addEventListener('DOMContentLoaded', function() {
    if (window.__pendingPeriod === '28d') {
      setTimeout(function() { window.switchPeriod('28d'); }, 100);
    }
  });

  // ── Client-side TimeContext builder ──────────────────────────

  function _buildClientTimeContext(kpiTrend, mode) {
    var periodDays = mode === '28d' ? 28 : 7;
    var minRequired = Math.ceil(periodDays * 0.6);
    var days = kpiTrend.days;

    var byDate = {};
    days.forEach(function(d) { byDate[d.date] = d; });

    var latestDate = new Date(days[days.length - 1].date + 'T00:00:00Z');
    var currentDays = [];
    var comparisonDays = [];

    for (var i = 0; i < periodDays; i++) {
      var curKey = _fmtD(new Date(latestDate.getTime() - i * 86400000));
      var cmpKey = _fmtD(new Date(latestDate.getTime() - (i + periodDays) * 86400000));
      if (byDate[curKey]) currentDays.push(byDate[curKey]);
      if (byDate[cmpKey]) comparisonDays.push(byDate[cmpKey]);
    }

    if (currentDays.length < minRequired) return null;

    currentDays.sort(function(a, b) { return a.date.localeCompare(b.date); });
    comparisonDays.sort(function(a, b) { return a.date.localeCompare(b.date); });

    var curStart = _fmtD(new Date(latestDate.getTime() - (periodDays - 1) * 86400000));
    var curEnd = days[days.length - 1].date;
    var cmpStart = _fmtD(new Date(latestDate.getTime() - (periodDays * 2 - 1) * 86400000));
    var cmpEnd = _fmtD(new Date(latestDate.getTime() - periodDays * 86400000));

    return {
      mode: mode,
      daysInPeriod: periodDays,
      currentPeriod: { start: curStart, end: curEnd },
      comparisonPeriod: { start: cmpStart, end: cmpEnd },
      label: _fmtLabel(curStart, curEnd, cmpStart, cmpEnd),
      currentDays: currentDays,
      comparisonDays: comparisonDays
    };
  }

  function _computeClientPeriodKPIs(ctx) {
    var cur = ctx.currentDays;
    var cmp = ctx.comparisonDays;

    function sum(arr, key) { return arr.reduce(function(s, d) { return s + (d[key] || 0); }, 0); }
    function avg(arr, key) {
      var vals = arr.filter(function(d) { return d[key] != null; });
      return vals.length > 0 ? vals.reduce(function(s, d) { return s + d[key]; }, 0) / vals.length : 0;
    }
    function pct(c, p) { return p === 0 ? (c > 0 ? 100 : null) : ((c - p) / p) * 100; }

    var curClicks = sum(cur, 'clicks');
    var curImp = sum(cur, 'impressions');
    var curCTR = curImp > 0 ? (curClicks / curImp) * 100 : 0;
    var curPos = avg(cur, 'position');

    var prevClicks = sum(cmp, 'clicks');
    var prevImp = sum(cmp, 'impressions');
    var prevCTR = prevImp > 0 ? (prevClicks / prevImp) * 100 : 0;
    var prevPos = avg(cmp, 'position');

    return {
      clicks: curClicks,
      impressions: curImp,
      ctr: curCTR,
      position: curPos,
      clicksDelta: pct(curClicks, prevClicks),
      impressionsDelta: pct(curImp, prevImp),
      ctrDelta: pct(curCTR, prevCTR),
      positionDelta: pct(curPos, prevPos),
      potential: curCTR < 5 && curImp > 0 ? Math.round(curImp * (0.05 - curCTR / 100)) : 0
    };
  }

  // ── Lightweight client-side diagnosis ───────────────────────
  // Simplified version of the server-side engine for instant period switching

  function _clientDiagnose(pk, data) {
    var impD = pk.impressionsDelta != null ? pk.impressionsDelta / 100 : 0;
    var clkD = pk.clicksDelta != null ? pk.clicksDelta / 100 : 0;
    var posD = pk.positionDelta != null ? pk.positionDelta / 100 : 0;
    var unindexed = (data.indexingResults && data.indexingResults.summary) ? data.indexingResults.summary.notIndexed || 0 : 0;

    // Derive page-1 zero-click count from scatter data (same logic as server)
    var scatter = data.scatter || {};
    var points = scatter.points || [];
    var page1Keywords = points.filter(function(p) { return p.y <= 10 && p.x >= 1; }).length;
    var page1ZeroClick = points.filter(function(p) { return p.y <= 10 && p.x >= 1 && (p.clicks || 0) === 0; }).length;
    // Also check pre-computed count from server
    if (page1Keywords === 0 && data.page1ZeroClickCount) {
      page1Keywords = data.page1ZeroClickCount;
      page1ZeroClick = data.page1ZeroClickCount;
    }

    // Template 3: Page 1 CTR Collapse (high priority — matches server Template 3)
    if (page1Keywords >= 10 && page1ZeroClick / page1Keywords > 0.6) {
      var zeroPct = Math.round((page1ZeroClick / page1Keywords) * 100);
      return {
        severity: 'needs_attention',
        headlineText: page1Keywords + ' page-1 rankings earn zero clicks \u2014 snippet gap',
        diagnosisText: 'You\'re ranking on page 1 for ' + page1Keywords + ' searches but earning clicks on almost none of them (' + zeroPct + '% zero-click). Your titles and descriptions aren\'t matching what searchers expect to find \u2014 this is a snippet problem, not a ranking problem.',
        confidence: 'high',
        causeLabel: 'snippet gap'
      };
    }

    // Template 1: Index coverage drop
    if (unindexed > 0 && impD < -0.15) {
      return {
        severity: 'needs_attention',
        headlineText: 'Impressions dropped ' + Math.abs(Math.round(impD * 100)) + '% — indexing',
        diagnosisText: unindexed + ' page' + (unindexed !== 1 ? 's' : '') + ' dropped out of Google\'s index — that\'s the direct cause of your ' + Math.abs(Math.round(impD * 100)) + '% impression drop.',
        confidence: 'high',
        causeLabel: 'indexing'
      };
    }
    // Template 9: Broad decline
    if (impD < -0.20 && posD > 0.10 && clkD < -0.10) {
      return {
        severity: 'needs_attention',
        headlineText: 'Impressions, clicks, and rankings all declined',
        diagnosisText: 'Impressions, clicks, and rankings all declined — this pattern typically indicates a Google algorithm update or significant technical issue.',
        confidence: 'low',
        causeLabel: 'algorithm shift'
      };
    }
    // Template 2: Coverage narrowing
    if (posD < -0.10 && impD < -0.10) {
      return {
        severity: 'watch_this',
        headlineText: 'Rankings improved ' + Math.abs(Math.round(posD * 100)) + '% but impressions fell — coverage narrowing',
        diagnosisText: 'You\'re ranking better on fewer keywords. Check whether content was recently removed or consolidated.',
        confidence: 'medium',
        causeLabel: 'coverage narrowing'
      };
    }
    // Template 8: Impression growth without click growth
    if (impD > 0.15 && clkD < 0.05) {
      return {
        severity: 'watch_this',
        headlineText: 'Impressions grew ' + Math.round(impD * 100) + '% but clicks didn\'t follow — snippet gap',
        diagnosisText: 'More people are seeing your site but clicks haven\'t followed. Rewriting your top meta descriptions is the priority.',
        confidence: 'high',
        causeLabel: 'snippet gap'
      };
    }
    // Template 5: New traction
    if (impD > 0.10) {
      return {
        severity: 'on_track',
        headlineText: 'Impressions growing ' + Math.round(impD * 100) + '% — momentum building',
        diagnosisText: 'Your visibility is increasing. Focus on converting these impressions into clicks by improving your snippets.',
        confidence: 'medium',
        causeLabel: 'new traction'
      };
    }
    // Template 7: Stable with potential
    if (Math.abs(impD) < 0.05 && pk.potential > 100) {
      return {
        severity: 'on_track',
        headlineText: 'Stable week with untapped potential — near-miss opportunity',
        diagnosisText: 'Performance is stable. Your biggest lever is near-miss keywords just outside the top 3 — moving these up would add an estimated ' + pk.potential + ' additional visitors.',
        confidence: 'medium',
        causeLabel: 'near-miss opportunity'
      };
    }
    // Template 10: Fallback
    return {
      severity: 'on_track',
      headlineText: 'No significant changes this period',
      diagnosisText: 'Your performance is consistent with recent trends. Focus on the priority task below to make steady progress.',
      confidence: null,
      causeLabel: null
    };
  }

  // ── DOM updater — atomic Pulse refresh ──────────────────────

  function _updatePulseDOM(pk, ctx, diagnosis, mode) {
    // Update PulseLede
    var ledeHL = document.querySelector('.lede-headline');
    var ledeDX = document.querySelector('.lede-diagnosis');
    var ledePeriod = document.querySelector('.lede-period');
    var ledeNums = document.querySelector('.lede-numbers');
    var ledeSection = document.querySelector('.pulse-lede');

    if (ledeHL) ledeHL.textContent = diagnosis.headlineText;
    if (ledeDX) ledeDX.textContent = diagnosis.diagnosisText;
    if (ledePeriod) ledePeriod.textContent = ctx.label;
    if (ledeNums) {
      var potText = pk.potential > 0 ? ' \u00b7 ' + pk.potential.toLocaleString() + ' untapped' : '';
      ledeNums.textContent = pk.impressions.toLocaleString() + ' saw you \u00b7 ' + pk.clicks.toLocaleString() + ' chose you' + potText;
    }
    if (ledeSection) ledeSection.setAttribute('data-severity', diagnosis.severity);

    // Update badge
    var badge = document.querySelector('.lede-badge');
    if (badge) {
      badge.className = 'lede-badge lede-badge-' + diagnosis.severity.replace(/_/g, '-');
      var label = badge.querySelector('.badge-label');
      var summary = badge.querySelector('.badge-summary');
      if (label) {
        label.textContent = diagnosis.severity === 'needs_attention' ? 'Action Needed'
          : diagnosis.severity === 'watch_this' ? 'Watch This' : 'On Track';
      }
      if (summary) {
        var txt = diagnosis.diagnosisText || '';
        var dashIdx = txt.indexOf(' \u2014 ');
        var periodIdx = txt.indexOf('. ');
        var cut = txt.length;
        if (dashIdx > 0 && dashIdx < cut) cut = dashIdx;
        if (periodIdx > 0 && periodIdx < cut) cut = periodIdx;
        summary.textContent = txt.substring(0, Math.min(cut, 80));
      }
    }

    // Update KPI cards
    var strip = document.getElementById('pulse-kpi-strip');
    if (strip) {
      var cards = strip.querySelectorAll('.kpi-card');
      var kpiMap = [
        { val: pk.clicks, delta: pk.clicksDelta, fmt: 'int' },
        { val: pk.impressions, delta: pk.impressionsDelta, fmt: 'locale' },
        { val: pk.ctr, delta: pk.ctrDelta, fmt: 'ctr' },
        { val: pk.position, delta: pk.positionDelta, fmt: 'pos' }
      ];
      for (var i = 0; i < Math.min(cards.length, kpiMap.length); i++) {
        var card = cards[i];
        var kpi = kpiMap[i];
        var valEl = card.querySelector('.kpi-value');
        var labelEl = card.querySelector('.kpi-label');
        if (valEl) {
          var linkEl = valEl.querySelector('.kpi-explore-link');
          var linkHTML = linkEl ? linkEl.outerHTML : '';
          if (kpi.fmt === 'locale') valEl.innerHTML = (kpi.val || 0).toLocaleString() + ' ' + linkHTML;
          else if (kpi.fmt === 'ctr') valEl.innerHTML = _fmtCTR(kpi.val) + ' ' + linkHTML;
          else if (kpi.fmt === 'pos') valEl.innerHTML = (kpi.val ? kpi.val.toFixed(1) : '\u2014') + ' ' + linkHTML;
          else valEl.innerHTML = (kpi.val || 0) + ' ' + linkHTML;
        }
        if (labelEl && kpi.delta != null) {
          var deltaEl = labelEl.querySelector('.kpi-delta');
          if (deltaEl) {
            var isLowerBetter = i === 3; // position
            var cls = isLowerBetter ? (kpi.delta < 0 ? 'positive' : kpi.delta > 0 ? 'negative' : '') : (kpi.delta > 0 ? 'positive' : kpi.delta < 0 ? 'negative' : '');
            deltaEl.className = 'kpi-delta ' + cls;
            deltaEl.textContent = (kpi.delta > 0 ? '+' : '') + kpi.delta.toFixed(1) + '%';
          }
        }
      }
    }

    // Update WoW strip period label
    var wowPeriod = document.querySelector('.wow-period');
    if (wowPeriod) {
      wowPeriod.textContent = 'vs prior ' + (mode === '28d' ? '28 days' : 'week');
    }
  }

  function _fmtCTR(v) {
    if (!v || v === 0) return '0%';
    if (v < 0.1) return '< 0.1%';
    if (v < 1) return v.toFixed(2) + '%';
    return v.toFixed(1) + '%';
  }

  function _fmtD(d) { return d.toISOString().split('T')[0]; }

  function _fmtLabel(cs, ce, ms, me) {
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    function f(s) {
      var d = new Date(s + 'T00:00:00Z');
      return months[d.getUTCMonth()] + ' ' + d.getUTCDate();
    }
    return f(cs) + '\u2013' + new Date(ce + 'T00:00:00Z').getUTCDate() + ' vs ' + f(ms) + '\u2013' + new Date(me + 'T00:00:00Z').getUTCDate();
  }

  // ── Chart period annotation ─────────────────────────────────
  // Adds visual markers to the mini trend chart to highlight current/comparison periods

  window.annotateTrendChart = function(mode) {
    var chartEl = document.getElementById('mini-trend-chart');
    if (!chartEl) return;
    var svg = chartEl.querySelector('svg');
    if (!svg) return;

    // Remove any existing annotations
    var existing = svg.querySelectorAll('.period-annotation');
    existing.forEach(function(el) { el.remove(); });

    var kpiTrend = D.kpiTrend;
    if (!kpiTrend || !kpiTrend.days || kpiTrend.days.length < 2) return;

    var days = kpiTrend.days;
    var totalDays = days.length;
    var periodDays = mode === '28d' ? 28 : 7;
    var svgWidth = svg.viewBox.baseVal ? svg.viewBox.baseVal.width : svg.getBoundingClientRect().width;
    var svgHeight = svg.viewBox.baseVal ? svg.viewBox.baseVal.height : svg.getBoundingClientRect().height;

    if (svgWidth <= 0 || totalDays <= 1) return;

    var dayWidth = svgWidth / (totalDays - 1);

    // Current period: last N days
    var curStart = Math.max(0, totalDays - periodDays);
    var curEnd = totalDays - 1;
    var cmpStart = Math.max(0, totalDays - periodDays * 2);
    var cmpEnd = Math.max(0, totalDays - periodDays - 1);

    var ns = 'http://www.w3.org/2000/svg';

    // Comparison period shading (dashed outline)
    if (cmpStart >= 0 && cmpEnd > cmpStart) {
      var cmpRect = document.createElementNS(ns, 'rect');
      cmpRect.setAttribute('class', 'period-annotation');
      cmpRect.setAttribute('x', cmpStart * dayWidth);
      cmpRect.setAttribute('y', 0);
      cmpRect.setAttribute('width', (cmpEnd - cmpStart) * dayWidth);
      cmpRect.setAttribute('height', svgHeight);
      cmpRect.setAttribute('fill', 'rgba(128,128,128,0.06)');
      cmpRect.setAttribute('stroke', 'rgba(128,128,128,0.2)');
      cmpRect.setAttribute('stroke-dasharray', '4,3');
      cmpRect.setAttribute('stroke-width', '1');
      svg.insertBefore(cmpRect, svg.firstChild);
    }

    // Current period shading (solid highlight)
    var curRect = document.createElementNS(ns, 'rect');
    curRect.setAttribute('class', 'period-annotation');
    curRect.setAttribute('x', curStart * dayWidth);
    curRect.setAttribute('y', 0);
    curRect.setAttribute('width', (curEnd - curStart) * dayWidth);
    curRect.setAttribute('height', svgHeight);
    curRect.setAttribute('fill', 'rgba(59,130,246,0.08)');
    curRect.setAttribute('stroke', 'rgba(59,130,246,0.25)');
    curRect.setAttribute('stroke-width', '1');
    svg.insertBefore(curRect, svg.firstChild);
  };

  // Auto-annotate chart when progressive loading reveals it
  var _origRenderMiniChart = window.renderMiniTrendChart;
  window.renderMiniTrendChart = function() {
    if (_origRenderMiniChart) _origRenderMiniChart();
    var mode = localStorage.getItem('cockpit-period') || '7d';
    setTimeout(function() { window.annotateTrendChart(mode); }, 100);
  };


  // 10. AI MODULE - Chat, content rewrites, forecasts
  
  // ══════════════════════════════════════════════════════════════
  // AI ENGINE — Chat, Content Rewrites, Forecasts
  // ══════════════════════════════════════════════════════════════

  var aiChatHistory = [];

  // Generate proactive opening message based on real data analysis
  function generateProactiveOpeningMessage() {
    var kpis = D.kpis || {};
    var siteStats = D.siteStats || {};
    var ranked = D.ranked || [];
    var health = D.health || {};

    // Calculate key metrics
    var impressions = kpis.impressions || 0;
    var clicks = kpis.clicks || 0;
    var ctr = kpis.ctr || 0;
    var position = kpis.position || 0;
    var potential = kpis.potential || 0;
    var cfVisitors = siteStats.cfVisitors || 0;
    var cfCacheHitRate = siteStats.cfCacheHitRate || 0;

    // Analyze the biggest opportunity
    var messages = [];

    // Message 1: Low CTR issue (most common problem)
    if (impressions > 1000 && ctr < 0.02) {
      var missedClicks = Math.round(impressions * 0.05 - clicks); // Assuming 5% is good CTR
      messages.push(impressions.toLocaleString() + ' people saw your results this period. Only ' + clicks.toLocaleString() + ' clicked through. The gap isn\'t your ranking — it\'s your titles. Want me to rewrite the worst 3 offenders right now?');
    }

    // Message 2: Traffic decline
    if (siteStats.trafficTrend === 'declining' || (kpis.clicksDelta && kpis.clicksDelta < -10)) {
      var declinePct = Math.abs(kpis.clicksDelta || kpis.impressionsDelta || 0);
      messages.push('Traffic dropped ' + declinePct.toFixed(0) + '% this week. I\'ve traced it to a likely cause — want to see what I found?');
    }

    // Message 3: Page 1 keywords with zero clicks
    var page1Keywords = ranked.filter(function(r) {
      return r.position && r.position <= 10 && r.clicks === 0;
    });
    if (page1Keywords.length > 5) {
      messages.push('You have ' + page1Keywords.length + ' keywords ranking on page 1 generating zero clicks. That\'s actually good news — you\'re ranking, just not converting. I can fix this. Where do you want to start?');
    }

    // Message 4: High potential untapped
    if (potential > 50) {
      messages.push('You could get ' + potential + ' more visitors if your almost-top-3 keywords reached the top spot. These are low-hanging fruit ready to pick. Want me to show you which ones?');
    }

    // Message 5: Cache performance issue
    if (cfCacheHitRate > 0 && cfCacheHitRate < 70) {
      messages.push('Your page speed score is only ' + (cfCacheHitRate * 100).toFixed(0) + '%. That\'s costing you visitors. I can show you exactly what to fix.');
    }

    // Message 6: Generic but data-driven fallback
    if (messages.length === 0) {
      if (ranked.length > 0) {
        var topIssue = ranked[0];
        messages.push('Your biggest opportunity right now is fixing "' + (topIssue.title || 'content issue') + '". It could bring you ' + (topIssue.potentialClicks || 10) + ' more visitors per day. Want to tackle this together?');
      } else {
        messages.push('I\'ve analyzed your search performance. Your CTR of ' + (ctr * 100).toFixed(1) + '% could be much higher. Want me to show you how to improve your titles and descriptions?');
      }
    }

    // Return random message from available options
    return messages[Math.floor(Math.random() * messages.length)];
  }

  window.initializeAIChat = function() {
    var messages = document.getElementById('ai-chat-messages');
    if (!messages) return;

    // Clear any existing messages and add proactive opening
    messages.innerHTML = '';

    var proactiveMessage = generateProactiveOpeningMessage();

    var proactiveDiv = document.createElement('div');
    proactiveDiv.className = 'ai-chat-msg ai-msg-system';
    proactiveDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">' + escH(proactiveMessage) + '</div>';
    messages.appendChild(proactiveDiv);

    // Add to history for context
    aiChatHistory = [{
      role: 'assistant',
      content: proactiveMessage
    }];

    // Setup mobile scroll-to-input behavior
    var input = document.getElementById('ai-chat-input');
    if (input) {
      input.addEventListener('focus', function() {
        // Delay to allow keyboard to appear
        setTimeout(function() {
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
      });
    }
  };

  // Client-side response formatter: escapes HTML, adds line breaks and basic formatting
  function processAIResponse(text) {
    if (!text || typeof text !== 'string') return text || '';
    // Escape HTML entities first (reuse cockpit escH helper)
    var safe = escH(text);
    // Convert markdown bold **text** → <strong>
    safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Convert double newlines to paragraph breaks, single to <br>
    safe = safe.replace(/\n\n/g, '<br><br>');
    safe = safe.replace(/\n/g, '<br>');
    return safe;
  }

  window.sendAIChat = function() {
    var input = document.getElementById('ai-chat-input');
    var msg = (input.value || '').trim();
    if (!msg) return;
    input.value = '';

    var messages = document.getElementById('ai-chat-messages');

    // Add user message
    var userDiv = document.createElement('div');
    userDiv.className = 'ai-chat-msg ai-msg-user';
    userDiv.innerHTML = '<span class="ai-msg-icon">You</span><div class="ai-msg-body">' + escH(msg) + '</div>';
    messages.appendChild(userDiv);
    messages.scrollTop = messages.scrollHeight;

    // Add loading indicator
    var loadDiv = document.createElement('div');
    loadDiv.className = 'ai-chat-msg ai-msg-system ai-msg-loading';
    loadDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body"><span class="ai-typing">Thinking…</span></div>';
    messages.appendChild(loadDiv);
    messages.scrollTop = messages.scrollHeight;

    aiChatHistory.push({ role: 'user', content: msg });

    fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: msg,
        history: aiChatHistory.slice(-10), // Last 10 messages for context
        context: {
          // Current session data
          health: D.health,
          kpis: D.kpis,
          siteStats: D.siteStats,
          keywordTrends: D.keywordTrends,
          ranked: D.ranked,

          // GSC data and rankings
          gscData: D.gscData,
          keywordRankings: D.keywordRankings,
          domainAuthority: D.domainAuthority,

          // All opportunity items (18 items)
          opportunities: D.opportunities,

          // Completed tasks and action items
          completedTasks: D.completedTasks,
          actionItems: D.actionItems,

          // Recent forecasts and predictions
          aiForecasts: D.aiForecasts,

          // Session history (last 3 sessions if available)
          sessionHistory: D.sessionHistory?.slice(-3) || []
        }
      })
    }).then(function(r) { return r.json(); }).then(function(data) {
      messages.removeChild(loadDiv);
      var reply = (data.response || data.message || data.reply || 'Sorry, I could not generate a response.').trim();
      aiChatHistory.push({ role: 'assistant', content: reply });

      // Process AI response to add task links and formatting
      var processedReply = processAIResponse(reply);

      var aiDiv = document.createElement('div');
      aiDiv.className = 'ai-chat-msg ai-msg-system';
      aiDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">' + processedReply + '</div>';
      messages.appendChild(aiDiv);
      messages.scrollTop = messages.scrollHeight;
    }).catch(function(err) {
      messages.removeChild(loadDiv);
      var errDiv = document.createElement('div');
      errDiv.className = 'ai-chat-msg ai-msg-system ai-msg-error';
      errDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">Failed to reach AI Engine. Please try again.</div>';
      messages.appendChild(errDiv);
      messages.scrollTop = messages.scrollHeight;
    });
  };

  window.askAISuggestion = function(text) {
    document.getElementById('ai-chat-input').value = text;
    sendAIChat();
  };

  var lastRewriteGenerationTime = 0;
  var rewriteGenerationInProgress = false;

  window.generateContentRewrites = function() {
    // Debounce: prevent more than one request every 10 seconds
    var now = Date.now();
    if (rewriteGenerationInProgress) {
      showToast('Generation already in progress…');
      return;
    }
    if (now - lastRewriteGenerationTime < 10000) {
      var waitTime = Math.ceil((10000 - (now - lastRewriteGenerationTime)) / 1000);
      showToast('Please wait ' + waitTime + 's before generating again');
      return;
    }

    rewriteGenerationInProgress = true;
    showToast('Generating AI content rewrites…');
    var btn = document.querySelector('.ai-rewrites-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-rewrites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { 
      if (r.status === 429) {
        throw new Error('Rate limited by AI Engine. Please wait a minute and try again.');
      }
      if (!r.ok) {
        throw new Error('HTTP ' + r.status + ': ' + r.statusText);
      }
      return r.json(); 
    }).then(function(data) {
      lastRewriteGenerationTime = Date.now();
      if (data.success && data.rewrites) {
        renderRewritesList(data.rewrites);
        showToast('Content rewrites generated — ' + (data.rewrites.length || 0) + ' pages');
      } else {
        showToast(data.error || 'Failed to generate rewrites');
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Generate fresh suggestions'; }
      rewriteGenerationInProgress = false;
    }).catch(function(err) {
      lastRewriteGenerationTime = Date.now();
      showToast('Error: ' + err.message);
      if (btn) { btn.disabled = false; btn.textContent = 'Generate fresh suggestions'; }
      rewriteGenerationInProgress = false;
    });
  };


  function renderRewritesList(rewrites) {
    var container = document.getElementById('ai-rewrites-list');
    if (!container) return;
    if (!rewrites || rewrites.length === 0) {
      container.innerHTML = '<div class="empty-state-card"><span class="empty-icon">⬡</span><p>No content rewrites available.</p></div>';
      return;
    }
    var html = '';
    rewrites.forEach(function(rw, idx) {
      var path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
      var titleVal = rwStr(rw.title);
      var descVal = rwStr(rw.description);
      
      // Try multiple fields for original title
      var origTitle = rwStr(rw.originalTitle) 
        || rwStr(rw.currentTitle) 
        || rwStr(rw.current_title)
        || rwStr(rw.before_title) 
        || (rw.hasPrevious ? rwStr(rw.previous_title) : '')
        || '(No previous record)';
      
      // Try multiple fields for original description
      var origDesc = rwStr(rw.originalDescription) 
        || rwStr(rw.currentDescription)
        || rwStr(rw.current_description)
        || rwStr(rw.before_description)
        || (rw.hasPrevious ? rwStr(rw.previous_description) : '')
        || '(No previous record)';
      
      var reasonVal = rwStr(rw.reasoning);
      var rewriteId = rw.id || ('rw-' + idx);
      
      html += '<div class="ai-rewrite-card-full" id="rw-' + rewriteId + '">';
      html += '<div class="ai-rw-url-full">' + (rw.url ? '<a href="' + escH(rw.url) + '" target="_blank" rel="noopener">' + escH(path) + '</a>' : escH(path)) + '</div>';
      
      if (titleVal) {
        html += '<div class="ai-rw-field"><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Current</span>';
        html += '<div class="ai-rw-before">' + escH(origTitle) + '</div>';
        html += '</div><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Suggested</span>';
        html += '<div class="ai-rw-after">' + escH(titleVal) + '</div>';
        html += '<button class="copy-btn-labeled" data-copy-text="' + escH(titleVal) + '" onclick="copyText(this, this.dataset.copyText)">Copy title</button>';
        html += '</div></div>';
      }
      
      if (descVal) {
        html += '<div class="ai-rw-field"><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Current</span>';
        html += '<div class="ai-rw-before">' + escH(origDesc) + '</div>';
        html += '</div><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Suggested</span>';
        html += '<div class="ai-rw-after">' + escH(descVal) + '</div>';
        html += '<button class="copy-btn-labeled" data-copy-text="' + escH(descVal) + '" onclick="copyText(this, this.dataset.copyText)">Copy description</button>';
        html += '</div></div>';
      }
      
      if (reasonVal) {
        html += '<div class="ai-rw-reasoning"><strong>AI Reasoning:</strong> ' + escH(reasonVal) + '</div>';
      }
      if (rw.confidence) {
        var rwC = Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100);
        html += '<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ' + rwC + '%"></span> ' + rwC + '% confidence</div>';
      }
      if (rw.duplicateNote) {
        html += '<div class="ai-rw-note">' + escH(rw.duplicateNote) + '</div>';
      }
      html += '<div class="ai-rw-actions">';
      html += '<button class="rw-accept-btn" data-rewrite-id="' + escH(rewriteId) + '" onclick="acceptRewrite(this.dataset.rewriteId)">✓ Accept</button>';
      html += '<button class="rw-reject-btn" data-rewrite-id="' + escH(rewriteId) + '" onclick="rejectRewrite(this.dataset.rewriteId)">✗ Reject</button>';
      html += '</div>';
      html += '</div>';
    });
    container.innerHTML = html;
  }

  var lastForecastGenerationTime = 0;
  var forecastGenerationInProgress = false;

  window.generateForecasts = function() {
    // Debounce: prevent more than one request every 10 seconds
    var now = Date.now();
    if (forecastGenerationInProgress) {
      showToast('Forecast generation already in progress…');
      return;
    }
    if (now - lastForecastGenerationTime < 10000) {
      var waitTime = Math.ceil((10000 - (now - lastForecastGenerationTime)) / 1000);
      showToast('Please wait ' + waitTime + 's before generating again');
      return;
    }

    forecastGenerationInProgress = true;
    showToast('Generating AI forecasts…');
    var btn = document.querySelector('.ai-forecast-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { 
      if (r.status === 429) {
        throw new Error('Rate limited by AI Engine. Please wait a minute and try again.');
      }
      if (!r.ok) {
        throw new Error('HTTP ' + r.status + ': ' + r.statusText);
      }
      return r.json(); 
    }).then(function(data) {
      lastForecastGenerationTime = Date.now();
      if (data.success) {
        var forecasts = data.forecasts || {};
        if (typeof forecasts !== 'object' || Array.isArray(forecasts)) forecasts = { predictions: Array.isArray(forecasts) ? forecasts : [] };
        if (data.predictions && !forecasts.predictions) forecasts.predictions = data.predictions;
        if (data.opportunities && !forecasts.opportunities) forecasts.opportunities = data.opportunities;
        if ((forecasts.predictions && forecasts.predictions.length) || (Array.isArray(data.forecasts) && data.forecasts.length)) {
          renderForecastCards(forecasts);
          showToast('Forecasts generated successfully');
        } else {
          showToast(data.message || 'Forecast generated but no prediction data returned');
        }
      } else {
        showToast(data.error || 'Failed to generate forecasts');
      }
      if (btn) { btn.disabled = false; btn.textContent = '🔮 Generate Forecasts'; }
      forecastGenerationInProgress = false;
    }).catch(function(err) {
      lastForecastGenerationTime = Date.now();
      showToast('Error: ' + err.message);
      if (btn) { btn.disabled = false; btn.textContent = '🔮 Generate Forecasts'; }
      forecastGenerationInProgress = false;
    });
  };

  window.loadForecasts = function() {
    showToast('Loading forecasts…');
    fetch('/api/ai/forecasts').then(function(r) { return r.json(); }).then(function(data) {
      if (data.success) {
        var forecasts = data.forecasts || {};
        if (typeof forecasts !== 'object' || Array.isArray(forecasts)) forecasts = { predictions: Array.isArray(forecasts) ? forecasts : [] };
        if (data.predictions && !forecasts.predictions) forecasts.predictions = data.predictions;
        if (data.opportunities && !forecasts.opportunities) forecasts.opportunities = data.opportunities;
        if ((forecasts.predictions && forecasts.predictions.length) || (Array.isArray(data.forecasts) && data.forecasts.length)) {
          renderForecastCards(forecasts);
          showToast('Forecasts loaded');
        } else {
          showToast('No forecasts available yet');
        }
      } else {
        showToast('No forecasts available yet');
      }
    }).catch(function() {
      showToast('Failed to load forecasts');
    });
  };

  function renderForecastCards(forecasts) {
    var container = document.getElementById('ai-forecast-container');
    if (!container) return;
    var preds = forecasts.predictions || (Array.isArray(forecasts) ? forecasts : []);
    if (!Array.isArray(preds)) preds = [];
    if (!preds.length) {
      container.innerHTML = '<div class="empty-state-card"><span class="empty-icon">📊</span><p>No predictions in the forecast data.</p></div>';
      return;
    }

    var html = '';

    if (forecasts.overallOutlook) {
      html += '<div class="ai-fc-outlook"><span class="ai-fc-outlook-icon">⬡</span><p>' + escH(forecasts.overallOutlook) + '</p></div>';
    }

    html += '<div class="ai-forecast-grid">';
    preds.slice(0, 6).forEach(function(f) {
      var pct = f.changePercent || 0;
      var isGood = f.invertSentiment ? pct <= 0 : pct >= 0;
      var changeClass = isGood ? 'positive' : 'negative';
      var sign = pct >= 0 ? '+' : '';
      var suffix = f.displaySuffix || '';
      var fmtVal = function(v) { return v != null ? v.toLocaleString() + suffix : '—'; };
      var confPct = f.confidence ? Math.round(f.confidence > 1 ? f.confidence : f.confidence * 100) : 0;
      html += '<div class="ai-forecast-card">';
      html += '<div class="ai-fc-metric">' + escH(f.metric || f.keyword || 'Traffic') + '</div>';
      html += '<div class="ai-fc-values">';
      html += '<span class="ai-fc-current">' + fmtVal(f.currentValue) + '</span>';
      html += '<span class="ai-fc-arrow">→</span>';
      html += '<span class="ai-fc-predicted">' + fmtVal(f.predictedValue) + '</span>';
      html += '</div>';
      html += '<div class="ai-fc-change ' + changeClass + '">' + sign + pct.toFixed(1) + '% predicted' + (f.invertSentiment && pct > 0 ? ' ⚠' : '') + '</div>';
      if (confPct > 0) {
        html += '<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ' + confPct + '%"></span> ' + confPct + '% confidence</div>';
      }
      if (f.reasoning) {
        html += '<div class="ai-fc-reasoning">' + escH(f.reasoning) + '</div>';
      }
      html += '</div>';
    });
    html += '</div>';

    var risks = forecasts.risks || [];
    var opps = forecasts.opportunities || [];
    if (risks.length || opps.length) {
      html += '<div class="ai-fc-signals">';
      if (risks.length) {
        html += '<div class="ai-fc-signal-group"><h4 class="ai-fc-signal-heading ai-fc-risks-heading">⚠ Risks</h4><ul class="ai-fc-signal-list">';
        risks.forEach(function(r) { html += '<li>' + escH(r) + '</li>'; });
        html += '</ul></div>';
      }
      if (opps.length) {
        html += '<div class="ai-fc-signal-group"><h4 class="ai-fc-signal-heading ai-fc-opps-heading">✦ Opportunities</h4><ul class="ai-fc-signal-list">';
        opps.forEach(function(o) { html += '<li>' + escH(o) + '</li>'; });
        html += '</ul></div>';
      }
      html += '</div>';
    }

    if (forecasts.summary) {
      html += '<div class="ai-forecast-summary"><strong>Summary:</strong> ' + escH(forecasts.summary) + '</div>';
    }
    container.innerHTML = html;
  }

  window.acceptRewrite = function(rewriteId) {
    fetch('/api/ai/approve-rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rewriteId: rewriteId })
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (data.success) {
        var card = document.getElementById('rw-' + rewriteId);
        if (card) { card.classList.add('accepted'); }
        showToast('Rewrite accepted & added to Action tab');
      } else {
        showToast(data.error || 'Failed to accept rewrite');
      }
    }).catch(function(err) {
      showToast('Error: ' + err.message);
    });
  };

  window.rejectRewrite = function(rewriteId) {
    var card = document.getElementById('rw-' + rewriteId);
    var feedback = prompt('What should be different? (optional)');
    
    fetch('/api/ai/reject-rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rewriteId: rewriteId, feedback: feedback || '' })
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (data.success) {
        if (card) {
          card.style.opacity = '0.5';
          card.style.pointerEvents = 'none';
        }
        showToast('Rewrite skipped');
      } else {
        showToast(data.error || 'Failed to reject rewrite');
      }
    }).catch(function(err) {
      showToast('Error: ' + err.message);
    });
  };

  // ══════════════════════════════════════════════════════════════
  // SCHEMA MARKUP GENERATOR
  // ══════════════════════════════════════════════════════════════

  var schemaGenerationInProgress = false;

  window.toggleAllSchemaPages = function() {
    var cbs = document.querySelectorAll('.schema-page-cb');
    var allChecked = Array.from(cbs).every(function(cb) { return cb.checked; });
    cbs.forEach(function(cb) { cb.checked = !allChecked; });
  };

  window.generateSchemaForSelected = function() {
    if (schemaGenerationInProgress) {
      showToast('Schema generation already in progress…');
      return;
    }

    // Collect selected pages
    var selectedCbs = document.querySelectorAll('.schema-page-cb:checked');
    var pages = [];

    if (selectedCbs.length > 0) {
      selectedCbs.forEach(function(cb) {
        var h2sRaw = cb.getAttribute('data-h2s');
        var h2s = [];
        try { h2s = JSON.parse(h2sRaw || '[]'); } catch(e) {}
        pages.push({
          url: cb.getAttribute('data-url') || '',
          title: cb.getAttribute('data-title') || '',
          description: cb.getAttribute('data-desc') || '',
          h2s: h2s,
          wordCount: parseInt(cb.getAttribute('data-words') || '0', 10)
        });
      });
    } else {
      // Manual entry fallback
      var manualUrl = document.getElementById('schema-manual-url');
      var manualTitle = document.getElementById('schema-manual-title');
      if (manualUrl && manualUrl.value.trim()) {
        pages.push({
          url: manualUrl.value.trim(),
          title: (manualTitle && manualTitle.value.trim()) || '',
          description: '',
          h2s: []
        });
      }
    }

    if (pages.length === 0) {
      showToast('Select at least one page to generate schema for');
      return;
    }

    // Collect selected schema types
    var typeCbs = document.querySelectorAll('.schema-type-cb:checked');
    var schemaTypes = Array.from(typeCbs).map(function(cb) { return cb.value; });

    schemaGenerationInProgress = true;
    var btn = document.getElementById('schema-gen-btn');
    var hint = document.getElementById('schema-gen-hint');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }
    if (hint) { hint.textContent = 'Analyzing ' + pages.length + ' page' + (pages.length > 1 ? 's' : '') + '…'; }

    var payload = { pages: pages, enhance: true };
    if (schemaTypes.length > 0) payload.schemaTypes = schemaTypes;

    fetch('/api/ai/generate-schema', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function(r) {
      if (r.status === 429) throw new Error('Rate limited. Please wait a minute.');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(data) {
      if (data.success && data.schemas) {
        renderSchemaResults(data.schemas, data.summary);
        showToast('Schema markup generated — ' + (data.summary?.totalSchemas || 0) + ' schemas for ' + (data.summary?.totalPages || 0) + ' page(s)');
      } else {
        showToast(data.error || 'Schema generation failed');
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Generate Schema Markup'; }
      if (hint) { hint.textContent = ''; }
      schemaGenerationInProgress = false;
    }).catch(function(err) {
      showToast('Error: ' + err.message);
      if (btn) { btn.disabled = false; btn.textContent = 'Generate Schema Markup'; }
      if (hint) { hint.textContent = ''; }
      schemaGenerationInProgress = false;
    });
  };

  function renderSchemaResults(schemas, summary) {
    var container = document.getElementById('schema-results');
    if (!container) return;

    var html = '';

    // Summary bar
    if (summary) {
      html += '<div class="schema-summary-bar">';
      html += '<span class="schema-summary-stat"><strong>' + (summary.totalSchemas || 0) + '</strong> schemas</span>';
      html += '<span class="schema-summary-stat"><strong>' + (summary.totalPages || 0) + '</strong> page' + ((summary.totalPages || 0) !== 1 ? 's' : '') + '</span>';
      if (summary.typesGenerated && summary.typesGenerated.length) {
        html += '<span class="schema-summary-types">' + summary.typesGenerated.map(function(t) { return '<span class="schema-type-tag">' + escH(t) + '</span>'; }).join('') + '</span>';
      }
      html += '</div>';
    }

    // Per-page schema results
    schemas.forEach(function(pageResult) {
      var url = pageResult.url || '';
      var path = url.replace(/^https?:\/\/[^/]+/, '') || '/';

      html += '<div class="schema-result-card">';
      html += '<div class="schema-result-url">' + (url ? '<a href="' + escH(url) + '" target="_blank" rel="noopener">' + escH(path) + '</a>' : escH(path)) + '</div>';

      // Detected types badge
      if (pageResult.detected) {
        html += '<div class="schema-detected">';
        html += '<span class="schema-detected-label">Detected:</span> ';
        html += '<span class="schema-type-tag schema-type-primary">' + escH(pageResult.detected.primary) + '</span>';
        if (pageResult.detected.secondary && pageResult.detected.secondary.length) {
          pageResult.detected.secondary.forEach(function(s) {
            html += '<span class="schema-type-tag">' + escH(s) + '</span>';
          });
        }
        html += '</div>';
      }

      // Generated schemas
      if (pageResult.generated && pageResult.generated.length) {
        pageResult.generated.forEach(function(schema, idx) {
          html += '<div class="schema-markup-block">';
          html += '<div class="schema-markup-header">';
          html += '<span class="schema-type-tag schema-type-primary">' + escH(schema.type) + '</span>';
          html += '<span class="schema-priority schema-priority-' + (schema.priority || 'optional') + '">' + escH(schema.priority || 'optional') + '</span>';
          html += '<button class="copy-btn-labeled schema-copy-btn" onclick="copySchemaMarkup(this)" data-schema-markup="' + escH(schema.markup) + '">Copy markup</button>';
          html += '</div>';

          // Reason / business value
          if (schema.reason) {
            html += '<div class="schema-reason">' + escH(schema.reason) + '</div>';
          }

          // The actual markup in a code block
          html += '<details class="schema-code-details">';
          html += '<summary>View JSON-LD code</summary>';
          html += '<pre class="schema-code-block"><code>' + escH(schema.markup) + '</code></pre>';
          html += '</details>';

          html += '</div>'; // .schema-markup-block
        });
      }

      html += '</div>'; // .schema-result-card
    });

    // CMS paste instructions
    html += '<div class="schema-paste-guide">';
    html += '<h4>How to add schema to your site</h4>';
    html += '<div class="schema-cms-tabs">';
    html += '<button class="schema-cms-tab active" onclick="showCMSGuide(this, \'wordpress\')" data-cms="wordpress">WordPress</button>';
    html += '<button class="schema-cms-tab" onclick="showCMSGuide(this, \'shopify\')" data-cms="shopify">Shopify</button>';
    html += '<button class="schema-cms-tab" onclick="showCMSGuide(this, \'squarespace\')" data-cms="squarespace">Squarespace</button>';
    html += '<button class="schema-cms-tab" onclick="showCMSGuide(this, \'html\')" data-cms="html">Raw HTML</button>';
    html += '</div>';
    html += '<div class="schema-cms-content" id="schema-cms-content">';
    html += getCMSGuideHTML('wordpress');
    html += '</div>';
    html += '</div>';

    container.innerHTML = html;
    container.style.display = 'block';
  }

  function getCMSGuideHTML(cms) {
    var guides = {
      wordpress: '<ol><li>Go to <strong>Appearance → Theme Editor</strong> (or use a plugin like "Insert Headers and Footers")</li><li>Paste the <code>&lt;script type="application/ld+json"&gt;</code> block into your page’s <code>&lt;head&gt;</code></li><li>For per-page schema, use a plugin like <strong>Rank Math</strong> or <strong>Yoast SEO</strong> → paste into the "Custom Schema" field</li></ol>',
      shopify: '<ol><li>Go to <strong>Online Store → Themes → Edit Code</strong></li><li>Open <code>theme.liquid</code> and paste the markup just before <code>&lt;/head&gt;</code></li><li>For page-specific schema, edit the relevant template (e.g. <code>article.liquid</code>)</li></ol>',
      squarespace: '<ol><li>Go to <strong>Settings → Advanced → Code Injection</strong></li><li>Paste the markup into the <strong>Header</strong> section</li><li>For per-page: Edit page → Settings (gear icon) → Advanced → Page Header Code Injection</li></ol>',
      html: '<ol><li>Open your HTML file in a code editor</li><li>Paste the <code>&lt;script type="application/ld+json"&gt;</code> block inside the <code>&lt;head&gt;</code> section</li><li>Deploy &amp; validate at <a href="https://search.google.com/test/rich-results" target="_blank" rel="noopener">Google Rich Results Test</a></li></ol>'
    };
    return guides[cms] || guides.html;
  }

  window.showCMSGuide = function(btn, cms) {
    // Toggle active tab
    var tabs = document.querySelectorAll('.schema-cms-tab');
    tabs.forEach(function(t) { t.classList.remove('active'); });
    btn.classList.add('active');
    // Show guide
    var content = document.getElementById('schema-cms-content');
    if (content) content.innerHTML = getCMSGuideHTML(cms);
  };

  window.copySchemaMarkup = function(btn) {
    var markup = btn.getAttribute('data-schema-markup');
    if (!markup) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(markup).then(function() {
        var orig = btn.textContent;
        btn.textContent = '✓ Copied!';
        btn.classList.add('copied');
        setTimeout(function() { btn.textContent = orig; btn.classList.remove('copied'); }, 2000);
      });
    } else {
      // Fallback
      var ta = document.createElement('textarea');
      ta.value = markup;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      var orig = btn.textContent;
      btn.textContent = '✓ Copied!';
      setTimeout(function() { btn.textContent = orig; }, 2000);
    }
  };

  /** Extract a plain string from an AI field that may be a nested object */
  function rwStr(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
    return String(v);
  }


  // 9. EXPORT SHARE - Print, JSON export, URL sharing
  // 
  // ══════════════════════════════════════════════════════════════
  // EXPORT / SHARE
  // ══════════════════════════════════════════════════════════════

  window.openExportMenu = function() {
    var menu = document.getElementById('export-menu');
    menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
  };

  window.closeExportMenu = function() {
    document.getElementById('export-menu').style.display = 'none';
  };

  window.exportPrint = function() {
    closeExportMenu();
    window.print();
  };

  window.exportJSON = function() {
    closeExportMenu();
    var json = JSON.stringify(D, null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'visibility-cockpit-' + new Date().toISOString().split('T')[0] + '.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON downloaded');
  };

  window.shareURL = function() {
    closeExportMenu();
    navigator.clipboard.writeText(location.href).then(function() {
      showToast('Link copied to clipboard');
    }).catch(function() {
      showToast('Copy failed — URL: ' + location.href);
    });
  };
  /* temporarily disabled */

  // 10. LIFECYCLE FUNNEL - Action funnel metrics & effectiveness
  
  // ══════════════════════════════════════════════════════════════
  // LIFECYCLE FUNNEL + AI LEARNING + EFFECTIVENESS
  // ══════════════════════════════════════════════════════════════

  window.loadLifecycleSummary = function() {
    var section = document.getElementById('lifecycle-section');
    var content = document.getElementById('lifecycle-content');
    if (section.style.display !== 'none') {
      section.style.display = 'none';
      return;
    }
    content.innerHTML = '<p class="help-text">Loading lifecycle data…</p>';
    section.style.display = '';

    fetch('/dashboard/actions/summary').then(function(r) { return r.json(); }).then(function(data) {
      if (!data.success) { content.innerHTML = '<p class="help-text">No lifecycle data yet.</p>'; return; }
      var s = data.statusCounts || {};
      var total = data.totalRecommendations || 0;
      var stages = [
        { label: 'Generated', count: s.generated || total || 0 },
        { label: 'Viewed', count: s.viewed || 0 },
        { label: 'In Progress', count: s.acted || 0 },
        { label: 'Completed', count: s.completed || 0 },
        { label: 'Dismissed', count: s.dismissed || 0 }
      ];
      var maxCount = Math.max.apply(null, stages.map(function(st) { return st.count; })) || 1;
      var html = '<div class="lifecycle-funnel">';
      stages.forEach(function(st) {
        var pct = Math.round(st.count / maxCount * 100);
        html += '<div class="lf-row"><span class="lf-label">' + st.label + '</span>';
        html += '<div class="lf-bar-track"><div class="lf-bar-fill" style="width:' + pct + '%"></div></div>';
        html += '<span class="lf-count">' + st.count + '</span></div>';
      });
      html += '</div>';
      var actionRate = total > 0 ? Math.round(((s.acted || 0) + (s.completed || 0)) / total * 100) : 0;
      var completionRate = total > 0 ? Math.round((s.completed || 0) / total * 100) : 0;
      if (actionRate > 0 || completionRate > 0) {
        html += '<div class="lf-kpis">';
        html += '<span class="lf-kpi"><strong>' + actionRate + '%</strong> Action Rate</span>';
        html += '<span class="lf-kpi"><strong>' + completionRate + '%</strong> Completion Rate</span>';
        html += '<span class="lf-kpi"><strong>' + total + '</strong> Total Recommendations</span>';
        html += '</div>';
      }
      var eff = data.effectiveness;
      if (eff && eff.overall && eff.overall.total > 0) {
        html += '<div class="lf-effectiveness">';
        html += '<h4 style="margin:var(--space-md) 0 var(--space-sm);font-size:var(--text-sm)">Impact Effectiveness</h4>';
        html += '<span class="lf-kpi"><strong>' + eff.overall.successRate + '%</strong> Success Rate</span>';
        html += '<span class="lf-kpi"><strong>' + eff.overall.total + '</strong> Impacts Measured</span>';
        if (eff.recentWins && eff.recentWins.length > 0) {
          html += '<div style="margin-top:var(--space-sm)">';
          eff.recentWins.slice(0, 3).forEach(function(w) {
            html += '<div class="lf-win">' + escH(w.narrative || w.title) + '</div>';
          });
          html += '</div>';
        }
        html += '</div>';
      }
      content.innerHTML = html;

      // Also populate the AI Learning section on the Action tab
      window._renderAILearningPanel(data);
    }).catch(function() {
      content.innerHTML = '<p class="help-text">Failed to load lifecycle data.</p>';
    });
  };

  // ══════════════════════════════════════════════════════════════
  // AI LEARNING PANEL — Auto-load on Action tab visit
  // ══════════════════════════════════════════════════════════════

  window._aiLearnLoaded = false;
  window._loadAILearningOnce = function() {
    if (window._aiLearnLoaded) return;
    window._aiLearnLoaded = true;
    fetch('/dashboard/actions/summary').then(function(r) { return r.json(); }).then(function(data) {
      if (data.success) {
        window._renderAIFeedbackHint(data);
        window._renderAILearningPanel(data);
      }
    }).catch(function() {});
  };

  // ── AI Feedback Hint — 1-line summary above tasks ────────
  window._renderAIFeedbackHint = function(data) {
    var hint = document.getElementById('ai-feedback-hint');
    if (!hint) return;

    var q = data.quality;
    var eff = data.effectiveness;
    var msg = '';

    // Build a meaningful 1-liner from the data
    if (q && q.learningMemory && q.learningMemory.topInsight) {
      msg = q.learningMemory.topInsight;
    } else if (eff && eff.recentWins && eff.recentWins.length > 0) {
      msg = 'Your recent actions are showing results — keep going!';
    } else if (q && q.learningMemory && q.learningMemory.overallSuccessRate != null) {
      var rate = q.learningMemory.overallSuccessRate;
      if (rate === 0) {
        msg = 'No measurable impact from past actions yet. The AI is recalibrating recommendations.';
      } else if (rate < 30) {
        msg = rate + '% of past actions showed impact. Focus on high-confidence tasks first.';
      } else {
        msg = rate + '% success rate on past actions. Your strategy is working.';
      }
    }

    if (!msg) return;

    hint.innerHTML = '<span class="afh-icon">💡</span>'
      + '<span class="afh-text">' + escH(msg) + '</span>'
      + '<a class="afh-cta" onclick="document.getElementById(\'ai-learning-section\').scrollIntoView({behavior:\'smooth\'})">See details ↓</a>';
    hint.style.display = '';
  };

  window._renderAILearningPanel = function(data) {
    var section = document.getElementById('ai-learning-section');
    var container = document.getElementById('ai-learning-content');
    if (!section || !container) return;

    var q = data.quality;
    var eff = data.effectiveness;
    var hasQuality = q && q.learningMemory;
    var hasEff = eff && eff.overall && eff.overall.total > 0;
    if (!hasQuality && !hasEff) return; // Nothing to show yet

    var html = '';

    // ── AI Learning Transparency ─────────────────────────
    if (hasQuality) {
      var lm = q.learningMemory;
      html += '<div class="al-card">';
      html += '<div class="al-header"><span class="al-icon">🧠</span><h3>What the AI Learned From Your Actions</h3></div>';
      html += '<div class="al-body">';
      if (lm.topInsight) {
        html += '<p class="al-top-insight">' + escH(lm.topInsight) + '</p>';
      }
      if (lm.actionabilityScore != null) {
        html += '<div class="al-stat-row">';
        html += '<span class="al-stat"><strong>' + lm.actionabilityScore + '%</strong> of recommendations acted on</span>';
        if (lm.overallSuccessRate != null) {
          html += '<span class="al-stat"><strong>' + lm.overallSuccessRate + '%</strong> showed positive impact</span>';
        }
        html += '</div>';
      }

      // Priority calibration warnings
      var priInsights = lm.priorityInsights || [];
      var miscalibrated = priInsights.filter(function(p) { return p.calibration === 'over_prioritized' || p.calibration === 'under_prioritized'; });
      if (miscalibrated.length > 0) {
        html += '<div class="al-calibration">';
        html += '<span class="al-cal-label">⚖️ Priority Calibration:</span>';
        miscalibrated.forEach(function(p) {
          if (p.calibration === 'over_prioritized') {
            html += '<span class="al-cal-warn">"' + p.priority + '" tasks have only ' + p.successRate + '% success — AI is adjusting</span>';
          } else {
            html += '<span class="al-cal-good">"' + p.priority + '" tasks have ' + p.successRate + '% success — outperforms expectations, AI will prioritize more</span>';
          }
        });
        html += '</div>';
      }

      html += '<p class="al-adapt-notice">The AI automatically adjusts its recommendations based on what works for your site.</p>';
      html += '</div></div>';
    }

    // ── Category Effectiveness ───────────────────────────
    if (hasEff && eff.byCategory && Object.keys(eff.byCategory).length > 0) {
      html += '<div class="al-card">';
      html += '<div class="al-header"><span class="al-icon">📊</span><h3>What Works For Your Site</h3></div>';
      html += '<div class="al-body">';
      html += '<div class="ce-grid">';

      var cats = Object.entries(eff.byCategory)
        .sort(function(a, b) { return b[1].successRate - a[1].successRate; });
      cats.forEach(function(entry) {
        var cat = entry[0];
        var stats = entry[1];
        var barColor = stats.successRate >= 60 ? 'var(--success)' : stats.successRate >= 30 ? 'var(--sev-medium)' : 'var(--sev-critical)';
        var catLabel = cat.replace(/_/g, ' ').replace(/\b[a-z]/g, function(l) { return l.toUpperCase(); });
        html += '<div class="ce-row">';
        html += '<span class="ce-cat">' + escH(catLabel) + '</span>';
        html += '<div class="ce-bar-track"><div class="ce-bar-fill" style="width:' + Math.min(stats.successRate, 100) + '%;background:' + barColor + '"></div></div>';
        html += '<span class="ce-pct">' + stats.successRate + '%</span>';
        html += '<span class="ce-n">n=' + stats.total + '</span>';
        html += '</div>';
      });

      html += '</div></div></div>';
    }

    // ── Recent Impact Narratives ─────────────────────────
    if (hasEff && (eff.recentWins?.length > 0 || eff.recentFailures?.length > 0)) {
      html += '<div class="al-card">';
      html += '<div class="al-header"><span class="al-icon">📈</span><h3>Recent Impact Results</h3></div>';
      html += '<div class="al-body">';

      if (eff.recentWins && eff.recentWins.length > 0) {
        html += '<div class="ir-section">';
        html += '<span class="ir-label ir-wins-label">✅ Actions That Worked</span>';
        eff.recentWins.slice(0, 5).forEach(function(w) {
          html += '<div class="ir-item ir-win">';
          html += '<span class="ir-narrative">' + escH(w.narrative || w.title) + '</span>';
          if (w.measuredAt) {
            var daysAgo = Math.floor((Date.now() - new Date(w.measuredAt).getTime()) / (1000*60*60*24));
            html += '<span class="ir-date">' + daysAgo + 'd ago</span>';
          }
          html += '</div>';
        });
        html += '</div>';
      }

      if (eff.recentFailures && eff.recentFailures.length > 0) {
        html += '<div class="ir-section">';
        html += '<span class="ir-label ir-fail-label">⚠️ No Measurable Impact</span>';
        eff.recentFailures.slice(0, 3).forEach(function(f) {
          html += '<div class="ir-item ir-fail">';
          html += '<span class="ir-narrative">' + escH(f.narrative || f.title) + '</span>';
          html += '</div>';
        });
        html += '</div>';
      }

      html += '</div></div>';
    }

    if (html) {
      container.innerHTML = html;
      section.style.display = '';
    }
  };


  // 11. FULL LIST TOGGLE - Show/hide full opportunities list
  
  // ══════════════════════════════════════════════════════════════
  // FULL LIST TOGGLE
  // ══════════════════════════════════════════════════════════════

  window.toggleFullList = function() {
    const container = document.getElementById('full-list-container');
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

  // Filter functionality for full list
  window.filterOpportunities = function(filter) {
    const rows = document.querySelectorAll('.fl-row');
    const tabs = document.querySelectorAll('.filter-tab');

    // Update active tab
    tabs.forEach(tab => tab.classList.remove('active'));
    document.querySelector(`[data-filter="${filter}"]`).classList.add('active');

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


  // 12. CONTENT CRAWL - SEO content scanning trigger
  // 
  // ══════════════════════════════════════════════════════════════
  // CONTENT CRAWL
  // ══════════════════════════════════════════════════════════════

  window.triggerContentCrawl = function() {
    showToast('Scanning pages for SEO issues…');
    callAPI('POST', '/dashboard/crawl-content', null, function(ok) {
      if (ok) {
        showToast('Content scan complete — reloading…');
        setTimeout(function() { location.reload(); }, 1500);
      } else {
        showToast('Content scan failed. Try again.');
      }
    });
  };
  /* temporarily disabled */

  // 13. PROGRESS NOTES - Mid-task progress tracking
  
  // ══════════════════════════════════════════════════════════════
  // PROGRESS NOTES (mid-task)
  // ══════════════════════════════════════════════════════════════

  window.addProgressNote = function() {
    if (!currentPriority) return showToast('No active task');
    openNoteModal('Add Progress Note', function(text) {
      if (!text) return;
      var noteId = encodeURIComponent(currentPriority.id);
      callAPI('POST', '/dashboard/actions/progress/' + noteId, {
        note: text,
        source: 'cockpit',
        page: currentPageIndex
      }, function(ok) {
        if (ok) showToast('Note saved');
        else showToast('Failed to save note');
      });
    });
  };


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
