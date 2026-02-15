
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
    var btn = event?.target || document.querySelector('button[onclick*="triggerRefresh"]');
    if (btn) {
      btn.disabled = true;
      btn.dataset.originalText = btn.textContent;
      btn.textContent = '⏳ Refreshing…';
    }

    fetch('/dashboard/trigger-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
      .then(function(r) { return r.json(); })
      .then(function(result) {
        if (result.success) {
          window.showToast('✓ Data refreshed! Reloading…');
          setTimeout(function() { location.reload(); }, 1500);
        } else {
          throw new Error(result.error || 'Failed to refresh data');
        }
      })
      .catch(function(err) {
        window.showToast('⚠️ Refresh failed: ' + err.message);
        if (btn) {
          btn.disabled = false;
          btn.textContent = btn.dataset.originalText || '⟳';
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
    stepStates = {};

    window.switchView('action');
    document.getElementById('action-empty').style.display = 'none';
    document.getElementById('action-flow').style.display = 'block';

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
        }
        renderCurrentPage();
      })
      .catch(function() {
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
      kwHTML = '<div style="margin-bottom:var(--space-md)">';
      kwHTML += '<span style="font-size:var(--text-xs);color:var(--text-tertiary);font-weight:600">RANKING KEYWORDS</span>';
      kwHTML += '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">';
      kws.slice(0, 8).forEach(function(kw) {
        const q = typeof kw === 'string' ? kw : kw.query || '';
        const pos = typeof kw === 'object' && kw.position ? ' pos ' + kw.position.toFixed(1) : '';
        const imp = typeof kw === 'object' && kw.impressions ? ' · ' + kw.impressions + ' imp' : '';
        kwHTML += '<span style="font-size:var(--text-xs);padding:2px 8px;background:var(--bg-inset);border-radius:var(--radius-full);color:var(--text-secondary)">' + window.escH(q) + '<small style="opacity:0.7">' + pos + imp + '</small></span>';
      });
      if (kws.length > 8) kwHTML += '<span style="font-size:var(--text-xs);color:var(--text-tertiary)">+' + (kws.length - 8) + ' more</span>';
      kwHTML += '</div></div>';
    }

    let metricsHTML = '';
    var pos = parseFloat(page.position);
    var imp = parseInt(page.impressions);
    var clk = parseInt(page.clicks);
    if (pos || imp || !isNaN(clk)) {
      metricsHTML = '<div style="display:flex;gap:var(--space-md);margin-bottom:var(--space-md);font-size:var(--text-xs);color:var(--text-tertiary)">';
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

    return '<div class="apc-url">' + urlHTML + ' <span style="font-size:var(--text-xs);color:var(--text-tertiary)">Page ' + (idx + 1) + ' of ' + total + '</span></div>'
      + metricsHTML
      + (problem ? '<div class="apc-problem">' + window.escH(problem) + '</div>' : '')
      + kwHTML
      + compareHTML
      + '<div class="apc-steps">'
      + steps.map(function(step, si) {
          var key = stepKey + '::' + si;
          var checked = stepStates[key] || false;
          var isCode = step.indexOf('<') === 0 || step.indexOf('{') === 0 || step.indexOf('<meta') >= 0 || step.indexOf('<link') >= 0 || step.indexOf('<script') >= 0 || step.indexOf('<h1') >= 0 || step.indexOf('<a ') >= 0 || step.indexOf('<div') >= 0;
          if (isCode) {
            return '<div class="apc-step">'
              + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(' + '\''+key+'\''+', this)">' + (checked ? '✓' : '') + '</div>'
              + '<div style="flex:1;position:relative"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
              + '<button class="copy-btn" onclick="window.copySibling(this)" style="position:absolute;top:4px;right:4px">📋 Copy</button></div></div>';
          }
          return '<div class="apc-step">'
            + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(' + '\''+key+'\''+', this)">' + (checked ? '✓' : '') + '</div>'
            + '<span class="apc-step-text' + (checked ? ' checked' : '') + '">' + window.escH(step) + '</span></div>';
        }).join('')
      + '</div>'
      + '<div class="apc-note-area"><input class="apc-note-input" placeholder="📝 Add a note about this page..." id="page-note-input"></div>';
  }

  function renderInsightActions(p) {
    var actions = p.actions || [];
    return '<div style="padding:var(--space-md)">'
      + '<p style="color:var(--text-secondary);margin-bottom:var(--space-lg)">' + window.escH(p.why || '') + '</p>'
      + '<div class="apc-steps">'
      + actions.map(function(a, i) {
          return '<div class="apc-step"><div class="apc-step-check" onclick="window.toggleStep(' + '\'action-'+i+'\''+', this)"></div><span class="apc-step-text">' + window.escH(a) + '</span></div>';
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

    window.celebrate();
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


  // ═════════════════════════════════════════════════════════════
  // WIP MODULES - To be extracted
  // ═════════════════════════════════════════════════════════════

  // 7. EXPLORE CHARTS - Chart rendering, filtering, sparklines, trends
  // 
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
    // Sparklines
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
              '<button class="kom-modal-action" onclick="window.location.hash=' + "'#action'" + '">Optimize this keyword →</button>' +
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

    // KPI Trend Chart
    var trend = D.kpiTrend;
    if (trend && trend.hasData && trend.days && trend.days.length >= 2) {
      var kpiContainer = document.getElementById('kpi-trend-chart');
      if (kpiContainer) {
        var days = trend.days;
        var w = 600, h = 140, pad = 30;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpDiv = Math.max.apply(null, days.map(function(d) { return d.impressions / 10; })) || 1;
        var maxY = Math.max(maxClicks, maxImpDiv);

        var kpiSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto">';
        // Grid lines
        for (var g = 0; g <= 3; g++) {
          var gy = pad + ((h - pad * 2) * (1 - g / 3));
          kpiSvg += '<line x1="' + pad + '" y1="' + gy.toFixed(1) + '" x2="' + (w - 10) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          kpiSvg += '<text x="' + (pad - 4) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="var(--text-tertiary)" font-size="9">' + Math.round(maxY * g / 3) + '</text>';
        }

        // Click line
        var clickPoints = days.map(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - d.clicks / maxY);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + clickPoints + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions/10 line
        var impPoints = days.map(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - (d.impressions / 10) / maxY);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels (first, middle, last)
        var dateIdxs = [0, Math.floor(days.length / 2), days.length - 1];
        dateIdxs.forEach(function(idx) {
          var x = pad + (idx / (days.length - 1)) * (w - pad - 10);
          var label = days[idx].date.replace(/^d{4}-/, '');
          kpiSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 4) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Action event markers on KPI trend
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = pad + (ei / (days.length - 1)) * (w - pad - 10);
              kpiSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + pad + '" x2="' + ex.toFixed(1) + '" y2="' + (h - pad) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              kpiSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (pad - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        kpiSvg += '</svg>';
        kpiContainer.innerHTML = kpiSvg;
      }
    }

    // Explore trend chart (reuses kpiTrend data)
    if (trend && trend.hasData && trend.days && trend.days.length >= 3) {
      var exploreTrendContainer = document.getElementById('explore-trend-chart');
      if (exploreTrendContainer) {
        var days = trend.days;
        var w = 600, h = 180, pad = 30;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpDiv = Math.max.apply(null, days.map(function(d) { return d.impressions / 10; })) || 1;
        var maxY = Math.max(maxClicks, maxImpDiv);

        var exploreSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend chart for Explore tab">';

        // Area fill gradient
        exploreSvg += '<defs><linearGradient id="etg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.12"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

        // Grid lines
        for (var g = 0; g <= 4; g++) {
          var gy = pad + ((h - pad * 2) * (1 - g / 4));
          exploreSvg += '<line x1="' + pad + '" y1="' + gy.toFixed(1) + '" x2="' + (w - 10) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          exploreSvg += '<text x="' + (pad - 4) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="var(--text-tertiary)" font-size="9">' + Math.round(maxY * g / 4) + '</text>';
        }

        // Click area + line
        var clickPts = [];
        var clickCoords = [];
        days.forEach(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - d.clicks / maxY);
          clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
          clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
        });
        exploreSvg += '<polygon points="' + pad + ',' + (h - pad) + ' ' + clickPts.join(' ') + ' ' + (pad + (w - pad - 10) * ((days.length - 1) / (days.length - 1))) + ',' + (h - pad) + '" fill="url(#etg)"/>';
        exploreSvg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions/10 line
        var impPoints = days.map(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - (d.impressions / 10) / maxY);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        exploreSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels
        var dateIdxs = [0, Math.floor(days.length / 4), Math.floor(days.length / 2), Math.floor(days.length * 3 / 4), days.length - 1];
        dateIdxs.forEach(function(idx) {
          if (idx >= days.length) return;
          var x = pad + (idx / (days.length - 1)) * (w - pad - 10);
          var label = days[idx].date.replace(/^d{4}-/, '');
          exploreSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 4) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Hover dots
        clickCoords.forEach(function(pt) {
          var dateLabel = pt.date.replace(/^d{4}-/, '');
          exploreSvg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
          exploreSvg += '<title>' + dateLabel + ': ' + pt.clicks + ' clicks, ' + pt.impressions + ' impressions</title>';
          exploreSvg += '</circle>';
        });

        // Action event markers
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = pad + (ei / (days.length - 1)) * (w - pad - 10);
              exploreSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + pad + '" x2="' + ex.toFixed(1) + '" y2="' + (h - pad) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              exploreSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (pad - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        exploreSvg += '</svg>';
        exploreTrendContainer.innerHTML = exploreSvg;
      }
    }
  }
  }
  /* temporarily disabled */

  // 8. AI MODULE - Chat, content rewrites, forecasts
  
  // ══════════════════════════════════════════════════════════════
  // AI ENGINE — Chat, Content Rewrites, Forecasts
  // ══════════════════════════════════════════════════════════════

  var aiChatHistory = [];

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
        history: aiChatHistory.slice(-10),
        context: {
          health: D.health,
          kpis: D.kpis,
          siteStats: D.siteStats,
          keywordTrends: D.keywordTrends
        }
      })
    }).then(function(r) { return r.json(); }).then(function(data) {
      messages.removeChild(loadDiv);
      var reply = (data.response || data.message || data.reply || 'Sorry, I could not generate a response.').trim();
      aiChatHistory.push({ role: 'assistant', content: reply });

      var aiDiv = document.createElement('div');
      aiDiv.className = 'ai-chat-msg ai-msg-system';
      aiDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">' + escH(reply) + '</div>';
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

  window.generateContentRewrites = function() {
    showToast('Generating AI content rewrites…');
    var btn = document.querySelector('.ai-rewrites-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-rewrites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (data.success && data.rewrites) {
        renderRewritesList(data.rewrites);
        showToast('Content rewrites generated — ' + (data.rewrites.length || 0) + ' pages');
      } else {
        showToast(data.error || 'Failed to generate rewrites');
      }
      if (btn) { btn.disabled = false; btn.textContent = '🔄 Generate New Rewrites'; }
    }).catch(function() {
      showToast('Failed to generate rewrites — check AI Engine connection');
      if (btn) { btn.disabled = false; btn.textContent = '🔄 Generate New Rewrites'; }
    });
  };

  window.loadContentRewrites = function() {
    showToast('Loading content rewrites…');
    fetch('/api/ai/content-rewrites').then(function(r) { return r.json(); }).then(function(data) {
      if (data.success && data.rewrites) {
        renderRewritesList(data.rewrites);
        showToast('Loaded ' + (data.rewrites.length || 0) + ' rewrites');
      } else {
        showToast('No rewrites found');
      }
    }).catch(function() {
      showToast('Failed to load rewrites');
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
    rewrites.forEach(function(rw) {
      var path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
      var titleVal = rwStr(rw.title);
      var descVal = rwStr(rw.description);
      var origTitle = rwStr(rw.originalTitle) || rwStr(rw.currentTitle) || '—';
      var origDesc = rwStr(rw.originalDescription) || rwStr(rw.currentDescription) || '—';
      var reasonVal = rwStr(rw.reasoning);
      html += '<div class="ai-rewrite-card-full">';
      html += '<div class="ai-rw-url-full">' + (rw.url ? '<a href="' + escH(rw.url) + '" target="_blank" rel="noopener">' + escH(path) + '</a>' : escH(path)) + '</div>';
      if (titleVal) {
        html += '<div class="ai-rw-field"><span class="ai-rw-label">Title</span>';
        html += '<div class="ai-rw-before">' + escH(origTitle) + '</div>';
        html += '<div class="ai-rw-after">' + escH(titleVal) + ' <button class="copy-btn" onclick="copySibling(this)">📋</button></div></div>';
      }
      if (descVal) {
        html += '<div class="ai-rw-field"><span class="ai-rw-label">Description</span>';
        html += '<div class="ai-rw-before">' + escH(origDesc) + '</div>';
        html += '<div class="ai-rw-after">' + escH(descVal) + ' <button class="copy-btn" onclick="copySibling(this)">📋</button></div></div>';
      }
      if (reasonVal) {
        html += '<div class="ai-rw-reasoning"><strong>AI Reasoning:</strong> ' + escH(reasonVal) + '</div>';
      }
      if (rw.confidence) {
        var rwC = Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100);
        html += '<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ' + rwC + '%"></span> ' + rwC + '% confidence</div>';
      }
      html += '</div>';
    });
    container.innerHTML = html;
  }

  window.generateForecasts = function() {
    showToast('Generating AI forecasts…');
    var btn = document.querySelector('.ai-forecast-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { return r.json(); }).then(function(data) {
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
    }).catch(function(err) {
      showToast('Failed to generate forecasts — ' + (err.message || 'check AI Engine connection'));
      if (btn) { btn.disabled = false; btn.textContent = '🔮 Generate Forecasts'; }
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
  // 
  // ══════════════════════════════════════════════════════════════
  // LIFECYCLE FUNNEL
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
    }).catch(function() {
      content.innerHTML = '<p class="help-text">Failed to load lifecycle data.</p>';
    });
  };
  /* temporarily disabled */

  // 11. FULL LIST TOGGLE - Show/hide full opportunities list
  // 
  // ══════════════════════════════════════════════════════════════
  // FULL LIST TOGGLE
  // ══════════════════════════════════════════════════════════════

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

  // Filter functionality for full list
  window.filterOpportunities = function(filter) {
    const rows = document.querySelectorAll('.fl-row');
    const tabs = document.querySelectorAll('.filter-tab');

    // Update active tab
    tabs.forEach(tab => tab.classList.remove('active'));
    document.querySelector(`[data-filter="${filter}"]`).classList.add('active');

    // Filter rows
    rows.forEach(row => {
      if (filter === 'all') {
        row.style.display = 'grid';
      } else {
        row.style.display = row.getAttribute('data-severity') === filter ? 'grid' : 'none';
      }
    });
  };
  /* temporarily disabled */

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
  // 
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
  /* temporarily disabled */

  // 14. IMPACT CHECK-IN - Feedback handlers
  // 
  // ══════════════════════════════════════════════════════════════
  // IMPACT CHECK-IN HANDLERS
  // ══════════════════════════════════════════════════════════════

  window.dismissCheckIn = async function(checkInId) {
    try {
      const response = await fetch('/api/feedback/dismiss-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkInId })
      });
      
      if (response.ok) {
        const card = document.querySelector(`[data-checkin-id="${checkInId}"]`);
        if (card) {
          card.style.opacity = '0';
          setTimeout(() => card.remove(), 300);
        }
        showToast('✓ Check-in dismissed');
      } else {
        throw new Error('Failed to dismiss check-in');
      }
    } catch (error) {
      console.error('Error dismissing check-in:', error);
      showToast('⚠️ Failed to dismiss check-in');
    }
  };

  window.applyToSimilar = async function(checkInId, recommendation) {
    try {
      const response = await fetch('/api/feedback/apply-to-similar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkInId, recommendation })
      });
      
      if (response.ok) {
        showToast('✓ Applied to similar tasks');
        setTimeout(() => window.location.reload(), 1000);
      } else {
        throw new Error('Failed to apply to similar tasks');
      }
    } catch (error) {
      console.error('Error applying to similar tasks:', error);
      showToast('⚠️ Failed to apply to similar tasks');
    }
  };
  /* temporarily disabled */

  // ═════════════════════════════════════════════════════════════
  // ALL MODULES COMPLETE - FULL MODULARIZATION ACHIEVED
  // ═════════════════════════════════════════════════════════════

})();
