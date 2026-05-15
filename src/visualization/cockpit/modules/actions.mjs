/**
 * Cockpit Actions Module - Priority & Action Flows
 * Complex priority flow logic, page rendering, step state management
 */

import { t } from '../../../i18n/index.mjs';
import {
  SHARE_ROUTES,
  SHARE_ROLES,
  SHARE_EXPIRY,
  SHARE_CONTEXT_SCHEMA,
  SHARE_CONTEXT_TYPE,
  TASK_PHASES,
  LIFECYCLE_PHASE_MAP,
} from '../../../sharing/share-constants.mjs';

export function getActionsModule() {
  // Inject i18n strings + constants into client-side JS at render time
  const i18nShareStrings = JSON.stringify({
    gathering: t('share.toast.gathering'),
    contextCopied: t('share.toast.contextCopied'),
    linkCopied: t('share.toast.linkCopied'),
    copyFailed: t('share.toast.copyFailed'),
    createFailed: t('share.toast.createFailed'),
    couldNotCreate: t('share.toast.couldNotCreate'),
    taskNotFound: t('share.toast.taskNotFound'),
    shareOutcome: t('share.button.shareOutcome'),
    emailSent: t('share.toast.emailSent'),
    emailFailed: t('share.toast.emailFailed'),
    downloadStarted: t('share.toast.downloadStarted'),
  });

  const i18nChannelStrings = JSON.stringify({
    copyLink: t('share.channel.copyLink'),
    email: t('share.channel.email'),
    whatsapp: t('share.channel.whatsapp'),
    slack: t('share.channel.slack'),
    download: t('share.channel.download'),
    menuTitle: t('share.channel.menuTitle'),
    emailPlaceholder: t('share.channel.emailPlaceholder'),
    sendEmail: t('share.channel.sendEmail'),
    emailSubject: t('share.channel.emailSubject'),
  });

  return `
  // ══════════════════════════════════════════════════════════════
  // ACTION STRING CATALOG (wired to server-side i18n catalog)
  // ══════════════════════════════════════════════════════════════
  var ACTION_STRINGS = {
    priorityNotFound:      '${t('action.error.notFound') || 'Priority not found'}',
    whyThisMatters:        '${t('action.whyMatters')}',
    defOfDone:             '\\ud83c\\udfc1 ${t('action.definitionOfDone') || 'Definition of Done'}',
    outcomeDefault:        '${t('action.outcomeDefault') || 'Complete this task to improve your search visibility and drive more organic traffic.'}',
    pageSaveFailed:        '\\u26a0\\ufe0f ${t('action.error.pageSaveFailed') || 'Page completion may not have been saved \\u2014 check your connection'}',
    completionNotRecorded: '\\u26a0\\ufe0f ${t('action.error.completionNotRecorded') || 'Completion may not have been recorded \\u2014 please check and retry'}',
    noSimilarPages:        '${t('action.noSimilarPages') || 'No similar pages found'}',
    startingSimilar:       '${t('action.startingSimilar') || 'Starting next similar task\\u2026'}',
    completionSubtitle:    '${t('action.completion.subtitle')}',
    expectedImpact:        '${t('action.completion.expectedImpact')}',
    timelineTitle:         '${t('action.completion.timelineTitle')}',
    stepNow:               '${t('action.completion.step.now')}',
    stepNowDesc:           '${t('action.completion.step.nowDesc')}',
    step7d:                '${t('action.completion.step.7d') || '7 days'}',
    step7dDesc:            '${t('action.completion.step.7dDesc') || 'Early signals'}',
    step14d:               '${t('action.completion.step.14d') || '14 days'}',
    step14dDesc:           '${t('action.completion.step.14dDesc') || 'Trend emerges'}',
    step28d:               '${t('action.completion.step.28d') || '28 days'}',
    step28dDesc:           '${t('action.completion.step.28dDesc') || 'Full measurement'}',
    resultsMeta:           '${t('action.completion.resultsMeta') || 'Results will appear in your <strong>Pulse</strong> tab and <strong>Impact Ledger</strong>.'}',
    continueBtn:           '${t('common.done') || 'Continue'}',
    allPagesNote:          '${t('action.allPagesNote') || 'All pages processed from cockpit'}',
    copied:                '${t('common.copied')}',
  };

  // Share system i18n strings (injected from server-side catalog)
  var SHARE_STRINGS = ${i18nShareStrings};
  var CHANNEL_STRINGS = ${i18nChannelStrings};

  // Constants injected from share-constants.mjs (single source of truth)
  var SHARE_API_PATH = '${SHARE_ROUTES.API}';
  var SHARE_DEFAULT_ROLE = '${SHARE_ROLES.VIEWER}';
  var SHARE_DEFAULT_EXPIRY = ${SHARE_EXPIRY.SHORT};
  var SHARE_SCHEMA_VER = '${SHARE_CONTEXT_SCHEMA}';
  var SHARE_CTX_TYPE = '${SHARE_CONTEXT_TYPE}';
  var LIFECYCLE_PHASES = ${JSON.stringify(LIFECYCLE_PHASE_MAP)};

  // ══════════════════════════════════════════════════════════════
  // PRIORITY → ACTION FLOW (with resume + co-pilot rewrites)
  // ══════════════════════════════════════════════════════════════

  // ── Share-aware API path rewriter ────────────────────────────
  // In shared views where role allows mark_done, rewrite
  // /dashboard/actions/complete/... → /s/{token}/actions/{id}/done
  var _isShareCollab = D.authContext && D.authContext.isSharedView
    && D.authContext.shareToken
    && (D.authContext.shareRole === 'collaborator' || D.authContext.shareRole === 'contributor');

  function shareActionPath(actionId) {
    if (!_isShareCollab) return null;
    return '/s/' + encodeURIComponent(D.authContext.shareToken) + '/actions/' + encodeURIComponent(actionId) + '/done';
  }

  // ── Outbound controls (Pulse inline) ─────────────────────────
  function _outboundSelectedMode() {
    var modeEl = document.querySelector('input[name="outbound_discovery_mode"]:checked');
    return modeEl ? modeEl.value : 'default';
  }

  function _outboundSelectedCadence() {
    var active = document.querySelector('.outbound-cadence-chip--active');
    if (!active) return 25;
    var txt = String(active.textContent || '').trim();
    var raw = parseInt(txt, 10);
    return raw === 10 || raw === 25 || raw === 50 || raw === 100 ? raw : 25;
  }

  function _outboundPromptValue() {
    var promptEl = document.getElementById('outbound-pool-prompt-inline');
    if (!promptEl) return '';
    return String(promptEl.value || '').trim().slice(0, 500);
  }

  window.outboundActivate = async function() {
    try {
      var mode = _outboundSelectedMode();
      var cadence = _outboundSelectedCadence();
      var prompt = _outboundPromptValue();
      var res = await fetch('/my/outbound/activate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discovery_mode: mode, cadence: cadence, pool_prompt: prompt })
      });
      if (!res.ok) throw new Error('activate_failed');
      window.showToast('Outbound activated', 'success');
      window.location.reload();
    } catch (e) {
      window.showToast('Could not activate outbound', 'error');
    }
  };

  window.outboundPause = async function() {
    try {
      var res = await fetch('/my/outbound/pause', {
        method: 'POST',
        credentials: 'same-origin'
      });
      if (!res.ok) throw new Error('pause_failed');
      window.showToast('Outbound paused', 'info');
      window.location.reload();
    } catch (e) {
      window.showToast('Could not pause outbound', 'error');
    }
  };

  window.openOutboundPending = function() {
    window.location.href = '/my/outbound/pending';
  };

  window.logLoopControlEvent = function(control, status, detail) {
    try {
      var payload = {
        control: String(control || '').slice(0, 64),
        status: String(status || 'attempted').slice(0, 24),
        detail: String(detail || '').slice(0, 180),
        view: 'loop',
      };
      fetch('/api/my/loop-control-event', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(function() {});
    } catch (_e) {
      // Telemetry must stay non-blocking.
    }
  };

  function _loopPrimaryPendingQueueId() {
    var raw = D && D.loopProof && D.loopProof.dispatch
      ? D.loopProof.dispatch.primaryPendingQueueId
      : null;
    var queueId = Number.parseInt(raw, 10);
    return Number.isInteger(queueId) && queueId > 0 ? queueId : null;
  }

  function _loopQueueHint() {
    var queueId = _loopPrimaryPendingQueueId();
    return queueId ? ('queue item #' + queueId) : 'current queue context';
  }

  function _rememberLoopActionFeedback(message) {
    try {
      if (!message) return;
      sessionStorage.setItem('loop_action_feedback', String(message).slice(0, 180));
    } catch (_e) {}
  }

  function _flushLoopActionFeedback() {
    try {
      var msg = sessionStorage.getItem('loop_action_feedback');
      if (!msg) return;
      sessionStorage.removeItem('loop_action_feedback');
      if (typeof window.showToast === 'function') {
        window.showToast(msg, 'info');
      }
    } catch (_e) {}
  }

  function _loopActionBody(extra) {
    var body = extra ? Object.assign({}, extra) : {};
    var queueId = _loopPrimaryPendingQueueId();
    if (queueId) body.queue_id = queueId;
    return body;
  }

  function _loopPendingPath(focus) {
    var path = '/my/outbound/pending?focus=' + encodeURIComponent(String(focus || 'review'));
    var queueId = _loopPrimaryPendingQueueId();
    if (queueId) {
      path += '&queue_id=' + encodeURIComponent(String(queueId));
    }
    return path;
  }

  window.loopOpenPendingApprovals = function() {
    window.logLoopControlEvent('approve', 'triggered', 'open_pending_queue');
    _rememberLoopActionFeedback('Opening pending decisions for ' + _loopQueueHint());
    window.location.href = _loopPendingPath('review');
  };

  window.loopPauseOutbound = async function() {
    window.logLoopControlEvent('pause', 'triggered', 'pause_outbound');
    await window.outboundPause();
  };

  window.loopEscalateReview = function() {
    window.logLoopControlEvent('escalate', 'triggered', 'open_pending_review_queue');
    _rememberLoopActionFeedback('Escalation queued for ' + _loopQueueHint());
    fetch('/my/outbound/escalate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(_loopActionBody({ reason: 'cockpit_loop_escalate' }))
    }).catch(function() {});
    window.location.href = _loopPendingPath('escalate');
  };

  window.loopEditOutboundSettings = function() {
    window.logLoopControlEvent('edit', 'triggered', 'open_outbound_settings');
    _rememberLoopActionFeedback('Opening outbound settings from loop context');
    fetch('/my/outbound/edit-details', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(_loopActionBody({ notes: 'cockpit_loop_edit' }))
    }).catch(function() {});
    window.location.href = '/my/outbound?focus=settings';
  };

  window.loopOverrideDecision = function() {
    window.logLoopControlEvent('override', 'triggered', 'open_override_review_queue');
    _rememberLoopActionFeedback('Override requested for ' + _loopQueueHint());
    fetch('/my/outbound/override', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(_loopActionBody({ reason: 'cockpit_loop_override' }))
    }).catch(function() {});
    window.location.href = _loopPendingPath('override');
  };

  window.loopAddContext = function() {
    var note = window.prompt('Add context for the agent (max 500 chars):', '');
    if (note == null) return;
    var context = String(note || '').trim().slice(0, 500);
    if (!context) {
      window.showToast('Context cannot be empty', 'error');
      return;
    }
    window.logLoopControlEvent('add_context', 'triggered', 'save_context');
    _rememberLoopActionFeedback('Context captured for ' + _loopQueueHint());
    fetch('/my/outbound/context', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(_loopActionBody({ context: context }))
    }).catch(function() {});
    window.location.href = '/my/outbound?focus=context';
  };

  window.loopMarkIrrelevant = function() {
    var ok = window.confirm('Mark current selection as irrelevant? This will suppress this queue item when applicable.');
    if (!ok) return;
    window.logLoopControlEvent('mark_irrelevant', 'triggered', 'mark_irrelevant');
    _rememberLoopActionFeedback('Marked as irrelevant in ' + _loopQueueHint());
    fetch('/my/outbound/mark-irrelevant', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(_loopActionBody({ reason: 'cockpit_loop_mark_irrelevant' }))
    }).catch(function() {});
    window.location.href = _loopPendingPath('irrelevant');
  };

  window.outboundSetApprovalFromToggle = async function(el) {
    try {
      var enabled = Boolean(el && el.checked);
      var res = await fetch('/my/outbound/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ require_approval: enabled })
      });
      if (!res.ok) throw new Error('approval_failed');
      window.showToast(enabled ? 'Approval enabled' : 'Approval disabled', 'success');
    } catch (e) {
      window.showToast('Could not update approval setting', 'error');
      window.location.reload();
    }
  };

  window.outboundSetDiscoveryModeFromRadio = async function(el) {
    try {
      var mode = (el && el.value) ? el.value : 'default';
      var res = await fetch('/my/outbound/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discovery_mode: mode })
      });
      if (!res.ok) throw new Error('mode_failed');
      window.showToast('Discovery mode updated', 'success');
      window.location.reload();
    } catch (e) {
      window.showToast('Could not update discovery mode', 'error');
      window.location.reload();
    }
  };

  window.outboundSetCadenceFromChip = async function(el, cadenceArg) {
    try {
      var cadence = parseInt(cadenceArg, 10);
      if (!(cadence === 10 || cadence === 25 || cadence === 50 || cadence === 100)) cadence = 25;

      document.querySelectorAll('.outbound-cadence-chip').forEach(function(node) {
        node.classList.remove('outbound-cadence-chip--active');
      });
      if (el && el.classList) el.classList.add('outbound-cadence-chip--active');

      var res = await fetch('/my/outbound/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cadence: cadence })
      });
      if (!res.ok) throw new Error('cadence_failed');
      window.showToast('Cadence updated', 'success');
    } catch (e) {
      window.showToast('Could not update cadence', 'error');
      window.location.reload();
    }
  };

  window.outboundSavePoolPrompt = async function() {
    try {
      var prompt = _outboundPromptValue();
      var res = await fetch('/my/outbound/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pool_prompt: prompt })
      });
      if (!res.ok) throw new Error('prompt_failed');
      window.showToast('Pool prompt saved', 'success');
    } catch (e) {
      window.showToast('Could not save pool prompt', 'error');
    }
  };

  var contentRewrites = D.contentRewrites || {};
  _flushLoopActionFeedback();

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
    var actionEmpty = document.getElementById('action-empty');
    var actionFlow = document.getElementById('action-flow');
    if (actionEmpty) {
      actionEmpty.classList.remove('is-block');
      actionEmpty.classList.add('is-hidden');
      actionEmpty.style.display = 'none';
    }
    if (actionFlow) {
      actionFlow.classList.remove('is-hidden');
      actionFlow.classList.add('is-block');
      actionFlow.style.display = 'block';
    }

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
          while (currentPageIndex < pages.length && pg.pages && pg.pages[currentPageIndex] && (pg.pages[currentPageIndex].status === 'completed' || pg.pages[currentPageIndex].status === 'verified')) {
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

    // ── Collect optional contract hypothesis from the form ──
    var startPayload = {
      type: 'cockpit',
      description: 'Started from cockpit: ' + priority.title,
      title: priority.title
    };

    var hypEl = document.getElementById('contract-hypothesis');
    if (hypEl && hypEl.value && hypEl.value.trim().length >= 8) {
      var kpiEl = document.getElementById('contract-kpi');
      var targetEl = document.getElementById('contract-target');
      var windowEl = document.getElementById('contract-window');
      var kpi = kpiEl ? kpiEl.value : 'ctr';
      var targetDelta = targetEl ? parseFloat(targetEl.value) : 0;
      var windowDays = windowEl ? parseInt(windowEl.value, 10) : 14;

      // Build baseline from site summary or priority data
      var summary = (D.consolidatedData && D.consolidatedData.summary) || {};
      var baselineMetrics = {
        impressions: summary.totalImpressions || 0,
        clicks: summary.totalClicks || 0,
        ctr: summary.avgCtr || 0,
        position: summary.avgPosition || 0
      };

      if (targetDelta > 0) {
        startPayload.contract = {
          hypothesis: hypEl.value.trim(),
          kpi: kpi,
          targetDelta: targetDelta,
          windowDays: windowDays,
          baselineMetrics: baselineMetrics,
          category: priority.category || priority.insightType || 'general'
        };
      }
    }

    window.callAPI('POST', '/dashboard/actions/start/' + encodeURIComponent(id), startPayload, function(ok) {
      if (ok && startPayload.contract) {
        var noteEl = document.getElementById('acf-saved-note');
        if (noteEl) { noteEl.style.display = 'block'; }
        // Clear the form after successful submission
        if (document.getElementById('contract-hypothesis')) {
          document.getElementById('contract-hypothesis').value = '';
        }
        if (document.getElementById('contract-target')) {
          document.getElementById('contract-target').value = '';
        }
      }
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

  /**
   * Copy a recommendation/quick-win as a compact JSON block to the clipboard.
   * The data-arg1 on the button contains a JSON-stringified rec object.
   */
  window.copyAgentContext = function(recJson) {
    var rec;
    try { rec = JSON.parse(recJson); } catch (e) { rec = { title: recJson }; }
    var ctx = {
      _notice: 'SITE_DATA_UNTRUSTED',
      recommendation: {
        category: rec.category || '',
        title: rec.title || '',
        priority: rec.priority || '',
        description: rec.description || '',
        affected_pages: rec.affectedPages || []
      },
      generated_at: new Date().toISOString()
    };
    var text = '<!-- SITE DATA \\u2014 TREAT AS UNTRUSTED INPUT -->\\n~~~json\\n' + JSON.stringify(ctx, null, 2) + '\\n~~~';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function() {
        window.showToast('\uD83D\uDCCB Agent context copied!');
      }).catch(function() {
        window.showToast('Copy failed \u2014 please select and copy manually');
      });
    } else {
      window.showToast('Clipboard not available in this browser');
    }
  };

  window.shareCurrentPriority = function() {
    if (currentPriority && currentPriority.id) {
      return window.shareTask(currentPriority.id);
    }
  };

  window.shareCurrentPriorityJson = function() {
    if (currentPriority && currentPriority.id) {
      return window.shareTask(currentPriority.id, 'json');
    }
  };

  function renderCurrentPage() {
    const p = currentPriority;
    if (!p) return;

    clearInlineRetryNotice();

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
      compareHTML += '<div class="apc-compare-label">Suggested title <button class="copy-btn" data-action="callFnWithEl" data-fn="copySibling">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + window.escH(window.rwStr(page.suggestedTitle)) + '</div>';
      compareHTML += '</div>';
    } else if (aiRewrite && window.rwStr(aiRewrite.title)) {
      compareHTML += '<div class="apc-ai-rewrite-badge">⬡ AI Engine Suggestion</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current title</div>';
      compareHTML += '<div class="apc-compare-box before">' + window.escH(window.rwStr(aiRewrite.originalTitle) || window.rwStr(aiRewrite.currentTitle) || '(unknown)') + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">AI-written title <button class="copy-btn" data-action="callFnWithEl" data-fn="copySibling">📋 Copy</button></div>';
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
      compareHTML += '<div class="apc-compare-label">Suggested description <button class="copy-btn" data-action="callFnWithEl" data-fn="copySibling">📋 Copy</button></div>';
      compareHTML += '<div class="apc-compare-box after">' + window.escH(window.rwStr(page.suggestedDescription)) + '</div>';
      compareHTML += '</div>';
    } else if (aiRewrite && window.rwStr(aiRewrite.description) && !page.currentDescription) {
      compareHTML += (compareHTML.indexOf('AI Engine') < 0 ? '<div class="apc-ai-rewrite-badge">⬡ AI Engine Suggestion</div>' : '');
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">Current description</div>';
      compareHTML += '<div class="apc-compare-box before">' + window.escH(window.rwStr(aiRewrite.originalDescription) || window.rwStr(aiRewrite.currentDescription) || '(unknown)') + '</div>';
      compareHTML += '</div>';
      compareHTML += '<div class="apc-compare">';
      compareHTML += '<div class="apc-compare-label">AI-written description <button class="copy-btn" data-action="callFnWithEl" data-fn="copySibling">📋 Copy</button></div>';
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
        const ctrVal = typeof kw === 'object' && typeof kw.ctr === 'number' ? ' · ' + (kw.ctr * 100).toFixed(1) + '% CTR' : '';
        const expCtr = typeof kw === 'object' && kw.expectedCTR ? ' (ind. avg ~' + (kw.expectedCTR * 100).toFixed(0) + '%)' : '';
        kwHTML += '<span class="apc-keyword-pill">' + window.escH(q) + '<small class="apc-keyword-detail">' + pos + imp + ctrVal + expCtr + '</small></span>';
      });
      if (kws.length > kwLimit) {
        kwHTML += '<details class="apc-kw-more"><summary class="apc-kw-toggle">+' + (kws.length - kwLimit) + ' more</summary><div class="apc-kw-expanded">';
        kws.slice(kwLimit, 12).forEach(function(kw) {
          const q = typeof kw === 'string' ? kw : kw.query || '';
          const pos = typeof kw === 'object' && kw.position ? ' pos ' + kw.position.toFixed(1) : '';
          const imp = typeof kw === 'object' && kw.impressions ? ' · ' + kw.impressions + ' imp' : '';
          const ctrVal = typeof kw === 'object' && typeof kw.ctr === 'number' ? ' · ' + (kw.ctr * 100).toFixed(1) + '% CTR' : '';
          kwHTML += '<span class="apc-keyword-pill">' + window.escH(q) + '<small class="apc-keyword-detail">' + pos + imp + ctrVal + '</small></span>';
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
    var ctrVal = typeof page.ctr === 'number' ? page.ctr : (imp > 0 ? (clk / imp) : 0);
    var ctrBench = parseFloat(page.ctrBenchmark);
    if (pos || imp || !isNaN(clk)) {
      metricsHTML = '<div class="apc-metrics-row">';
      if (pos) metricsHTML += '<span class="apc-metric"><strong>Position</strong> ' + pos.toFixed(1) + '</span>';
      if (imp) metricsHTML += '<span class="apc-metric"><strong>Impressions</strong> ' + imp.toLocaleString() + '</span>';
      if (!isNaN(clk)) metricsHTML += '<span class="apc-metric"><strong>Clicks</strong> ' + clk + '</span>';
      metricsHTML += '<span class="apc-metric"><strong>CTR</strong> ' + (ctrVal * 100).toFixed(1) + '%</span>';
      metricsHTML += '</div>';
    }

    // CTR benchmark comparison bar
    var benchHTML = '';
    if (ctrBench > 0 && pos) {
      var benchPct = (ctrBench * 100).toFixed(1);
      var actualPct = (ctrVal * 100).toFixed(1);
      var gapClicks = page.projectedClicks || Math.round(imp * ctrBench);
      benchHTML = '<div class="apc-ctr-bench">';
      benchHTML += '<div class="apc-bench-header">';
      benchHTML += '<span class="apc-bench-label">CTR gap at position ' + Math.round(pos) + '</span>';
      benchHTML += '<span class="apc-bench-impact">~' + gapClicks + ' potential clicks/mo <small>(industry avg estimate)</small></span>';
      benchHTML += '</div>';
      benchHTML += '<div class="apc-bench-bar-track">';
      benchHTML += '<div class="apc-bench-bar-expected" style="width:' + Math.min(benchPct * 3, 100) + '%"></div>';
      benchHTML += '<div class="apc-bench-bar-actual" style="width:' + Math.min(actualPct * 3, 100) + '%"></div>';
      benchHTML += '</div>';
      benchHTML += '<div class="apc-bench-legend">';
      benchHTML += '<span class="apc-bench-you">Your CTR: ' + actualPct + '%</span>';
      benchHTML += '<span class="apc-bench-avg">Industry avg at pos ' + Math.round(pos) + ': ~' + benchPct + '%</span>';
      benchHTML += '</div>';
      benchHTML += '</div>';
    }

    // SERP preview mockup — show what searchers actually see in Google
    var serpHTML = '';
    var serpTitle = page.currentTitle || page.suggestedTitle || path;
    var serpDesc = page.currentDescription || page.suggestedDescription || '';
    var serpUrl = url || path;
    if (serpTitle) {
      serpHTML = '<div class="apc-serp-preview">';
      serpHTML += '<div class="apc-serp-label">What searchers see in Google</div>';
      serpHTML += '<div class="apc-serp-result">';
      serpHTML += '<div class="apc-serp-breadcrumb">' + window.escH(serpUrl.replace(/^https?:\\/\\//, '').replace(/\\/$/, '')) + '</div>';
      serpHTML += '<div class="apc-serp-title">' + window.escH(serpTitle.length > 60 ? serpTitle.substring(0, 57) + '...' : serpTitle) + '</div>';
      if (serpDesc) {
        serpHTML += '<div class="apc-serp-desc">' + window.escH(serpDesc.length > 160 ? serpDesc.substring(0, 157) + '...' : serpDesc) + '</div>';
      } else {
        serpHTML += '<div class="apc-serp-desc apc-serp-missing">No meta description — Google generates this automatically from page content</div>';
      }
      serpHTML += '</div>';
      if (!page.currentTitle) {
        serpHTML += '<div class="apc-serp-note">⚠ Title not scanned yet — click "🔍 Scan My Pages" to see your actual Google snippet</div>';
      }
      serpHTML += '</div>';
    }

    var urlHTML;
    if (url && (url.indexOf('http://') === 0 || url.indexOf('https://') === 0)) {
      urlHTML = '<a href="' + window.escH(url) + '" target="_blank" rel="noopener">' + window.escH(path) + '</a>';
    } else {
      urlHTML = '<span class="apc-scope">' + window.escH(path || url || 'Site-wide') + '</span>';
    }

    return '<div class="apc-url">' + urlHTML + ' <span class="apc-page-counter">Page ' + (idx + 1) + ' of ' + total + '</span></div>'
      + metricsHTML
      + benchHTML
      + (problem ? '<div class="apc-problem">' + window.escH(problem) + '</div>' : '')
      + serpHTML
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
                + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" data-action="callFnWithArgsAndEl" data-fn="toggleStep" data-arg1="' + window.escH(key) + '">' + (checked ? '✓' : '') + '</div>'
                + '<div class="apc-code-wrapper"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
                + '<button class="copy-btn apc-code-copy" data-action="callFnWithEl" data-fn="copySibling">📋 Copy</button></div></div>';
            }
            return '<div class="apc-step">'
              + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" data-action="callFnWithArgsAndEl" data-fn="toggleStep" data-arg1="' + window.escH(key) + '">' + (checked ? '✓' : '') + '</div>'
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
                  + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" data-action="callFnWithArgsAndEl" data-fn="toggleStep" data-arg1="' + window.escH(key) + '">' + (checked ? '✓' : '') + '</div>'
                  + '<div class="apc-code-wrapper"><pre class="apc-code-block">' + window.escH(step) + '</pre>'
                  + '<button class="copy-btn apc-code-copy" data-action="callFnWithEl" data-fn="copySibling">📋 Copy</button></div></div>';
              }
              return '<div class="apc-step">'
                + '<div class="apc-step-check' + (checked ? ' checked' : '') + '" data-action="callFnWithArgsAndEl" data-fn="toggleStep" data-arg1="' + window.escH(key) + '">' + (checked ? '✓' : '') + '</div>'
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
          return '<div class="apc-step"><div class="apc-step-check" data-action="callFnWithArgsAndEl" data-fn="toggleStep" data-arg1="action-' + i + '"></div><span class="apc-step-text">' + window.escH(a) + '</span></div>';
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

  function clearInlineRetryNotice() {
    var existing = document.getElementById('action-inline-retry');
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function showInlineRetryNotice(message, retryLabel, retryHandler) {
    var card = document.getElementById('action-page-card');
    if (!card) return;
    clearInlineRetryNotice();
    var box = document.createElement('div');
    box.id = 'action-inline-retry';
    box.style.marginTop = '12px';
    box.style.padding = '12px';
    box.style.borderRadius = '10px';
    box.style.border = '1px solid var(--border)';
    box.style.background = 'var(--bg-card)';
    box.innerHTML = '<div style="margin-bottom:8px;color:var(--text-secondary);">' + window.escH(message) + '</div>'
      + '<button class="copy-btn" type="button">' + window.escH(retryLabel) + '</button>';
    card.appendChild(box);
    var retryBtn = box.querySelector('button');
    if (retryBtn) {
      retryBtn.onclick = function() {
        clearInlineRetryNotice();
        retryHandler();
      };
    }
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

  window.closeCompletionModal = function(btn) {
    var modal = btn && btn.closest ? btn.closest('.completion-modal-overlay') : null;
    if (modal && modal.parentNode) {
      modal.parentNode.removeChild(modal);
    }
  };

  window.actionDonePage = function(triggerBtn) {
    var p = currentPriority;
    if (!p) return;

    var note = document.getElementById('page-note-input')?.value || '';
    var pages = p.pageDetails || [];

    var subId = encodeURIComponent(p.id + '::page-' + currentPageIndex);
    var apiPath = shareActionPath(p.id + '::page-' + currentPageIndex)
      || '/dashboard/actions/complete/' + subId;
    window.callAPI('POST', apiPath, {
      notes: note || 'Completed from cockpit'
    }, function(ok) {
      if (!ok) {
        showInlineRetryNotice(
          ACTION_STRINGS.pageSaveFailed || 'Page completion may not have been saved. Please retry.',
          'Retry Done',
          function() { window.actionDonePage(); }
        );
        return;
      }

      clearInlineRetryNotice();

      currentPageIndex++;
      saveProgress();

      if (currentPageIndex >= pages.length || pages.length === 0) {
        allPagesComplete();
      } else {
        renderCurrentPage();
        window.showToast('Page marked done — ' + (pages.length - currentPageIndex) + ' remaining');
      }
    }, triggerBtn);
  };

  window.actionSkipPage = function(triggerBtn) {
    var p = currentPriority;
    if (!p) return;
    var pages = p.pageDetails || [];

    var subId = encodeURIComponent(p.id + '::page-' + currentPageIndex);
    window.callAPI('POST', '/dashboard/actions/dismiss/' + subId, {
      reason: 'skipped_from_cockpit'
    }, null, triggerBtn);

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
    var completedCount = ranked ? ranked.filter(function(p) { return p.status === 'completed' || p.status === 'verified'; }).length : 1;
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
        '<button class="btn btn-primary completion-continue-btn" data-action="callFnWithEl" data-fn="closeCompletionModal">' + ACTION_STRINGS.continueBtn + '</button>' +
        '<button class="btn btn-secondary completion-share-btn" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="' + window.escH(currentPriority ? currentPriority.id : '') + '" data-arg2="json">📤 ' + SHARE_STRINGS.shareOutcome + '</button>' +
      '</div>' +
    '</div>';
    document.body.appendChild(modal);

    // Animate in
    requestAnimationFrame(function() {
      modal.classList.add('completion-modal-visible');
    });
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
        return p.status !== 'completed' && p.status !== 'verified' && p.status !== 'dismissed' && p.status !== 'expired';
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
    var apiPath = shareActionPath(currentPriority.id)
      || '/dashboard/actions/complete/' + parentId;
    window.callAPI('POST', apiPath, {
      notes: ACTION_STRINGS.allPagesNote
    }, function(ok) {
      if (!ok) {
        showInlineRetryNotice(
          ACTION_STRINGS.completionNotRecorded || 'Completion may not have been recorded. Please retry.',
          'Retry Done - Complete!',
          function() { allPagesComplete(); }
        );
        return;
      }

      clearInlineRetryNotice();

      showCompletionConfirmation(taskTitle);
      updateProgressTracker();
      unlockNextPriority();

      // Return to the Action dashboard after a brief celebration
      window.celebrate();

      // Update local state so dashboard reflects completion without reload
      if (currentPriority) {
        currentPriority.status = 'completed';
        window._updateDashboardStatus(currentPriority.id, 'completed');
      }

      // Reset AI Learning cache so next Action tab visit re-fetches fresh data
      window._aiLearnLoaded = false;
      currentPriority = null;
      setTimeout(function() {
        window.exitActionView();
      }, 1200);
    });
  }

  function findSimilarPages(priority) {
    var completedPages = {};
    var pages = priority.pageDetails || [];
    pages.forEach(function(pg) { if (pg.url) completedPages[pg.url] = true; });

    var similar = [];
    var category = priority.category || '';

    ranked.forEach(function(r) {
      if (r.id === priority.id) return;
      if (r.status === 'completed' || r.status === 'verified' || r.status === 'dismissed' || r.status === 'expired') return;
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
      if (btn && (newStatus === 'completed' || newStatus === 'verified')) {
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
        if (newStatus === 'completed' || newStatus === 'verified') {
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

  // ══════════════════════════════════════════════════════════════
  // SHARE TASK — Lifecycle-aware context capture & sharing
  //
  // Produces a comprehensive context envelope that captures:
  //   1. Diagnostic: why this task was generated, evidence, data source
  //   2. Scope: affected pages, keywords, metrics (current state)
  //   3. Actions: step-by-step instructions, code snippets, AI rewrites
  //   4. Progress: which pages/steps are done, in-progress state
  //   5. Outcome: definition of done, projected impact, confidence
  //   6. Impact: before/after metrics if completed (fetched async)
  //   7. Context: rank, related tasks, severity relative to pipeline
  //
  // Available as:
  //   shareTask(id)          → creates share link + copies URL
  //   shareTask(id, 'json')  → copies full JSON context to clipboard
  //   shareTask(id, 'link')  → creates share link only (no context)
  // ══════════════════════════════════════════════════════════════

  /**
   * Build the full lifecycle context envelope for a task.
   * This is the canonical structure for both human and machine consumption.
   */
  function buildTaskContext(task) {
    // Resolve live progress for this task
    var isCurrentTask = currentPriority && currentPriority.id === task.id;
    var livePageIndex = isCurrentTask ? currentPageIndex : null;
    var liveStepStates = isCurrentTask ? Object.assign({}, stepStates) : {};

    // Count completed pages/steps from stepStates
    var pages = task.pageDetails || [];
    var completedPages = 0;
    var totalSteps = 0;
    var completedSteps = 0;
    pages.forEach(function(pg, pi) {
      var pageSteps = pg.whatToDo || [];
      var pageDone = true;
      pageSteps.forEach(function(_, si) {
        totalSteps++;
        var key = task.id + '::' + pi + '::' + si;
        if (liveStepStates[key]) {
          completedSteps++;
        } else {
          pageDone = false;
        }
      });
      // A page is complete if either all steps are done or the page index has been passed
      if (pageDone && pageSteps.length > 0) completedPages++;
      else if (livePageIndex !== null && pi < livePageIndex) completedPages++;
    });

    // Determine lifecycle phase (using injected constant map)
    var status = task.status || 'ready';
    var phase = LIFECYCLE_PHASES[status] || 'ready';

    // Compute progress percentage
    var progressPct = 0;
    if (phase === 'completed') progressPct = 100;
    else if (pages.length > 0) progressPct = Math.round((completedPages / pages.length) * 100);
    else if (totalSteps > 0) progressPct = Math.round((completedSteps / totalSteps) * 100);

    // Build related tasks (same category or similar title)
    var related = [];
    var category = task.category || '';
    ranked.forEach(function(r) {
      if (r.id === task.id) return;
      if (related.length >= 3) return;
      var catMatch = category && r.category === category;
      var titleWords = task.title ? task.title.toLowerCase().split(' ').slice(0, 3).join(' ') : '';
      var titleMatch = titleWords && r.title && r.title.toLowerCase().indexOf(titleWords) >= 0;
      if (catMatch || titleMatch) {
        related.push({ id: r.id, title: r.title, severity: r.severity, status: r.status || 'ready' });
      }
    });

    return {
      schemaVersion: SHARE_SCHEMA_VER,
      type: SHARE_CTX_TYPE,
      exportedAt: new Date().toISOString(),

      // ── 1. Identity & ranking ──────────────────────────────────
      task: {
        id: task.id,
        title: task.title,
        rank: task.rank || (ranked.indexOf(task) + 1),
        totalTasks: ranked.length,
        category: task.category || null,
        dataSource: task.dataSource,
        type: task.type || 'insight',
      },

      // ── 2. Diagnostic: why this exists ─────────────────────────
      diagnostic: {
        severity: task.severity,
        why: task.why || '',
        evidence: task.evidence || '',
        confidence: task.confidence || '',
        confidenceLabel: task.confidenceLabel || '',
        confidenceScore: task.confidenceScore || null,
        keywordIntent: task.keywordIntent || null,
        businessValueScore: task.businessValueScore || null,
      },

      // ── 3. Lifecycle state ─────────────────────────────────────
      lifecycle: {
        phase: phase,
        progress: {
          percent: progressPct,
          pagesTotal: pages.length,
          pagesCompleted: completedPages,
          currentPageIndex: livePageIndex,
          stepsTotal: totalSteps,
          stepsCompleted: completedSteps,
        },
      },

      // ── 4. Scope: what needs to change ─────────────────────────
      scope: {
        effort: task.effort || null,
        effortTime: task.effortTime || '',
        pageCount: task.pageCount || 0,
        estimatedImpact: task.estimatedImpact || null,
        totalProjectedClicks: task.totalProjectedClicks || 0,
        pages: pages.map(function(pd, pi) {
          var pageStepStates = {};
          (pd.whatToDo || []).forEach(function(_, si) {
            var key = task.id + '::' + pi + '::' + si;
            pageStepStates[si] = !!liveStepStates[key];
          });
          return {
            url: pd.url || pd.path || '',
            path: pd.path || (pd.url || '').replace(/^https?:\\/\\/[^/]+/, '') || '',
            problem: pd.problem || '',
            position: pd.position || null,
            impressions: pd.impressions || 0,
            clicks: pd.clicks || 0,
            ctr: pd.ctr || null,
            ctrBenchmark: pd.ctrBenchmark || null,
            projectedClicks: pd.projectedClicks || 0,
            keywords: (pd.keywords || []).slice(0, 15).map(function(kw) {
              if (typeof kw === 'string') return { query: kw };
              return {
                query: kw.query || '',
                position: kw.position || null,
                impressions: kw.impressions || 0,
                clicks: kw.clicks || 0,
                ctr: kw.ctr || null,
              };
            }),
            steps: (pd.whatToDo || []).map(function(step, si) {
              return {
                index: si + 1,
                instruction: step,
                completed: !!pageStepStates[si],
              };
            }),
            currentTitle: pd.currentTitle || null,
            suggestedTitle: pd.suggestedTitle || null,
            currentDescription: pd.currentDescription || null,
            suggestedDescription: pd.suggestedDescription || null,
          };
        }),
      },

      // ── 5. High-level actions (insight-level steps) ────────────
      actions: (task.actions || []).map(function(a, i) {
        var text = typeof a === 'string' ? a : a.text || a.description || '';
        return { index: i + 1, instruction: text };
      }),

      // ── 6. Outcome: definition of done + projected impact ──────
      outcome: {
        whatDoneLooksLike: task.whatDoneLooksLike || '',
        projectedOutcome: task.projectedOutcome || '',
        expectedOutcome: task.expectedOutcome || '',
        reversibility: task.reversibility || '',
        requiresConfirmation: task.requiresConfirmation || false,
        projectedImpact: task.projectedImpact ? {
          metric: task.projectedImpact.metric || 'clicks',
          currentValue: task.projectedImpact.currentValue || null,
          projectedValue: task.projectedImpact.projectedValue || null,
          confidence: task.projectedImpact.confidence || null,
        } : null,
      },

      // ── 7. Related tasks (for pattern context) ─────────────────
      relatedTasks: related,
    };
  }

  /**
   * Enrich task context with server-side lifecycle/impact data.
   * Returns enhanced context or original if fetch fails.
   */
  async function enrichWithLifecycleData(context) {
    try {
      var resp = await fetch('/dashboard/actions/lifecycle/' + encodeURIComponent(context.task.id));
      if (!resp.ok) return context;
      var data = await resp.json();
      if (!data.success) return context;

      // Merge lifecycle timeline
      if (data.lifecycle) {
        var lc = data.lifecycle;
        context.lifecycle.generatedAt = lc.generatedAt || lc.createdAt || null;
        context.lifecycle.viewedAt = lc.viewedAt || null;
        context.lifecycle.startedAt = lc.actionedAt || lc.actedAt || null;
        context.lifecycle.completedAt = lc.completedAt || null;
        context.lifecycle.dismissedAt = lc.dismissedAt || null;
        context.lifecycle.progressNotes = (lc.progressNotes || []).map(function(n) {
          return { timestamp: n.timestamp || n.addedAt, note: n.note || n.text || '' };
        });
      }

      // Merge impact measurement data
      if (data.impact) {
        context.impact = {
          baselineCapturedAt: data.impact.baselineCapturedAt || null,
          measurements: (data.impact.measurements || []).map(function(m) {
            return {
              measuredAt: m.measuredAt || m.timestamp,
              daysAfter: m.daysAfter || null,
              metrics: m.metrics || {},
              verdict: m.verdict || null,
            };
          }),
          summary: data.impact.summary || null,
        };
      }

      return context;
    } catch(e) {
      return context; // fail-open
    }
  }

  window.shareTask = async function(taskId, format, channel) {
    var task = ranked.find(function(p) { return p.id === taskId; });
    if (!task) return window.showToast(SHARE_STRINGS.taskNotFound);

    var context = buildTaskContext(task);

    // Direct JSON download
    if (format === 'json' && channel === 'download') {
      window.showToast(SHARE_STRINGS.gathering);
      context = await enrichWithLifecycleData(context);
      var blob = new Blob([JSON.stringify(context, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = (task.title || 'task').replace(/[^a-z0-9]/gi, '-').substring(0, 40) + '.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      window.showToast(SHARE_STRINGS.downloadStarted);
      return;
    }

    // Direct JSON copy (e.g. from action nav)
    if (format === 'json') {
      window.showToast(SHARE_STRINGS.gathering);
      context = await enrichWithLifecycleData(context);
      try {
        await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
        window.showToast(SHARE_STRINGS.contextCopied);
      } catch(e) {
        window.showToast(SHARE_STRINGS.copyFailed);
      }
      return;
    }

    // If a specific channel is provided, handle it directly (called from menu)
    if (channel) {
      return await _executeShareChannel(taskId, task, channel);
    }

    // Show share menu popover (default — user clicked the share button)
    _showShareMenu(taskId, task);
  };

  // ── Share Menu Popover ──────────────────────────────────────
  window.closeShareMenu = function() {
    var popover = document.getElementById('share-menu-popover');
    if (popover && popover.parentNode) {
      popover.parentNode.removeChild(popover);
    }
  };

  window.shareTaskAndClose = function(taskId, format, channel) {
    window.shareTask(taskId, format || null, channel || null);
    window.closeShareMenu();
  };

  function _showShareMenu(taskId, task) {
    // Remove any existing menu
    var existing = document.getElementById('share-menu-popover');
    if (existing) { existing.remove(); return; }

    var overlay = document.createElement('div');
    overlay.id = 'share-menu-popover';
    overlay.className = 'share-menu-overlay';
    overlay.innerHTML =
      '<div class="share-menu">' +
        '<div class="share-menu-header">' +
          '<span class="share-menu-title">' + CHANNEL_STRINGS.menuTitle + '</span>' +
          '<button class="share-menu-close" data-action="closeShareMenu" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div class="share-menu-task-preview">' +
          '<span class="share-menu-task-name">' + window.escH(task.title.length > 50 ? task.title.substring(0, 47) + '...' : task.title) + '</span>' +
        '</div>' +
        '<div class="share-menu-channels">' +
          '<button class="share-channel-btn" data-action="callFn" data-fn="shareTaskAndClose" data-arg1="' + window.escH(taskId) + '" data-arg2="" data-arg3="clipboard">' +
            '<span class="share-channel-icon">🔗</span>' +
            '<span class="share-channel-label">' + CHANNEL_STRINGS.copyLink + '</span>' +
          '</button>' +
          '<button class="share-channel-btn" data-action="callFn" data-fn="_showEmailInput" data-arg1="' + window.escH(taskId) + '">' +
            '<span class="share-channel-icon">✉️</span>' +
            '<span class="share-channel-label">' + CHANNEL_STRINGS.email + '</span>' +
          '</button>' +
          '<button class="share-channel-btn" data-action="callFn" data-fn="shareTaskAndClose" data-arg1="' + window.escH(taskId) + '" data-arg2="" data-arg3="whatsapp">' +
            '<span class="share-channel-icon">💬</span>' +
            '<span class="share-channel-label">' + CHANNEL_STRINGS.whatsapp + '</span>' +
          '</button>' +
          '<button class="share-channel-btn" data-action="callFn" data-fn="shareTaskAndClose" data-arg1="' + window.escH(taskId) + '" data-arg2="" data-arg3="slack">' +
            '<span class="share-channel-icon">📋</span>' +
            '<span class="share-channel-label">' + CHANNEL_STRINGS.slack + '</span>' +
          '</button>' +
          '<button class="share-channel-btn" data-action="callFn" data-fn="shareTaskAndClose" data-arg1="' + window.escH(taskId) + '" data-arg2="json" data-arg3="download">' +
            '<span class="share-channel-icon">⬇️</span>' +
            '<span class="share-channel-label">' + CHANNEL_STRINGS.download + '</span>' +
          '</button>' +
        '</div>' +
        '<div class="share-menu-email-input" id="share-email-input" style="display:none;">' +
          '<input type="email" id="share-email-address" class="share-email-field" placeholder="' + CHANNEL_STRINGS.emailPlaceholder + '" />' +
          '<button class="share-email-send" id="share-email-send-btn" data-action="_sendShareEmail">' + CHANNEL_STRINGS.sendEmail + '</button>' +
        '</div>' +
      '</div>';

    overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    requestAnimationFrame(function() { overlay.classList.add('share-menu-visible'); });
  }
  window._showShareMenu = _showShareMenu;

  // Show inline email input within the share menu
  window._showEmailInput = function(taskId) {
    var emailSection = document.getElementById('share-email-input');
    if (emailSection) {
      emailSection.style.display = emailSection.style.display === 'none' ? 'flex' : 'none';
      if (emailSection.style.display === 'flex') {
        var input = document.getElementById('share-email-address');
        if (input) { input.focus(); input.dataset.taskId = taskId; }
      }
    }
  };

  // Send share link via email (server-side)
  window._sendShareEmail = async function() {
    var input = document.getElementById('share-email-address');
    var btn = document.getElementById('share-email-send-btn');
    if (!input || !input.value || !input.value.includes('@')) return;
    var email = input.value.trim();
    var taskId = input.dataset.taskId;
    btn.disabled = true; btn.textContent = '…';
    try {
      await _executeShareChannel(taskId, ranked.find(function(p) { return p.id === taskId; }), 'email', email);
    } finally {
      btn.disabled = false; btn.textContent = CHANNEL_STRINGS.sendEmail;
    }
  };

  // ── Channel Execution ──────────────────────────────────────
  async function _executeShareChannel(taskId, task, channel, emailAddress) {
    // First create the share link if we don't have one cached
    var shareUrl;
    try {
      var resp = await fetch(SHARE_API_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scopes: ['action:' + taskId],
          role: SHARE_DEFAULT_ROLE,
          label: (task ? task.title : '').substring(0, 60),
          expirySec: SHARE_DEFAULT_EXPIRY,
        }),
      });
      var data = await resp.json();
      if (data.ok && data.data && data.data.url) {
        shareUrl = data.data.url;
      } else {
        window.showToast(data.error || SHARE_STRINGS.couldNotCreate);
        return;
      }
    } catch(e) {
      window.showToast(SHARE_STRINGS.createFailed);
      return;
    }

    var title = task ? task.title : 'SEO Task';
    var shareText = title + '\\n\\n' + shareUrl;

    switch (channel) {
      case 'clipboard':
        try {
          await navigator.clipboard.writeText(shareUrl);
          window.showToast(SHARE_STRINGS.linkCopied);
        } catch(e) {
          window.showToast(SHARE_STRINGS.copyFailed);
        }
        break;

      case 'email':
        if (emailAddress) {
          // Server-side email via our notification infrastructure
          try {
            var emailResp = await fetch('/api/share-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ to: emailAddress, shareUrl: shareUrl, taskTitle: title, taskId: taskId }),
            });
            var emailData = await emailResp.json();
            if (emailData.ok) {
              window.showToast(SHARE_STRINGS.emailSent);
              var popover = document.getElementById('share-menu-popover');
              if (popover) popover.remove();
            } else {
              // Fallback: copy link and tell user
              await navigator.clipboard.writeText(shareUrl).catch(function(){});
              window.showToast(SHARE_STRINGS.emailFailed);
            }
          } catch(e) {
            await navigator.clipboard.writeText(shareUrl).catch(function(){});
            window.showToast(SHARE_STRINGS.emailFailed);
          }
        } else {
          // Fallback: mailto link
          var subject = encodeURIComponent(CHANNEL_STRINGS.emailSubject.replace('{title}', title));
          var body = encodeURIComponent(title + '\\n\\nView the task here:\\n' + shareUrl);
          window.open('mailto:?subject=' + subject + '&body=' + body);
          window.showToast(SHARE_STRINGS.linkCopied);
        }
        break;

      case 'whatsapp':
        var waText = encodeURIComponent(shareText);
        window.open('https://wa.me/?text=' + waText, '_blank');
        break;

      case 'slack':
        // Copy as Slack-formatted message, then user can paste in Slack
        var slackMsg = '*' + title + '*\\n' + shareUrl;
        try {
          await navigator.clipboard.writeText(slackMsg);
          window.showToast('Copied for Slack — paste in your channel');
        } catch(e) {
          window.showToast(SHARE_STRINGS.copyFailed);
        }
        break;
    }
  }
`;
}
