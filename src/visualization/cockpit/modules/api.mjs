/**
 * API Helpers Module - With retry, error feedback, and save indicator
 */

export function getAPICode() {
  return `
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

  function callAPI(method, path, body, callback, triggerOverride) {
    var attempts = 0;
    var maxRetries = 2;
    var triggerBtn = triggerOverride
      || (typeof event !== 'undefined' && event && event.target && event.target.closest
        ? event.target.closest('button')
        : null)
      || document.activeElement;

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
        // Handle 402 payment required — show upgrade nudge instead of retrying
        if (r.status === 402 && window.__upgradeNudge) {
          window.__upgradeNudge.handleUpgradeRequired(r, 'This action');
          showSaveStatus('failed');
          restoreButton();
          if (callback) callback(false, null);
          return;
        }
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
    // /my uses user-scoped OAuth data and must refresh through the user data API,
    // not the admin /dashboard refresh pipeline.
    if (window.location && window.location.pathname && window.location.pathname.startsWith('/my')) {
      var myBtn = document.getElementById('refresh-btn') || event?.target?.closest?.('.icon-btn') || document.querySelector('button[onclick*="triggerRefresh"]');
      var myLabelEl = myBtn ? myBtn.querySelector('.btn-label') : null;
      var myOriginalLabel = myLabelEl ? myLabelEl.textContent : null;

      if (myBtn) {
        myBtn.disabled = true;
        myBtn.classList.add('refreshing');
        if (myLabelEl) myLabelEl.textContent = 'Refreshing…';
      }

      function navigateToMyRefreshUrl() {
        try {
          var current = new URL(window.location.href);
          current.searchParams.set('refresh', '1');
          current.searchParams.set('_loading', '1');
          current.searchParams.set('_r', String(Date.now()));
          window.location.href = current.toString();
        } catch (_) {
          location.reload();
        }
      }

      window.showToast('Refreshing your Search Console data…');

      fetch('/api/my/cockpit-data?refresh=1', { method: 'GET', credentials: 'same-origin' })
        .then(function(r) {
          var refreshingHeader = r.headers && r.headers.get ? r.headers.get('X-Refreshing') : null;
          return r.json().then(function(body) {
            return { ok: r.ok, status: r.status, body: body, refreshingHeader: refreshingHeader };
          }).catch(function() {
            return { ok: r.ok, status: r.status, body: {}, refreshingHeader: refreshingHeader };
          });
        })
        .then(function(resp) {
          if (!resp.ok && resp.status !== 202) {
            throw new Error(resp.body?.error || ('HTTP ' + resp.status));
          }

          if (resp.status === 202 || resp.body?.pending) {
            window.showToast('Refresh started. Data extraction is in progress…');
            setTimeout(navigateToMyRefreshUrl, 2000);
            return;
          }

          // SWR: server served cached + kicked a background refresh. Tell the
          // user so the lack of instant change isn’t confusing.
          var backgroundRefreshing = resp.refreshingHeader === '1' || (resp.body && resp.body.meta && resp.body.meta.refreshing);
          if (myLabelEl) myLabelEl.textContent = backgroundRefreshing ? 'Refreshing…' : 'Updated just now';
          if (myBtn) myBtn.classList.remove('refreshing');
          if (myBtn) myBtn.classList.add('refresh-done');
          window.showToast(backgroundRefreshing
            ? 'Showing the latest cached view — fresh data landing shortly…'
            : '✓ Data refreshed! Applying latest pipeline…');
          setTimeout(navigateToMyRefreshUrl, backgroundRefreshing ? 1500 : 700);
        })
        .catch(function(err) {
          window.showToast('⚠️ Refresh failed: ' + err.message);
          if (myBtn) {
            myBtn.disabled = false;
            myBtn.classList.remove('refreshing');
            if (myLabelEl) myLabelEl.textContent = myOriginalLabel || 'Refresh';
          }
        });

      return;
    }

    var btn = document.getElementById('refresh-btn') || event?.target?.closest?.('.icon-btn') || document.querySelector('button[onclick*="triggerRefresh"]');
    var labelEl = btn ? btn.querySelector('.btn-label') : null;
    var originalLabel = labelEl ? labelEl.textContent : null;
    var startTime = Date.now();

    if (btn) {
      btn.disabled = true;
      btn.classList.add('refreshing');
      if (labelEl) labelEl.textContent = 'Refreshing…';
    }

    fetch('/dashboard/trigger-refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
      .then(function(r) { return r.json(); })
      .then(function(result) {
        if (result.success) {
          var elapsed = Math.round((Date.now() - startTime) / 1000);
          var timeStr = elapsed < 2 ? 'just now' : elapsed + 's';
          if (labelEl) labelEl.textContent = 'Updated ' + timeStr;
          if (btn) btn.classList.remove('refreshing');
          if (btn) btn.classList.add('refresh-done');
          if (result.analysisUpdating) {
            window.showToast('✓ Data refreshed! Enrichments updating…');
            var pollCount = 0;
            var pollMax = 20;
            var pollInterval = setInterval(function() {
              pollCount++;
              fetch('/dashboard/enrichment-status').then(function(r) { return r.json(); }).then(function(s) {
                if (s.complete || pollCount >= pollMax) {
                  clearInterval(pollInterval);
                  window.showToast('✓ All sections updated. Reloading…');
                  setTimeout(function() { location.reload(); }, 1500);
                } else if (labelEl) {
                  labelEl.textContent = 'Enriching… ' + (s.completedSteps || 0) + '/' + (s.totalSteps || '?');
                }
              }).catch(function() {
                if (pollCount >= pollMax) {
                  clearInterval(pollInterval);
                  setTimeout(function() { location.reload(); }, 1000);
                }
              });
            }, 5000);
          } else {
            window.showToast('✓ Data refreshed! Reloading…');
            setTimeout(function() { location.reload(); }, 2000);
          }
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

  window.requestInsightAutoFix = function(encodedInsight, clickEvent) {
    var triggerBtn = clickEvent && clickEvent.target && clickEvent.target.closest
      ? clickEvent.target.closest('button')
      : null;
    if (clickEvent && clickEvent.preventDefault) clickEvent.preventDefault();
    if (clickEvent && clickEvent.stopPropagation) clickEvent.stopPropagation();

    if (!(D.authContext && D.authContext.isAuthenticated)) {
      window.showToast('Sign in on /my to generate and copy fixes.', 'warning');
      return;
    }

    var insight = null;
    try {
      insight = JSON.parse(decodeURIComponent(encodedInsight || ''));
    } catch (err) {
      window.showToast('⚠️ Could not parse insight payload', 'warning');
      return;
    }

    if (!insight || !insight.agentAction) {
      window.showToast('⚠️ No auto-fix action is available for this insight', 'warning');
      return;
    }

    callAPI('POST', '/api/actions/auto-fixes', { insights: [insight] }, function(ok, data) {
      if (!ok) return;
      var fixes = Array.isArray(data && data.fixes) ? data.fixes : [];
      if (!fixes.length) {
        window.showToast('No generated fix was returned for this insight', 'warning');
        return;
      }
      var first = fixes[0] || {};
      if (window.openGeneratedFixModal) {
        window.openGeneratedFixModal(insight.title || 'Generated Fix', first.fix || first);
      } else {
        window.showToast('✓ Generated fix is ready', 'success');
      }
    }, triggerBtn);
  };
`;
}
