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
`;
}
