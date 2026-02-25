/**
 * Cockpit Actions Module - Priority & Action Flows
 * Complex priority flow logic, page rendering, step state management
 */

export function getActionsModule() {
  return `
  // ══════════════════════════════════════════════════════════════
  // ACTION STRING CATALOG (i18n-ready: swap this object for locale)
  // ══════════════════════════════════════════════════════════════
  var ACTION_STRINGS = {
    priorityNotFound:      'Priority not found',
    whyThisMatters:        'Why this matters:',
    defOfDone:             '\\ud83c\\udfc1 Definition of Done',
    outcomeDefault:        'Complete this task to improve your search visibility and drive more organic traffic.',
    pageSaveFailed:        '\\u26a0\\ufe0f Page completion may not have been saved \\u2014 check your connection',
    completionNotRecorded: '\\u26a0\\ufe0f Completion may not have been recorded \\u2014 please check and retry',
    noSimilarPages:        'No similar pages found',
    startingSimilar:       'Starting next similar task\\u2026',
    completionSubtitle:    'Task completed successfully',
    expectedImpact:        'Expected impact',
    timelineTitle:         'Impact tracking timeline',
    stepNow:               'Now',
    stepNowDesc:           'Baseline captured',
    step7d:                '7 days',
    step7dDesc:            'Early signals',
    step14d:               '14 days',
    step14dDesc:           'Trend emerges',
    step28d:               '28 days',
    step28dDesc:           'Full measurement',
    resultsMeta:           'Results will appear in your <strong>Pulse</strong> tab and <strong>Impact Ledger</strong>.',
    continueBtn:           'Continue',
    allPagesNote:          'All pages processed from cockpit',
    copied:                '\\u2713 Copied',
  };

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
    if (!priority) return window.showToast(ACTION_STRINGS.priorityNotFound);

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
      ctxEl.innerHTML = '<div class="action-context-box"><strong>' + ACTION_STRINGS.whyThisMatters + '</strong> ' + window.escH(priority.why) + '</div>';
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
          '<span class="outcome-done-label">' + ACTION_STRINGS.defOfDone + '</span>' +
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
        outcomeHTML = '<div class="outcome-description">' + ACTION_STRINGS.outcomeDefault + '</div>';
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
                + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\\'' + key + '\\', this)">' + (checked ? '✓' : '') + '</div>'
                + '<div class="apc-code-wrapper"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
                + '<button class="copy-btn apc-code-copy" onclick="window.copySibling(this)">📋 Copy</button></div></div>';
            }
            return '<div class="apc-step">'
              + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\\'' + key + '\\', this)">' + (checked ? '✓' : '') + '</div>'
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
                  + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\\'' + key + '\\', this)">' + (checked ? '✓' : '') + '</div>'
                  + '<div class="apc-code-wrapper"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
                  + '<button class="copy-btn apc-code-copy" onclick="window.copySibling(this)">📋 Copy</button></div></div>';
              }
              return '<div class="apc-step">'
                + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" onclick="window.toggleStep(\\'' + key + '\\', this)">' + (checked ? '✓' : '') + '</div>'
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
          return '<div class="apc-step"><div class="apc-step-check" onclick="window.toggleStep(' + '\\'action-'+i+'\\'' + ', this)"></div><span class="apc-step-text">' + window.escH(a) + '</span></div>';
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
      if (!ok) window.showToast(ACTION_STRINGS.pageSaveFailed);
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

    // Count completed tasks for streak display
    var completedCount = ranked ? ranked.filter(function(p) { return p.status === 'completed'; }).length : 1;
    var streakEmoji = completedCount >= 5 ? '🔥' : completedCount >= 3 ? '⚡' : '🎯';

    // Determine projected impact from current priority data
    var projectedHtml = '';
    if (currentPriority && currentPriority.projectedImpact) {
      var pi = currentPriority.projectedImpact;
      projectedHtml = '<div class="completion-projected">' +
        '<div class="completion-projected-label">' + ACTION_STRINGS.expectedImpact + '</div>' +
        '<div class="completion-projected-value">' +
          '<span class="completion-metric">' + window.escH(pi.metric || 'Performance') + '</span> ' +
          '<span class="completion-direction">↑</span> ' +
          '<span class="completion-confidence">' + (pi.confidence || '70') + '% confidence</span>' +
        '</div>' +
      '</div>';
    }

    modal.innerHTML = '<div class="completion-modal-content">' +
      '<div class="completion-header">' +
        '<div class="completion-icon-ring">' +
          '<div class="completion-icon-check">✓</div>' +
        '</div>' +
        '<h3>' + window.escH(taskTitle) + '</h3>' +
        '<p class="completion-subtitle">' + ACTION_STRINGS.completionSubtitle + '</p>' +
      '</div>' +
      '<div class="completion-body">' +
        projectedHtml +
        '<div class="completion-timeline">' +
          '<div class="completion-timeline-title">' + ACTION_STRINGS.timelineTitle + '</div>' +
          '<div class="completion-timeline-steps">' +
            '<div class="completion-step completion-step-active">' +
              '<div class="completion-step-dot"></div>' +
              '<div class="completion-step-label">' + ACTION_STRINGS.stepNow + '</div>' +
              '<div class="completion-step-desc">' + ACTION_STRINGS.stepNowDesc + '</div>' +
            '</div>' +
            '<div class="completion-step">' +
              '<div class="completion-step-dot"></div>' +
              '<div class="completion-step-label">' + ACTION_STRINGS.step7d + '</div>' +
              '<div class="completion-step-desc">' + ACTION_STRINGS.step7dDesc + '</div>' +
            '</div>' +
            '<div class="completion-step">' +
              '<div class="completion-step-dot"></div>' +
              '<div class="completion-step-label">' + ACTION_STRINGS.step14d + '</div>' +
              '<div class="completion-step-desc">' + ACTION_STRINGS.step14dDesc + '</div>' +
            '</div>' +
            '<div class="completion-step">' +
              '<div class="completion-step-dot"></div>' +
              '<div class="completion-step-label">' + ACTION_STRINGS.step28d + '</div>' +
              '<div class="completion-step-desc">' + ACTION_STRINGS.step28dDesc + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="completion-streak">' +
          '<span class="completion-streak-emoji">' + streakEmoji + '</span> ' +
          '<span class="completion-streak-text">' + completedCount + ' task' + (completedCount !== 1 ? 's' : '') + ' completed</span>' +
        '</div>' +
        '<p class="completion-meta">' + ACTION_STRINGS.resultsMeta + '</p>' +
      '</div>' +
      '<div class="completion-actions">' +
        '<button class="btn btn-primary completion-continue-btn" onclick="this.parentElement.parentElement.parentElement.remove()">' + ACTION_STRINGS.continueBtn + '</button>' +
      '</div>' +
    '</div>';
    document.body.appendChild(modal);

    // Animate in
    requestAnimationFrame(function() {
      modal.classList.add('completion-modal-visible');
    });
    
    setTimeout(function() {
      if (modal.parentElement) modal.remove();
    }, 8000);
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
      notes: ACTION_STRINGS.allPagesNote
    }, function(ok) {
      if (!ok) {
        window.showToast(ACTION_STRINGS.completionNotRecorded);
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
    if (similar.length === 0) return window.showToast(ACTION_STRINGS.noSimilarPages);

    var firstParent = similar[0].parentId;
    if (firstParent) {
      window.showToast(ACTION_STRINGS.startingSimilar);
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
`;
}
