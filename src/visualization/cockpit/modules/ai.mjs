/**
 * Cockpit AI Module
 * Chat, content rewrites, and forecast generation
 */

export function getAICode() {
  return `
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
`;
}
