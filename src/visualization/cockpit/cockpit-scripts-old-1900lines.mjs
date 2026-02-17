/**
 * Cockpit Client-Side Scripts
 *
 * Handles:
 *   - View switching (Pulse / Action / Explore)
 *   - Priority → Action flow (guided task execution)
 *   - Inline note modal (no browser prompt())
 *   - Step checkbox toggling
 *   - Page navigation (Done → Next)
 *   - Celebration animations on completion
 *   - Toast notifications
 *   - Theme persistence
 *   - Keyboard shortcuts
 *   - Explore chart rendering
 *   - Filter controls
 */

export function getCockpitJS() {
  return `
(function() {
  'use strict';

  const D = window.__cockpitData || {};
  const ranked = D.ranked || [];
  let currentPriority = null;
  let currentPageIndex = 0;
  let stepStates = {};

  // ══════════════════════════════════════════════════════════════
  // THEME
  // ══════════════════════════════════════════════════════════════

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


  // ══════════════════════════════════════════════════════════════
  // VIEW SWITCHING
  // ══════════════════════════════════════════════════════════════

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
    if (view === 'explore' && !window.__exploreLoaded) {
      renderExploreCharts();
      window.__exploreLoaded = true;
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
    document.querySelector(\`[data-filter="\${filter}"]\`).classList.add('active');

    // Filter rows
    rows.forEach(row => {
      if (filter === 'all') {
        row.style.display = 'grid';
      } else {
        row.style.display = row.getAttribute('data-severity') === filter ? 'grid' : 'none';
      }
    });
  };


  // ══════════════════════════════════════════════════════════════
  // PRIORITY → ACTION FLOW (with resume + co-pilot rewrites)
  // ══════════════════════════════════════════════════════════════

  // Content rewrites lookup — map page URLs to AI rewrites
  var contentRewrites = D.contentRewrites || {};
  var rewritesByUrl = {};
  (function buildRewriteIndex() {
    var rws = contentRewrites.rewrites || contentRewrites.pages || [];
    if (Array.isArray(rws)) {
      rws.forEach(function(rw) {
        if (rw.url) {
          rewritesByUrl[rw.url] = rw;
          // Also index by path for matching
          var path = rw.url.replace(new RegExp('^https?://[^/]+'), '');
          if (path) rewritesByUrl[path] = rw;
        }
      });
    }
  })();

  window.startPriority = function(id) {
    const priority = ranked.find(p => p.id === id);
    if (!priority) return showToast('Priority not found');

    currentPriority = priority;
    currentPageIndex = 0;
    stepStates = {};

    // Switch to action view immediately
    switchView('action');
    document.getElementById('action-empty').style.display = 'none';
    document.getElementById('action-flow').style.display = 'block';

    // Set header
    document.getElementById('action-title').textContent = priority.title;
    document.getElementById('action-meta').textContent =
      (priority.pageCount > 0 ? priority.pageCount + ' pages' : '') +
      (priority.effortTime ? ' · ' + priority.effortTime : '') +
      (priority.severity ? ' · ' + priority.severity + ' priority' : '');

    // Set context/explanation
    var ctxEl = document.getElementById('action-context');
    if (ctxEl && priority.why) {
      ctxEl.innerHTML = '<div class="action-context-box"><strong>Why this matters:</strong> ' + escH(priority.why) + '</div>';
    } else if (ctxEl) {
      ctxEl.innerHTML = '';
    }

    // Try to resume from KV-backed progress
    fetch('/dashboard/actions/progress-state/' + encodeURIComponent(id))
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.success && data.progress) {
          var pg = data.progress;
          // Resume from saved position
          if (pg.currentPageIndex != null && pg.currentPageIndex > 0) {
            currentPageIndex = pg.currentPageIndex;
            showToast('📋 Resuming from page ' + (currentPageIndex + 1) + ' — your progress was saved');
          }
          if (pg.stepStates) {
            stepStates = pg.stepStates;
          }
          // Skip already-completed pages
          var pages = priority.pageDetails || [];
          while (currentPageIndex < pages.length && pg.pages && pg.pages[currentPageIndex] && pg.pages[currentPageIndex].status === 'completed') {
            currentPageIndex++;
          }
        }
        renderCurrentPage();
      })
      .catch(function() {
        // No saved progress — start fresh
        renderCurrentPage();
      });

    // Track the start action via API (won't block rendering)
    callAPI('POST', '/dashboard/actions/start/' + encodeURIComponent(id), {
      type: 'cockpit',
      description: 'Started from cockpit: ' + priority.title,
      title: priority.title
    });
  };

  window.startQuickWin = function(insightId, url) {
    // For Quick Wins, directly open the page/tool where the action should be taken
    // This makes Quick Wins frictionless - no sub-task detail view
    if (url) {
      window.open(url, '_blank');
      
      // Track that this quick win was started
      callAPI('POST', '/dashboard/actions/start/' + encodeURIComponent(insightId), {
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

    // Progress bar
    const pct = total > 0 ? Math.round(((idx) / total) * 100) : 0;
    document.getElementById('action-progress-fill').style.width = pct + '%';

    // If no page details, show the insight-level actions
    if (pages.length === 0) {
      const card = document.getElementById('action-page-card');
      card.innerHTML = renderInsightActions(p);
      document.getElementById('action-done').textContent = 'Mark Complete';
      document.getElementById('action-skip').style.display = 'none';
      return;
    }

    // If we've gone past the last page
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

    // ── Co-pilot: Match AI content rewrites to this page ──
    var aiRewrite = rewritesByUrl[url] || rewritesByUrl[path] || null;

    // Before/After sections — prefer recommendation's own, fall back to AI Engine rewrites
    let compareHTML = '';
    if (page.currentTitle && page.suggestedTitle) {
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current title</div>';
      compareHTML += '<div class="apc-compare-box before">' + escH(rwStr(page.currentTitle)) + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Suggested title <button class="copy-btn" onclick="copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + escH(rwStr(page.suggestedTitle)) + '</div>';
      compareHTML += '</div>';
    } else if (aiRewrite && rwStr(aiRewrite.title)) {
      // Inject AI Engine rewrite
      compareHTML += '<div class="apc-ai-rewrite-badge">⬡ AI Engine Suggestion</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current title</div>';
      compareHTML += '<div class="apc-compare-box before">' + escH(rwStr(aiRewrite.originalTitle) || rwStr(aiRewrite.currentTitle) || '(unknown)') + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">AI-written title <button class="copy-btn" onclick="copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + escH(rwStr(aiRewrite.title)) + '</div>';
      compareHTML += '</div>';
      if (aiRewrite.confidence) {
        var rwConf = Math.round(aiRewrite.confidence > 1 ? aiRewrite.confidence : aiRewrite.confidence * 100);
        compareHTML += '<div class="apc-ai-confidence">' + rwConf + '% confidence</div>';
      }
    }
    if (page.currentDescription && page.suggestedDescription) {
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current description</div>';
      compareHTML += '<div class="apc-compare-box before">' + escH(page.currentDescription) + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Suggested description <button class="copy-btn" onclick="copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + escH(rwStr(page.suggestedDescription)) + '</div>';
      compareHTML += '</div>';
    } else if (aiRewrite && rwStr(aiRewrite.description) && !page.currentDescription) {
      compareHTML += (compareHTML.indexOf('AI Engine') < 0 ? '<div class="apc-ai-rewrite-badge">⬡ AI Engine Suggestion</div>' : '');
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current description</div>';
      compareHTML += '<div class="apc-compare-box before">' + escH(rwStr(aiRewrite.originalDescription) || rwStr(aiRewrite.currentDescription) || '(unknown)') + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">AI-written description <button class="copy-btn" onclick="copySibling(this)">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + escH(rwStr(aiRewrite.description)) + '</div>';
      compareHTML += '</div>';
    }
    // Show AI reasoning if available
    if (aiRewrite && rwStr(aiRewrite.reasoning) && compareHTML.indexOf('AI Engine') >= 0) {
      compareHTML += '<div class="apc-ai-reasoning"><strong>AI reasoning:</strong> ' + escH(rwStr(aiRewrite.reasoning)) + '</div>';
    }

    // Keywords — show query with position/impressions for richer context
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
        kwHTML += '<span style="font-size:var(--text-xs);padding:2px 8px;background:var(--bg-inset);border-radius:var(--radius-full);color:var(--text-secondary)">' + escH(q) + '<small style="opacity:0.7">' + pos + imp + '</small></span>';
      });
      if (kws.length > 8) kwHTML += '<span style="font-size:var(--text-xs);color:var(--text-tertiary)">+' + (kws.length - 8) + ' more</span>';
      kwHTML += '</div></div>';
    }

    // Metrics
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

    // Handle (site-wide) or non-URL entries
    var urlHTML;
    if (url && (url.indexOf('http://') === 0 || url.indexOf('https://') === 0)) {
      urlHTML = '<a href="' + escH(url) + '" target="_blank" rel="noopener">' + escH(path) + '</a>';
    } else {
      urlHTML = '<span class="apc-scope">' + escH(path || url || 'Site-wide') + '</span>';
    }

    return '<div class="apc-url">' + urlHTML + ' <span style="font-size:var(--text-xs);color:var(--text-tertiary)">Page ' + (idx + 1) + ' of ' + total + '</span></div>'
      + metricsHTML
      + (problem ? '<div class="apc-problem">' + escH(problem) + '</div>' : '')
      + kwHTML
      + compareHTML
      + '<div class="apc-steps">'
      + steps.map(function(step, si) {
          var key = stepKey + '::' + si;
          var checked = stepStates[key] || false;
          // Detect code-like steps (HTML tags, JSON-LD, CSS) and render as copyable code blocks
          var isCode = step.indexOf('<') === 0 || step.indexOf('{') === 0 || step.indexOf('<meta') >= 0 || step.indexOf('<link') >= 0 || step.indexOf('<script') >= 0 || step.indexOf('<h1') >= 0 || step.indexOf('<a ') >= 0 || step.indexOf('<div') >= 0;
          if (isCode) {
            return '<div class="apc-step">'
              + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="toggleStep(\\'' + key + '\\', this)">' + (checked ? '✓' : '') + '</div>'
              + '<div style="flex:1;position:relative"><pre class="apc-code-block">' + escH(step) + '</pre>'
              + '<button class="copy-btn" onclick="copySibling(this)" style="position:absolute;top:4px;right:4px">📋 Copy</button></div></div>';
          }
          return '<div class="apc-step">'
            + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="toggleStep(\\'' + key + '\\', this)">' + (checked ? '✓' : '') + '</div>'
            + '<span class="apc-step-text' + (checked ? ' checked' : '') + '">' + escH(step) + '</span></div>';
        }).join('')
      + '</div>'
      + '<div class="apc-note-area"><input class="apc-note-input" placeholder="📝 Add a note about this page..." id="page-note-input"></div>';
  }

  function renderInsightActions(p) {
    var actions = p.actions || [];
    return '<div style="padding:var(--space-md)">'
      + '<p style="color:var(--text-secondary);margin-bottom:var(--space-lg)">' + escH(p.why || '') + '</p>'
      + '<div class="apc-steps">'
      + actions.map(function(a, i) {
          return '<div class="apc-step"><div class="apc-step-check" onclick="toggleStep(\\'action-' + i + '\\', this)"></div><span class="apc-step-text">' + escH(a) + '</span></div>';
        }).join('')
      + '</div></div>';
  }

  // ── Persist progress to KV for resume capability ──
  function saveProgress() {
    if (!currentPriority) return;
    var id = currentPriority.id;
    callAPI('POST', '/dashboard/actions/progress-state/' + encodeURIComponent(id), {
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
    // Persist step state for resume
    saveProgress();
  };

  window.actionDonePage = function() {
    var p = currentPriority;
    if (!p) return;

    var note = document.getElementById('page-note-input')?.value || '';
    var pages = p.pageDetails || [];

    // Record status via API (use real dashboard action endpoints)
    var subId = encodeURIComponent(p.id + '::page-' + currentPageIndex);
    callAPI('POST', '/dashboard/actions/complete/' + subId, {
      notes: note || 'Completed from cockpit'
    }, function(ok) {
      if (!ok) showToast('⚠️ Page completion may not have been saved — check your connection');
    });

    currentPageIndex++;
    // Persist progress for resume
    saveProgress();

    if (currentPageIndex >= pages.length || pages.length === 0) {
      allPagesComplete();
    } else {
      renderCurrentPage();
      showToast('Page marked done — ' + (pages.length - currentPageIndex) + ' remaining');
    }
  };

  window.actionSkipPage = function() {
    var p = currentPriority;
    if (!p) return;
    var pages = p.pageDetails || [];

    var subId = encodeURIComponent(p.id + '::page-' + currentPageIndex);
    callAPI('POST', '/dashboard/actions/dismiss/' + subId, {
      reason: 'skipped_from_cockpit'
    });

    currentPageIndex++;
    // Persist progress for resume
    saveProgress();

    if (currentPageIndex >= pages.length) {
      allPagesComplete();
    } else {
      renderCurrentPage();
    }
  };

  function allPagesComplete() {
    // Mark the parent insight as completed (use real dashboard action endpoint)
    var parentId = encodeURIComponent(currentPriority.id);
    var taskTitle = currentPriority.title || 'Task';
    callAPI('POST', '/dashboard/actions/complete/' + parentId, {
      notes: 'All pages processed from cockpit'
    }, function(ok) {
      if (!ok) {
        showToast('⚠️ Completion may not have been recorded — please check and retry');
        return;
      }

      // Enhanced completion feedback
      showCompletionConfirmation(taskTitle);
      
      // Update progress tracker
      updateProgressTracker();
      
      // Unlock and surface next priority
      unlockNextPriority();
    });

    celebrate();
  }

  // ── Pattern propagation: find similar pages ──
  function findSimilarPages(priority) {
    var completedPages = {};
    var pages = priority.pageDetails || [];
    pages.forEach(function(pg) { if (pg.url) completedPages[pg.url] = true; });

    var similar = [];
    var category = priority.category || '';
    var severity = priority.severity || '';

    // Look through other ranked items for pages with similar issues
    ranked.forEach(function(r) {
      if (r.id === priority.id) return;
      if (r.status === 'completed' || r.status === 'dismissed') return;
      // Match by category or similar title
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
    // Clear the auto-return timer
    if (window.__completionTimer) clearTimeout(window.__completionTimer);

    var similar = findSimilarPages(currentPriority);
    if (similar.length === 0) return showToast('No similar pages found');

    // Start the first similar item
    var firstParent = similar[0].parentId;
    if (firstParent) {
      showToast('Starting next similar task…');
      currentPriority = null;
      startPriority(firstParent);
    }
  };

  window.dismissPattern = function() {
    if (window.__completionTimer) clearTimeout(window.__completionTimer);
    currentPriority = null;
    exitActionView();
  };

  window.exitActionView = function() {
    document.getElementById('action-flow').style.display = 'none';
    document.getElementById('action-empty').style.display = '';
    switchView('pulse');
  };


  // ══════════════════════════════════════════════════════════════
  // MEASUREMENT FEEDBACK LOOP
  // ══════════════════════════════════════════════════════════════

  function showCompletionConfirmation(taskTitle) {
    // Create enhanced completion modal
    var modal = document.createElement('div');
    modal.className = 'completion-modal';
    modal.innerHTML = '<div class="completion-modal-content">' +
      '<div class="completion-header">' +
        '<div class="completion-icon">🎉</div>' +
        '<h3>"' + taskTitle + '" is marked complete</h3>' +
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
    
    // Auto-remove after 5 seconds
    setTimeout(function() {
      if (modal.parentElement) modal.remove();
    }, 5000);
  }

  function updateProgressTracker() {
    // Update the progress summary to reflect completion
    var progressEl = document.querySelector('.progress-summary');
    if (progressEl) {
      // Trigger a refresh of the progress data
      callAPI('GET', '/dashboard/actions/summary', null, function(data) {
        if (data && data.success) {
          // Update progress numbers
          var completedEl = progressEl.querySelector('.progress-completed');
          var readyEl = progressEl.querySelector('.progress-ready');
          
          if (completedEl) completedEl.textContent = data.completed || 0;
          if (readyEl) readyEl.textContent = data.ready || 0;
        }
      });
    }
  }

  function unlockNextPriority() {
    // Get the next highest priority task and surface it
    callAPI('GET', '/api/latest', null, function(data) {
      if (data && data.ranked && data.ranked.length > 0) {
        var nextPriority = data.ranked.find(function(p) {
          return p.status !== 'completed' && p.status !== 'dismissed';
        });
        
        if (nextPriority) {
          // Show a subtle notification about the next priority
          showToast('💡 Next priority ready: "' + (nextPriority.title || 'Task') + '"', 4000);
          
          // Optionally highlight it in the UI
          setTimeout(function() {
            var priorityCards = document.querySelectorAll('.priority-card');
            priorityCards.forEach(function(card, index) {
              if (index === 0) { // First card is now the next priority
                card.style.boxShadow = '0 0 0 2px var(--primary), 0 4px 12px rgba(0,0,0,0.15)';
                setTimeout(function() {
                  card.style.boxShadow = '';
                }, 3000);
              }
            });
          }, 1000);
        }
      }
    });
  }


  // ══════════════════════════════════════════════════════════════
  // NOTE MODAL (replaces browser prompt)
  // ══════════════════════════════════════════════════════════════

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


  // ══════════════════════════════════════════════════════════════
  // SHOW ALL PRIORITIES
  // ══════════════════════════════════════════════════════════════

  window.showAllPriorities = function() {
    document.getElementById('priorities-all').style.display = '';
    document.querySelector('.show-all-btn')?.style && (document.querySelector('.priorities .show-all-btn').style.display = 'none');
  };

  window.hideAllPriorities = function() {
    document.getElementById('priorities-all').style.display = 'none';
    var btn = document.querySelector('.priorities .show-all-btn');
    if (btn) btn.style.display = '';
  };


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
            
            // Action markers — check if any actions targeted this keyword
            var kwName = (kw.query || kw.keyword || '').toLowerCase();
            var events = D.actionEvents || [];
            var dates = kw.dates || [];
            events.forEach(function(evt) {
              if (!evt.keywords) return;
              var match = evt.keywords.some(function(k) { return k.toLowerCase() === kwName; });
              if (!match) return;
              // Find position on sparkline — approximate by date or fraction
              var evtIdx = -1;
              if (dates.length > 0) {
                for (var di = 0; di < dates.length; di++) {
                  if (dates[di] >= evt.date) { evtIdx = di; break; }
                }
                if (evtIdx < 0) evtIdx = dates.length - 1;
              } else {
                evtIdx = Math.floor(positions.length * 0.7); // approximate 70% mark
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
    if (!container) return; // New chart not present yet
    
    if (points.length === 0) {
      container.innerHTML = '<p class="empty-state">No keyword data yet. Run an analysis first.</p>';
    } else {
      var w = 800, h = 500, pad = 60;
      var maxImp = Math.max.apply(null, points.map(function(p) { return p.x; })) || 100;
      var maxPos = Math.max.apply(null, points.map(function(p) { return p.y; })) || 50;
      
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
      
      // Points with interactivity
      points.forEach(function(p, index) {
        var x = pad + ((p.x / maxImp) * (w - pad * 2));
        var y = h - pad - ((p.y / maxPos) * (h - pad * 2));
        var col = p.y <= 3 ? 'var(--success)' : p.y <= 10 ? 'var(--sev-medium)' : p.y <= 20 ? 'var(--sev-high)' : 'var(--sev-critical)';
        var r = Math.max(6, Math.min(16, 6 + (p.x / maxImp) * 10));
        
        // Clickable circle with data attributes
        svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" opacity="0.8" class="kom-point" data-index="' + index + '" data-keyword="' + escH(p.keyword || '') + '" data-position="' + (p.y || 0).toFixed(1) + '" data-impressions="' + (p.x || 0) + '" data-clicks="' + (p.clicks || 0) + '" data-ctr="' + ((p.ctr || 0) * 100).toFixed(1) + '" style="cursor:pointer"><title>' + escH(p.keyword || '') + ' — Pos: ' + (p.y || 0).toFixed(1) + ', Imp: ' + (p.x || 0) + '</title></circle>';
      });
      
      // Callout annotations for top opportunities (bottom-right)
      var topOpportunities = points
        .filter(function(p) { return p.x > maxImp * 0.3 && p.y > maxPos * 0.3; }) // Bottom-right quadrant
        .sort(function(a, b) { return (b.x * b.y) - (a.x * a.y); }) // Sort by opportunity score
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
      container.innerHTML = svg;
      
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
              '<button class="kom-modal-action" onclick="window.location.hash=\'#action\'">Optimize this keyword →</button>' +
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
  }


  // ══════════════════════════════════════════════════════════════
  // KPI TREND CHART (site-wide daily clicks/impressions)
  // ══════════════════════════════════════════════════════════════

  (function renderKPITrendChart() {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days || trend.days.length < 2) return;

    var container = document.getElementById('kpi-trend-chart');
    if (!container) return;

    var days = trend.days;
    var w = 600, h = 140, padL = 40, padR = 50, padT = 12, padB = 20;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Dual-axis: separate scales
    var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
    var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
    var clicksCeiling = _niceCeiling(maxClicks);
    var impressionsCeiling = _niceCeiling(maxImpressions);

    var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="KPI trend — clicks (left axis) and impressions (right axis)">';

    // Grid lines (based on clicks axis)
    for (var g = 0; g <= 3; g++) {
      var gy = padT + plotH * (1 - g / 3);
      svg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
      // Left axis tick (clicks)
      svg += '<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" fill="var(--accent)" font-size="8">' + Math.round(clicksCeiling * g / 3) + '</text>';
      // Right axis tick (impressions)
      svg += '<text x="' + (w - padR + 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="start" fill="var(--sev-medium)" font-size="8">' + _formatAxisLabel(Math.round(impressionsCeiling * g / 3)) + '</text>';
    }

    // Axis labels
    svg += '<text x="4" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="8" text-anchor="start" transform="rotate(-90, 10, ' + (padT + plotH / 2) + ')">Clicks</text>';
    svg += '<text x="' + (w - 4) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="8" text-anchor="end" transform="rotate(90, ' + (w - 10) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';

    // Click line (left axis)
    var clickPoints = days.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.clicks / clicksCeiling);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + clickPoints + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

    // Impressions line (right axis)
    var impPoints = days.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

    // Date labels (first, middle, last)
    var dateIdxs = [0, Math.floor(days.length / 2), days.length - 1];
    dateIdxs.forEach(function(idx) {
      var x = padL + (idx / (days.length - 1)) * plotW;
      var label = days[idx].date.replace(/^\\d{4}-/, '');
      svg += '<text x="' + x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
    });

    // Action event markers
    var events = D.actionEvents || [];
    events.forEach(function(evt) {
      for (var ei = 0; ei < days.length; ei++) {
        if (days[ei].date === evt.date) {
          var ex = padL + (ei / (days.length - 1)) * plotW;
          svg += '<line x1="' + ex.toFixed(1) + '" y1="' + padT + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
          svg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (padT - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
          break;
        }
      }
    });

    svg += '</svg>';
    container.innerHTML = svg;
  })();


  // ══════════════════════════════════════════════════════════════
  // EXPLORE TAB — TRAFFIC TREND CHART (reuses kpiTrend data)
  // ══════════════════════════════════════════════════════════════

  (function renderExploreTrendChart() {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days || trend.days.length < 3) return;

    var container = document.getElementById('explore-trend-chart');
    if (!container) return;

    var days = trend.days;
    var w = 600, h = 180, padL = 40, padR = 50, padT = 12, padB = 20;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Dual-axis: separate scales
    var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
    var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
    var clicksCeiling = _niceCeiling(maxClicks);
    var impressionsCeiling = _niceCeiling(maxImpressions);

    var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)">';

    // Area fill gradient
    svg += '<defs><linearGradient id="etg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.12"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

    // Grid lines with dual-axis ticks
    for (var g = 0; g <= 4; g++) {
      var gy = padT + plotH * (1 - g / 4);
      svg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
      // Left axis tick (clicks)
      svg += '<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" fill="var(--accent)" font-size="8">' + Math.round(clicksCeiling * g / 4) + '</text>';
      // Right axis tick (impressions)
      svg += '<text x="' + (w - padR + 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="start" fill="var(--sev-medium)" font-size="8">' + _formatAxisLabel(Math.round(impressionsCeiling * g / 4)) + '</text>';
    }

    // Axis labels
    svg += '<text x="4" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="8" text-anchor="start" transform="rotate(-90, 10, ' + (padT + plotH / 2) + ')">Clicks</text>';
    svg += '<text x="' + (w - 4) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="8" text-anchor="end" transform="rotate(90, ' + (w - 10) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';

    // Click area + line (left axis)
    var clickPts = [];
    var clickCoords = [];
    days.forEach(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.clicks / clicksCeiling);
      clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
      clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
    });
    svg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#etg)"/>';
    svg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

    // Impressions line (right axis)
    var impPoints = days.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

    // Date labels
    var dateIdxs = [0, Math.floor(days.length / 4), Math.floor(days.length / 2), Math.floor(days.length * 3 / 4), days.length - 1];
    dateIdxs.forEach(function(idx) {
      if (idx >= days.length) return;
      var x = padL + (idx / (days.length - 1)) * plotW;
      var label = days[idx].date.replace(/^\\d{4}-/, '');
      svg += '<text x="' + x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
    });

    // Hover dots with dual-axis tooltip
    clickCoords.forEach(function(pt) {
      var dateLabel = pt.date.replace(/^\d{4}-/, '');
      var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
      svg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
      svg += '<title>' + dow + ' ' + dateLabel + ': ' + pt.clicks + ' clicks · ' + pt.impressions + ' impressions</title>';
      svg += '</circle>';
    });

    // Action event markers
    var events = D.actionEvents || [];
    events.forEach(function(evt) {
      for (var ei = 0; ei < days.length; ei++) {
        if (days[ei].date === evt.date) {
          var ex = padL + (ei / (days.length - 1)) * plotW;
          svg += '<line x1="' + ex.toFixed(1) + '" y1="' + padT + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
          svg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (padT - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
          break;
        }
      }
    });

    svg += '</svg>';
    container.innerHTML = svg;
  })();


  // ══════════════════════════════════════════════════════════════
  // MINI TREND CHART (always visible in Pulse Layer 1)
  // ══════════════════════════════════════════════════════════════

  (function renderMiniTrendChart() {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days || trend.days.length < 3) return;

    var container = document.getElementById('mini-trend-chart');
    if (!container) return;

    var days = trend.days;
    var w = 400, h = 100, padL = 30, padR = 40, padT = 6, padB = 18;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Dual-axis: Clicks (left), Impressions (right) — NO normalization
    var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
    var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
    // Round up ceilings to nice numbers for readability
    var clicksCeiling = _niceCeiling(maxClicks);
    var impressionsCeiling = _niceCeiling(maxImpressions);

    var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)">';

    // Definitions: gradient fill
    svg += '<defs><linearGradient id="mtg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.15"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

    // Left Y-axis label (Clicks)
    svg += '<text x="2" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="7" text-anchor="start" transform="rotate(-90, 8, ' + (padT + plotH / 2) + ')">Clicks</text>';
    // Left Y-axis ticks
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">' + clicksCeiling + '</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">0</text>';

    // Right Y-axis label (Impressions)
    svg += '<text x="' + (w - 2) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="end" transform="rotate(90, ' + (w - 8) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';
    // Right Y-axis ticks
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">' + _formatAxisLabel(impressionsCeiling) + '</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">0</text>';

    // Clicks area fill + line (scaled to left axis)
    var clickPts = [];
    var clickCoords = [];
    days.forEach(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.clicks / clicksCeiling);
      clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
      clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
    });
    svg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#mtg)"/>';
    svg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';

    // Impressions line (scaled to right axis, NOT divided by 10)
    var impPts = days.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + impPts + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.2" stroke-dasharray="4,2" opacity="0.7"/>';

    // Interactive hover dots with dual-axis tooltip
    clickCoords.forEach(function(pt) {
      var dateLabel = pt.date.replace(/^\d{4}-/, '');
      var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
      svg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
      svg += '<title>' + dow + ' ' + dateLabel + ': ' + pt.clicks + ' clicks (left axis) · ' + pt.impressions + ' impressions (right axis)</title>';
      svg += '</circle>';
    });

    // Date labels (first + last)
    var firstDate = days[0].date.replace(/^\d{4}-/, '');
    var lastDate = days[days.length - 1].date.replace(/^\d{4}-/, '');
    svg += '<text x="' + padL + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="start">' + firstDate + '</text>';
    svg += '<text x="' + (w - padR) + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="end">' + lastDate + '</text>';

    // Legend (centered)
    svg += '<text x="' + (w / 2 - 25) + '" y="' + (h - 2) + '" fill="var(--accent)" font-size="7" text-anchor="end">● Clicks</text>';
    svg += '<text x="' + (w / 2 + 25) + '" y="' + (h - 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="start">┄ Impressions</text>';

    svg += '</svg>';
    container.innerHTML = svg;
  })();

  // Chart axis helpers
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


  // ══════════════════════════════════════════════════════════════
  // CHART TIME RANGE SELECTOR (Pulse mini trend only)
  // ══════════════════════════════════════════════════════════════

  window.setChartRange = function(rangeDays) {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days) return;

    var allDays = trend.days;
    var days = rangeDays >= allDays.length ? allDays : allDays.slice(allDays.length - rangeDays);

    // Update active button
    document.querySelectorAll('.chart-range-selector .range-btn').forEach(function(btn) {
      btn.classList.toggle('active', parseInt(btn.getAttribute('data-range'), 10) === rangeDays ||
        (rangeDays >= allDays.length && btn.getAttribute('data-range') === String(allDays.length)));
    });

    // Update day count label
    var dayLabel = document.getElementById('chart-day-count');
    if (dayLabel) dayLabel.textContent = days.length + ' days';

    // Re-render chart with sliced data
    _renderMiniTrendSlice(days);
  };

  function _renderMiniTrendSlice(days) {
    var container = document.getElementById('mini-trend-chart');
    if (!container || !days || days.length < 2) return;

    var w = 400, h = 100, padL = 30, padR = 40, padT = 6, padB = 18;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
    var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
    var clicksCeiling = _niceCeiling(maxClicks);
    var impressionsCeiling = _niceCeiling(maxImpressions);

    var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)">';
    svg += '<defs><linearGradient id="mtg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.15"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

    // Left Y-axis
    svg += '<text x="2" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="7" text-anchor="start" transform="rotate(-90, 8, ' + (padT + plotH / 2) + ')">Clicks</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">' + clicksCeiling + '</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">0</text>';

    // Right Y-axis
    svg += '<text x="' + (w - 2) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="end" transform="rotate(90, ' + (w - 8) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">' + _formatAxisLabel(impressionsCeiling) + '</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">0</text>';

    // Clicks area + line
    var clickPts = [];
    var clickCoords = [];
    days.forEach(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.clicks / clicksCeiling);
      clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
      clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
    });
    svg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#mtg)"/>';
    svg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';

    // Impressions line
    var impPts = days.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + impPts + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.2" stroke-dasharray="4,2" opacity="0.7"/>';

    // Hover dots
    clickCoords.forEach(function(pt) {
      var dateLabel = pt.date.replace(/^\d{4}-/, '');
      var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
      svg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
      svg += '<title>' + dow + ' ' + dateLabel + ': ' + pt.clicks + ' clicks · ' + pt.impressions + ' impressions</title>';
      svg += '</circle>';
    });

    // Date labels
    var firstDate = days[0].date.replace(/^\d{4}-/, '');
    var lastDate = days[days.length - 1].date.replace(/^\d{4}-/, '');
    svg += '<text x="' + padL + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="start">' + firstDate + '</text>';
    svg += '<text x="' + (w - padR) + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="end">' + lastDate + '</text>';

    // Legend
    svg += '<text x="' + (w / 2 - 25) + '" y="' + (h - 2) + '" fill="var(--accent)" font-size="7" text-anchor="end">● Clicks</text>';
    svg += '<text x="' + (w / 2 + 25) + '" y="' + (h - 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="start">┄ Impressions</text>';

    svg += '</svg>';
    container.innerHTML = svg;
  }


  // ══════════════════════════════════════════════════════════════
  // EXPLORE FILTERS
  // ══════════════════════════════════════════════════════════════

  window.filterExplore = function(severity, btn) {
    document.querySelectorAll('.explore-filter-bar .filter-btn[data-type="severity"]').forEach(function(b) { b.classList.remove('active'); });
    btn.classList.add('active');
    applyExploreFilters();
  };


  // ══════════════════════════════════════════════════════════════
  // REFRESH
  // ══════════════════════════════════════════════════════════════

  window.triggerRefresh = function() {
    var btn = document.querySelector('.topbar-right .icon-btn');
    if (btn) { btn.style.opacity = '0.5'; btn.style.pointerEvents = 'none'; }
    showToast('Pulling fresh data…');
    callAPI('POST', '/dashboard/trigger-analysis', null, function(ok) {
      if (ok) {
        showToast('Analysis complete — reloading…');
        setTimeout(function() { location.reload(); }, 1000);
      } else {
        showToast('Analysis failed. Try again.');
        if (btn) { btn.style.opacity = ''; btn.style.pointerEvents = ''; }
      }
    });
  };


  // ══════════════════════════════════════════════════════════════
  // TOAST
  // ══════════════════════════════════════════════════════════════

  function showToast(msg) {
    var el = document.getElementById('cockpit-toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(function() { el.classList.remove('show'); }, 3000);
  }
  window.showToast = showToast;


  // ══════════════════════════════════════════════════════════════
  // CELEBRATION
  // ══════════════════════════════════════════════════════════════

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


  // ══════════════════════════════════════════════════════════════
  // COPY
  // ══════════════════════════════════════════════════════════════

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
    // Try .apc-compare context first (for before/after comparisons)
    var container = btn.closest('.apc-compare');
    var box = container ? container.querySelector('.apc-compare-box') : null;
    // Fall back to sibling <pre> code block
    if (!box) {
      var parent = btn.parentElement;
      box = parent ? parent.querySelector('pre, .apc-code-block') : null;
    }
    // Fall back to AI rewrite card context — read parent's text minus the button
    if (!box && btn.parentElement) {
      var rwParent = btn.closest('.ai-rw-after');
      if (rwParent) {
        // Clone the node and remove the button to get just the rewrite text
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
      // KPIs computed from counts
      var actionRate = total > 0 ? Math.round(((s.acted || 0) + (s.completed || 0)) / total * 100) : 0;
      var completionRate = total > 0 ? Math.round((s.completed || 0) / total * 100) : 0;
      if (actionRate > 0 || completionRate > 0) {
        html += '<div class="lf-kpis">';
        html += '<span class="lf-kpi"><strong>' + actionRate + '%</strong> Action Rate</span>';
        html += '<span class="lf-kpi"><strong>' + completionRate + '%</strong> Completion Rate</span>';
        html += '<span class="lf-kpi"><strong>' + total + '</strong> Total Recommendations</span>';
        html += '</div>';
      }
      // Effectiveness data from impact tracker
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


  // ══════════════════════════════════════════════════════════════
  // EXPLORE STATUS FILTER + SEARCH
  // ══════════════════════════════════════════════════════════════

  var activeStatusFilter = 'all';

  window.filterExploreStatus = function(status, btn) {
    // Toggle status buttons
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


  // ══════════════════════════════════════════════════════════════
  // KEYBOARD SHORTCUTS
  // ══════════════════════════════════════════════════════════════

  document.addEventListener('keydown', function(e) {
    // Don't capture when typing in inputs
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === '1') switchView('pulse');
    if (e.key === '2') switchView('action');
    if (e.key === '3') switchView('explore');
    if (e.key === '4') switchView('ai');
    if (e.key === 'Escape') {
      if (document.getElementById('note-modal').classList.contains('open')) {
        closeNoteModal();
      } else if (document.getElementById('action-flow').style.display !== 'none') {
        exitActionView();
      }
    }
  });


  // ══════════════════════════════════════════════════════════════
  // API HELPER — with retry, error feedback, and save indicator
  // ══════════════════════════════════════════════════════════════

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
          // Exponential backoff retry
          setTimeout(attempt, attempts * 1000);
        } else {
          showSaveStatus('failed');
          restoreButton();
          showToast('⚠️ Failed to save: ' + (err.message || 'network error') + '. Your progress may not be recorded.');
          if (callback) callback(false, null);
        }
      });
    }
    attempt();
  }


  // ══════════════════════════════════════════════════════════════
  // HELPERS
  // ══════════════════════════════════════════════════════════════

  function escH(s) { var d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

  /** Extract a plain string from an AI field that may be a nested object */
  function rwStr(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
    return String(v);
  }

  // ══════════════════════════════════════════════════════════════
  // AI FORECASTS
  // ══════════════════════════════════════════════════════════════

  window.generateForecasts = function() {
    showToast('Generating AI forecasts…');
    var btn = document.querySelector('.ai-forecast-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (data.success) {
        // Build a unified forecasts object from the response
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
    // Handle both { predictions: [...] } and direct array formats
    var preds = forecasts.predictions || (Array.isArray(forecasts) ? forecasts : []);
    if (!Array.isArray(preds)) preds = [];
    if (!preds.length) {
      container.innerHTML = '<div class="empty-state-card"><span class="empty-icon">📊</span><p>No predictions in the forecast data.</p></div>';
      return;
    }

    var html = '';

    // AI Outlook (from AI Engine)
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

    // Risks & opportunities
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
        // Remove the check-in card from UI
        const card = document.querySelector(\`[data-checkin-id="\${checkInId}"]\`);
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
        // Optionally refresh the cockpit to show updated priorities
        setTimeout(() => window.location.reload(), 1000);
      } else {
        throw new Error('Failed to apply to similar tasks');
      }
    } catch (error) {
      console.error('Error applying to similar tasks:', error);
      showToast('⚠️ Failed to apply to similar tasks');
    }
  };

})();
`;
}
