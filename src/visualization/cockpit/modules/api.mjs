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
`;
}
