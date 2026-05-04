/**
 * UI Utilities Module - Toasts, Modals, Helpers
 */

export function getUICode() {
  return `
  var MS_PER_DAY = 86400000;
  var pendingNoteCallback = null;
  var _noteModalLastFocused = null;

  function getNoteModalFocusable() {
    var modal = getNoteModalEl();
    if (!modal) return [];
    return Array.prototype.slice.call(
      modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter(function(el) {
      return el.offsetParent !== null;
    });
  }

  function onNoteModalKeydown(e) {
    var modal = getNoteModalEl();
    if (!modal || !modal.classList.contains('open')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      window.closeNoteModal();
      return;
    }

    if (e.key !== 'Tab') return;

    var focusable = getNoteModalFocusable();
    if (!focusable.length) {
      e.preventDefault();
      return;
    }

    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function getNoteModalEl() {
    return document.getElementById('note-modal');
  }

  function getNoteTitleEl() {
    return document.getElementById('note-modal-title');
  }

  function getNoteInputEl() {
    return document.getElementById('note-modal-input') || document.getElementById('note-text');
  }

  window.openNoteModal = function(title, callback) {
    var titleEl = getNoteTitleEl();
    var inputEl = getNoteInputEl();
    var modalEl = getNoteModalEl();
    _noteModalLastFocused = document.activeElement;
    if (titleEl) titleEl.textContent = title || 'Add a note';
    if (inputEl) inputEl.value = '';
    if (modalEl) {
      modalEl.classList.add('open');
      modalEl.style.display = '';
      document.addEventListener('keydown', onNoteModalKeydown);
    }
    if (inputEl) inputEl.focus();
    pendingNoteCallback = callback;
  };

  window.closeNoteModal = function() {
    var modalEl = getNoteModalEl();
    if (modalEl) {
      modalEl.classList.remove('open');
      modalEl.style.display = 'none';
    }
    document.removeEventListener('keydown', onNoteModalKeydown);
    if (_noteModalLastFocused && typeof _noteModalLastFocused.focus === 'function') {
      _noteModalLastFocused.focus();
    }
    _noteModalLastFocused = null;
    pendingNoteCallback = null;
  };

  function getFixModalEl() {
    return document.getElementById('generated-fix-modal');
  }

  function ensureFixModal() {
    var existing = getFixModalEl();
    if (existing) return existing;
    var modal = document.createElement('div');
    modal.id = 'generated-fix-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.55);padding:24px;overflow:auto';
    modal.innerHTML = '' +
      '<div class="gfm-card">' +
      '  <div class="gfm-header">' +
      '    <div>' +
      '      <div id="generated-fix-title" class="gfm-title">Generated Fix</div>' +
      '      <div class="gfm-subtitle">Deterministic output from the auto-fix pipeline</div>' +
      '    </div>' +
      '    <button data-action="closeGeneratedFixModal" class="gfm-close-btn">×</button>' +
      '  </div>' +
      '  <div class="gfm-content">' +
      '    <div id="generated-fix-meta" class="gfm-meta"></div>' +
      '    <pre id="generated-fix-body" class="gfm-pre"></pre>' +
      '    <div class="gfm-actions">' +
      '      <button id="generated-fix-copy" class="gfm-copy-btn">Copy JSON</button>' +
      '      <button data-action="closeGeneratedFixModal" class="gfm-confirm-btn">Close</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';
    modal.addEventListener('click', function(e) {
      if (e.target === modal) window.closeGeneratedFixModal();
    });
    document.body.appendChild(modal);
    return modal;
  }

  window.closeGeneratedFixModal = function() {
    var modal = getFixModalEl();
    if (modal) modal.style.display = 'none';
  };

  window.openGeneratedFixModal = function(title, fixPayload) {
    var modal = ensureFixModal();
    var titleEl = document.getElementById('generated-fix-title');
    var metaEl = document.getElementById('generated-fix-meta');
    var bodyEl = document.getElementById('generated-fix-body');
    var copyBtn = document.getElementById('generated-fix-copy');
    var pretty = JSON.stringify(fixPayload, null, 2);
    if (titleEl) titleEl.textContent = title || 'Generated Fix';
    if (metaEl) metaEl.textContent = fixPayload?.action ? ('Action: ' + fixPayload.action) : 'Generated fix output';
    if (bodyEl) bodyEl.textContent = pretty;
    if (copyBtn) {
      copyBtn.onclick = function() {
        navigator.clipboard.writeText(pretty).then(function() {
          window.showToast('✓ Fix JSON copied', 'success');
        }).catch(function() {
          window.showToast('Copy failed — try manually', 'warning');
        });
      };
    }
    modal.style.display = 'block';
  };

  window.submitNote = function() {
    var inputEl = getNoteInputEl();
    var text = inputEl ? inputEl.value.trim() : '';
    if (pendingNoteCallback) pendingNoteCallback(text);
    closeNoteModal();
  };

  function showToast(msg, typeOrDuration, maybeDuration) {
    var el = document.getElementById('cockpit-toast');
    if (!el) return;
    var type = 'info';
    var duration = 3000;

    if (typeof typeOrDuration === 'number') {
      duration = typeOrDuration;
    } else if (typeof typeOrDuration === 'string') {
      type = typeOrDuration;
      if (typeof maybeDuration === 'number') duration = maybeDuration;
    }

    el.textContent = msg;
    el.classList.remove('toast-info', 'toast-success', 'toast-warning', 'toast-error');
    el.classList.add('toast-' + type);
    el.classList.add('show');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(function() { el.classList.remove('show'); }, duration);
  }
  window.showToast = showToast;

  window.showAiStatusHelp = function(message) {
    showToast(message || 'AI is offline right now. You can continue with rule-based recommendations, then retry AI from the AI tab.', 'warning', 5000);
    if (typeof window.switchView === 'function') {
      window.switchView('ai');
    }
  };

  window.dismissSetupBanner = function() {
    var banner = document.getElementById('setup-status-banner');
    if (banner) {
      banner.style.display = 'none';
    }
    try {
      sessionStorage.setItem('setup-banner-dismissed', '1');
    } catch (e) {}
  };

  window.applySetupBannerDismissState = function() {
    var banner = document.getElementById('setup-status-banner');
    if (!banner) return;
    try {
      if (sessionStorage.getItem('setup-banner-dismissed') === '1') {
        banner.style.display = 'none';
      }
    } catch (e) {}
  };

  // Apply persisted setup-banner visibility on initial load.
  window.applySetupBannerDismissState();

  function celebrate() {
    var container = document.getElementById('celebration');
    if (!container) return;
    var reduceMotion = false;
    try {
      reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch(e) {}
    if (reduceMotion) {
      container.classList.remove('active');
      container.innerHTML = '';
      return;
    }
    container.classList.add('active');
    container.innerHTML = '';
    var CELEBRATION = {
      colors: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'],
      shapes: ['confetti', 'confetti confetti-circle', 'confetti confetti-star'],
      particleCount: 60,
      durationMs: 3500,
    };
    var colors = CELEBRATION.colors;
    var shapes = CELEBRATION.shapes;

    // Phase 1: Burst of confetti particles
    for (var i = 0; i < CELEBRATION.particleCount; i++) {
      var conf = document.createElement('div');
      conf.className = shapes[Math.floor(Math.random() * shapes.length)];
      conf.style.left = (Math.random() * 100) + '%';
      conf.style.top = '-10px';
      conf.style.background = colors[Math.floor(Math.random() * colors.length)];
      conf.style.animationDelay = (Math.random() * 0.6) + 's';
      conf.style.animationDuration = (1.2 + Math.random() * 1.2) + 's';
      conf.style.opacity = (0.7 + Math.random() * 0.3).toString();
      container.appendChild(conf);
    }

    // Phase 2: Sparkle flash at center
    var flash = document.createElement('div');
    flash.className = 'celebration-flash';
    container.appendChild(flash);

    // Phase 3: Rising success ring
    var ring = document.createElement('div');
    ring.className = 'celebration-ring';
    container.appendChild(ring);

    setTimeout(function() { container.classList.remove('active'); container.innerHTML = ''; }, CELEBRATION.durationMs);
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

  // ── Narrative Stack (Phase D1): collapse/expand consolidated card ──
  window.toggleNarrativeStack = function(trigger) {
    var section = trigger ? trigger.closest('.narrative-stack') : document.querySelector('.narrative-stack');
    if (!section) return;
    var body = section.querySelector('#narrative-stack-body') || section.querySelector('.ns-body');
    if (!body) return;
    var isOpen = section.getAttribute('data-expanded') === 'true';
    var nextOpen = !isOpen;
    section.setAttribute('data-expanded', String(nextOpen));
    if (nextOpen) {
      body.removeAttribute('hidden');
    } else {
      body.setAttribute('hidden', '');
    }
    if (trigger) {
      trigger.setAttribute('aria-expanded', String(nextOpen));
      var chevron = trigger.querySelector('.ns-toggle-chevron');
      if (chevron) chevron.textContent = nextOpen ? '▴' : '▾';
      var label = trigger.querySelector('.ns-toggle-label');
      if (label) label.textContent = nextOpen ? 'Hide details' : 'Show details';
    }
    // Persist user preference so repeat visits honor the choice.
    try { localStorage.setItem('narrative-stack-expanded', String(nextOpen)); } catch(e) {}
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
    if (state.completed.indexOf(taskId) === -1) {
      state.completed.push(taskId);
    }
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
    var dayOfWeek = now.getUTCDay();
    var mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    var monday = new Date(now);
    monday.setUTCHours(0, 0, 0, 0);
    monday.setUTCDate(monday.getUTCDate() + mondayOffset);
    return 'wm-week-' + monday.toISOString().slice(0, 10);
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
    if (typeof fetch === 'undefined') return; // guard: skip in non-browser/test environments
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
        if (elapsed < MS_PER_DAY) return;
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

  window.dismissFirstRunBanner = function() {
    var banner = document.getElementById('first-run-banner');
    if (banner) {
      banner.style.transition = 'opacity 0.3s, transform 0.3s';
      banner.style.opacity = '0';
      banner.style.transform = 'translateY(-20px)';
      setTimeout(function() { banner.remove(); }, 300);
    }
    fetch('/my/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firstRunDismissed: true }),
    }).catch(function() {});
  };

  // ── Manual Refresh: trigger data re-fetch from sources ────────
  window.triggerManualRefresh = function() {
    // Delegate to the path-aware triggerRefresh (handles /my vs admin)
    if (typeof window.triggerRefresh === 'function') {
      window.triggerRefresh();
      return;
    }
    var btn = document.querySelector('.freshness-refresh-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing\u2026';
    }
    showToast('Refreshing data from all sources\u2026');
    fetch('/dashboard/trigger-refresh', { method: 'POST' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.success) {
          showToast(data.message || 'Data refreshed \u2014 reloading\u2026');
          setTimeout(function() { location.reload(); }, 500);
        } else {
          showToast('Refresh failed: ' + (data.error || 'unknown'));
          if (btn) { btn.disabled = false; btn.textContent = '\u21bb'; }
        }
      })
      .catch(function(err) {
        showToast('Refresh error: ' + err.message);
        if (btn) { btn.disabled = false; btn.textContent = '\u21bb'; }
      });
  };

  // ══════════════════════════════════════════════════════════════════
  // MCP CONFIG MODAL
  // ══════════════════════════════════════════════════════════════════

  var _mcpModalLastFocused = null;

  window.openMcpConfigModal = function() {
    var modal = document.getElementById('mcp-config-modal');
    if (!modal) return;
    _mcpModalLastFocused = document.activeElement;
    modal.classList.add('open');
    modal.style.display = '';
    _mcpModalPopulate();
    document.addEventListener('keydown', _onMcpModalKeydown);
  };

  window.closeMcpConfigModal = function() {
    var modal = document.getElementById('mcp-config-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.style.display = 'none';
    document.removeEventListener('keydown', _onMcpModalKeydown);
    if (_mcpModalLastFocused && typeof _mcpModalLastFocused.focus === 'function') {
      _mcpModalLastFocused.focus();
    }
    _mcpModalLastFocused = null;
  };

  function _onMcpModalKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      window.closeMcpConfigModal();
    }
  }

  function _mcpModalSetEndpoint() {
    var el = document.getElementById('mcp-endpoint-display');
    if (!el) return;
    var base = window.location.origin;
    el.value = base + '/api/agent/mcp';
  }

  function _mcpModalUpdateConfigBlock(key) {
    var pre = document.getElementById('mcp-config-block');
    if (!pre) return;
    var endpoint = (document.getElementById('mcp-endpoint-display') || {}).value || (window.location.origin + '/api/agent/mcp');
    var config = {
      mcpServers: {
        'visibility-analytics': {
          url: endpoint,
          headers: { Authorization: 'Bearer ' + (key || '<YOUR_API_KEY>') }
        }
      }
    };
    pre.textContent = JSON.stringify(config, null, 2);
  }

  function _mcpModalPopulate() {
    _mcpModalSetEndpoint();
    var statusEl = document.getElementById('mcp-key-status');
    var keyEl = document.getElementById('mcp-key-display');
    if (statusEl) statusEl.textContent = 'Loading key…';
    if (keyEl) { keyEl.value = ''; keyEl.placeholder = 'Loading…'; }
    fetch('/api/v1/auth/keys/current', {
      method: 'GET',
      credentials: 'include'
    })
    .then(function(r) { return r.ok ? r.json() : Promise.reject(r.status); })
    .then(function(data) {
      if (statusEl) statusEl.textContent = 'Key ID: ' + (data.keyId || 'unknown');
      // Key ID visible; actual token not returned by GET (security). Prompt user to generate.
      if (keyEl) { keyEl.value = ''; keyEl.placeholder = 'Use "Generate new key" to create a fresh token'; }
      _mcpModalUpdateConfigBlock('');
    })
    .catch(function() {
      if (statusEl) statusEl.textContent = 'No key yet — click "Generate new key" below.';
      if (keyEl) { keyEl.value = ''; keyEl.placeholder = 'No key yet'; }
      _mcpModalUpdateConfigBlock('');
    });
  }

  window.rotateMcpKey = function() {
    var btn = document.getElementById('mcp-rotate-key-btn');
    var statusEl = document.getElementById('mcp-key-status');
    var keyEl = document.getElementById('mcp-key-display');
    if (btn) { btn.disabled = true; btn.textContent = '↻ Generating…'; }
    fetch('/api/v1/auth/keys/rotate', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'cockpit-mcp' })
    })
    .then(function(r) { return r.ok ? r.json() : r.json().then(function(e) { return Promise.reject(e.error || r.status); }); })
    .then(function(data) {
      if (keyEl) { keyEl.value = data.key || ''; keyEl.type = 'text'; }
      if (statusEl) statusEl.textContent = 'New key generated (copy it now — shown once). Key ID: ' + (data.keyId || '');
      _mcpModalUpdateConfigBlock(data.key || '');
      if (btn) { btn.disabled = false; btn.textContent = '↻ Generate new key'; }
      showToast('New API key generated', 'success');
    })
    .catch(function(err) {
      if (statusEl) statusEl.textContent = 'Key generation failed: ' + err;
      if (btn) { btn.disabled = false; btn.textContent = '↻ Generate new key'; }
      showToast('Key generation failed', 'error');
    });
  };

  window.copyMcpField = function(fieldId) {
    var el = document.getElementById(fieldId);
    if (!el) return;
    var text = el.value || el.textContent || '';
    if (!text) { showToast('Nothing to copy', 'warning'); return; }
    navigator.clipboard.writeText(text).then(function() {
      showToast('Copied!', 'success');
    }).catch(function() {
      showToast('Copy failed', 'warning');
    });
  };

  window.copyMcpConfigBlock = function() {
    var pre = document.getElementById('mcp-config-block');
    if (!pre) return;
    var text = pre.textContent || '';
    if (!text) { showToast('Nothing to copy', 'warning'); return; }
    navigator.clipboard.writeText(text).then(function() {
      showToast('Config copied!', 'success');
    }).catch(function() {
      showToast('Copy failed', 'warning');
    });
  };

  window.toggleMcpKeyVisibility = function() {
    var keyEl = document.getElementById('mcp-key-display');
    if (!keyEl) return;
    keyEl.type = keyEl.type === 'password' ? 'text' : 'password';
  };
`;
}
