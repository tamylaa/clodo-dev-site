/**
 * Dashboard AI Assets — CSS and JS for the AI Engine section
 *
 * Kept separate from the main dashboard-assets.mjs to maintain
 * clean separation between core analytics dashboard and the
 * pluggable AI Engine capabilities.
 */

// ══════════════════════════════════════════════════════════════════
// CSS — AI Engine section styles
// ══════════════════════════════════════════════════════════════════

export function getAIDashboardCSS() {
  return `.ai-status-bar{padding:.75rem 1rem;border-radius:8px;font-size:.85rem;margin-bottom:1rem;display:flex;align-items:center;gap:.5rem}.ai-status-checking{background:#fefce8;color:#a16207;border:1px solid #fde68a}.ai-status-online{background:#f0fdf4;color:#15803d;border:1px solid #bbf7d0}.ai-status-offline{background:#fef2f2;color:#dc2626;border:1px solid #fecaca}.ai-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:.75rem;margin-bottom:1.25rem}.ai-cap-btn{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:1rem;cursor:pointer;text-align:left;transition:all .2s;display:flex;flex-direction:column;gap:4px}.ai-cap-btn:hover:not(:disabled){border-color:var(--accent);box-shadow:0 4px 12px rgba(59,130,246,.15);transform:translateY(-2px)}.ai-cap-btn:disabled{opacity:.5;cursor:not-allowed}.ai-cap-btn.ai-cap-loading{opacity:.7;pointer-events:none}.ai-cap-icon{font-size:1.5rem}.ai-cap-name{font-weight:700;font-size:.9rem;color:var(--text)}.ai-cap-desc{font-size:.75rem;color:var(--text-light);line-height:1.3}.ai-chat-box{background:#f8fafc;border:1px solid var(--border);border-radius:10px;padding:1rem;margin-bottom:1rem}.ai-chat-label{font-weight:700;font-size:.9rem;margin-bottom:.75rem}.ai-chat-messages{min-height:60px;max-height:300px;overflow-y:auto;margin-bottom:.75rem;font-size:.9rem}.ai-chat-placeholder{color:var(--text-light);font-style:italic;font-size:.85rem}.ai-chat-msg{padding:.5rem .75rem;margin-bottom:.5rem;border-radius:8px;line-height:1.6;word-break:break-word}.ai-chat-msg-user{background:#dbeafe;color:#1e3a5f;margin-left:20%;text-align:right}.ai-chat-msg-ai{background:#fff;border:1px solid var(--border);margin-right:10%}.ai-chat-input-row{display:flex;gap:.5rem}.ai-chat-input{flex:1;padding:.5rem .75rem;border:1px solid var(--border);border-radius:8px;font-size:.9rem;outline:none}.ai-chat-input:focus{border-color:var(--accent)}.ai-chat-send{padding:.5rem 1.25rem;background:var(--accent);color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer;transition:background .2s}.ai-chat-send:hover:not(:disabled){background:#2563eb}.ai-chat-send:disabled{opacity:.5;cursor:not-allowed}.ai-result-panel{background:var(--card);border:1px solid var(--accent);border-radius:10px;overflow:hidden;margin-top:1rem}.ai-result-header{display:flex;justify-content:space-between;align-items:center;padding:.75rem 1rem;background:linear-gradient(135deg,#3b82f6,#8b5cf6);color:#fff}.ai-result-title{font-weight:700;font-size:.95rem}.ai-result-close{background:none;border:none;color:#fff;font-size:1.2rem;cursor:pointer;padding:0 4px}.ai-result-body{padding:1rem;max-height:500px;overflow-y:auto;font-size:.9rem;line-height:1.6}.ai-result-body pre{background:#f1f5f9;padding:.75rem;border-radius:6px;overflow-x:auto;font-size:.8rem;white-space:pre-wrap}.ai-result-body table{width:100%;border-collapse:collapse;margin:.75rem 0}.ai-result-body th,.ai-result-body td{padding:.4rem .75rem;border:1px solid var(--border);text-align:left;font-size:.85rem}.ai-result-body th{background:#f8fafc;font-weight:600}@media print{.ai-cap-btn,.ai-chat-box,.ai-result-panel,.ai-chat-input-row{display:none!important}.ai-status-bar{display:none!important}}`;
}

// ══════════════════════════════════════════════════════════════════
// JS — AI Engine client-side functions
// ══════════════════════════════════════════════════════════════════

export function getAIDashboardJS() {
  return `// AI Engine Dashboard Functions
var aiChatHistory = [];

function checkAIEngine() {
  fetch('/dashboard/ai-check', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var bar = document.getElementById('ai-status-bar');
      var text = document.getElementById('ai-status-text');
      if (!bar || !text) return;
      if (data.available) {
        bar.className = 'ai-status-bar ai-status-online';
        text.textContent = '\\u2705 AI Engine connected \\u2014 ' + (data.capabilities || []).length + ' capabilities available';
        document.querySelectorAll('.ai-cap-btn').forEach(function(b) { b.disabled = false; });
        var ci = document.getElementById('ai-chat-input');
        var cs = document.getElementById('ai-chat-send');
        if (ci) ci.disabled = false;
        if (cs) cs.disabled = false;
      } else {
        bar.className = 'ai-status-bar ai-status-offline';
        text.textContent = '\\u26a0\\ufe0f AI Engine not available \\u2014 ' + (data.message || 'Not configured. Deploy the ai-engine worker and set AI_ENGINE_URL.');
      }
    })
    .catch(function(e) {
      var bar = document.getElementById('ai-status-bar');
      var text = document.getElementById('ai-status-text');
      if (bar) bar.className = 'ai-status-bar ai-status-offline';
      if (text) text.textContent = '\\u26a0\\ufe0f AI Engine offline \\u2014 ' + e.message;
    });
}

async function triggerAICap(cap) {
  var btn = document.getElementById('ai-btn-' + cap);
  if (!btn) return;
  var origHTML = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add('ai-cap-loading');
  var nameEl = btn.querySelector('.ai-cap-name');
  if (nameEl) nameEl.textContent = '\\u23f3 Processing...';

  var capMap = {
    intent:   { url: '/dashboard/ai-intent',   title: '\\ud83c\\udfaf Intent Classification' },
    anomaly:  { url: '/dashboard/ai-anomaly',  title: '\\ud83d\\udd0d Anomaly Diagnosis' },
    cluster:  { url: '/dashboard/ai-cluster',  title: '\\ud83d\\udd17 Keyword Clusters' },
    rewrite:  { url: '/dashboard/ai-rewrite',  title: '\\u270d\\ufe0f Content Rewrites' },
    refine:   { url: '/dashboard/ai-refine',   title: '\\ud83d\\udc8e Refined Recommendations' },
    forecast: { url: '/dashboard/ai-forecast', title: '\\ud83d\\udcc8 Smart Forecast' }
  };
  var cfg = capMap[cap];
  if (!cfg) { btn.innerHTML = origHTML; btn.disabled = false; btn.classList.remove('ai-cap-loading'); return; }

  try {
    var resp = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    var data = await resp.json();
    btn.innerHTML = origHTML;
    btn.disabled = false;
    btn.classList.remove('ai-cap-loading');
    if (data.success) {
      showAIResult(cfg.title, data);
    } else {
      showAIResult('\\u274c Error', { _error: data.error || 'Unknown error' });
    }
  } catch (e) {
    btn.innerHTML = origHTML;
    btn.disabled = false;
    btn.classList.remove('ai-cap-loading');
    showAIResult('\\u274c Error', { _error: e.message });
  }
}

function showAIResult(title, data) {
  var panel = document.getElementById('ai-result-panel');
  var titleEl = document.getElementById('ai-result-title');
  var body = document.getElementById('ai-result-body');
  if (!panel || !body) return;
  titleEl.textContent = title;
  if (data._error) {
    body.innerHTML = '<div style="color:#dc2626;padding:.5rem">' + escHtmlJS(data._error) + '</div>';
  } else {
    body.innerHTML = formatAIResult(data);
  }
  panel.style.display = 'block';
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function formatAIResult(data) {
  var html = '';

  // Intent classifications
  if (data.classifications && data.classifications.length) {
    html += '<table><tr><th>Keyword</th><th>Intent</th><th>Confidence</th></tr>';
    data.classifications.forEach(function(c) {
      html += '<tr><td>' + escHtmlJS(c.keyword || c.query || '') + '</td>';
      html += '<td><strong>' + escHtmlJS(c.intent || c.classification || '') + '</strong></td>';
      html += '<td>' + ((c.confidence || 0) * 100).toFixed(0) + '%</td></tr>';
    });
    html += '</table>';
  }

  // Anomaly diagnoses
  if (data.diagnoses && data.diagnoses.length) {
    data.diagnoses.forEach(function(d) {
      html += '<div style="background:#fef2f2;border-left:3px solid #ef4444;padding:.75rem;margin-bottom:.75rem;border-radius:0 8px 8px 0">';
      html += '<strong>' + escHtmlJS(d.anomaly || d.metric || '') + '</strong>';
      if (d.likelyCause) html += '<div style="margin-top:.25rem">Likely cause: ' + escHtmlJS(d.likelyCause) + '</div>';
      if (d.immediateAction) html += '<div style="margin-top:.25rem;color:#15803d">\\u27a1 ' + escHtmlJS(d.immediateAction) + '</div>';
      html += '</div>';
    });
  }

  // Clusters
  if (data.clusters && data.clusters.length) {
    html += '<div style="font-weight:600;margin-bottom:.5rem">' + data.clusters.length + ' semantic clusters found</div>';
    data.clusters.forEach(function(cl, i) {
      html += '<div style="background:#f0f9ff;border:1px solid #bfdbfe;padding:.75rem;margin-bottom:.5rem;border-radius:8px">';
      html += '<strong>' + escHtmlJS(cl.label || cl.name || 'Cluster ' + (i + 1)) + '</strong>';
      if (cl.keywords) {
        html += ' (' + cl.keywords.length + ' keywords)';
        html += '<div style="margin-top:.25rem;color:var(--text-light);font-size:.85rem">';
        html += cl.keywords.slice(0, 8).map(function(k) { return escHtmlJS(typeof k === 'string' ? k : k.query || ''); }).join(', ');
        if (cl.keywords.length > 8) html += ' \\u2026';
        html += '</div>';
      }
      html += '</div>';
    });
  }

  // Content rewrites
  if (data.rewrites && data.rewrites.length) {
    data.rewrites.forEach(function(r) {
      html += '<div style="border:1px solid var(--border);padding:1rem;margin-bottom:.75rem;border-radius:8px">';
      html += '<div style="font-weight:600;color:var(--accent);margin-bottom:.5rem">' + escHtmlJS(r.url || '') + '</div>';
      if (r.title) {
        html += '<div class="before-after"><div class="before-box"><div class="ba-label">Current Title</div><div class="ba-text">' + escHtmlJS(r.title.before || '') + '</div></div>';
        html += '<div class="after-box"><div class="ba-label">Suggested Title</div><div class="ba-text">' + escHtmlJS(r.title.after || '') + '</div></div></div>';
      }
      if (r.description) {
        html += '<div class="before-after"><div class="before-box"><div class="ba-label">Current Meta</div><div class="ba-text">' + escHtmlJS(r.description.before || '') + '</div></div>';
        html += '<div class="after-box"><div class="ba-label">Suggested Meta</div><div class="ba-text">' + escHtmlJS(r.description.after || '') + '</div></div></div>';
      }
      if (r.estimatedCTRLift) html += '<div style="margin-top:.5rem"><span class="impact-estimate">Est. CTR lift: ' + escHtmlJS(r.estimatedCTRLift) + '</span></div>';
      html += '</div>';
    });
  }

  // Refined recommendations
  if (data.refined && data.refined.length) {
    data.refined.forEach(function(r) {
      html += '<div style="border-left:3px solid #8b5cf6;padding:.75rem;margin-bottom:.75rem;background:#f5f3ff;border-radius:0 8px 8px 0">';
      html += '<strong>' + escHtmlJS(r.title || '') + '</strong>';
      if (r.critique) html += '<div style="margin-top:.25rem;color:var(--text-light);font-size:.85rem">Critique: ' + escHtmlJS(r.critique) + '</div>';
      if (r.improved) html += '<div style="margin-top:.5rem">' + escHtmlJS(r.improved) + '</div>';
      html += '</div>';
    });
  }

  // Forecast
  if (data.forecast) {
    var f = data.forecast;
    html += '<div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:1rem;border-radius:8px;margin-bottom:.75rem">';
    html += '<strong>14-Day Forecast</strong>';
    if (f.interpretation) html += '<div style="margin-top:.5rem">' + escHtmlJS(f.interpretation) + '</div>';
    if (f.ranges) {
      html += '<table style="margin-top:.75rem"><tr><th>Metric</th><th>Low</th><th>Expected</th><th>High</th></tr>';
      Object.keys(f.ranges).forEach(function(k) {
        var v = f.ranges[k];
        html += '<tr><td>' + escHtmlJS(k) + '</td><td>' + (v.low || 0).toLocaleString() + '</td>';
        html += '<td><strong>' + (v.expected || 0).toLocaleString() + '</strong></td>';
        html += '<td>' + (v.high || 0).toLocaleString() + '</td></tr>';
      });
      html += '</table>';
    }
    if (f.confidence) html += '<div style="margin-top:.5rem;font-size:.85rem;color:var(--text-light)">Confidence: ' + escHtmlJS(f.confidence) + '</div>';
    html += '</div>';
  }

  // Fallback — render raw JSON if no structured content matched
  if (!html) {
    html = '<pre>' + escHtmlJS(JSON.stringify(data, null, 2)) + '</pre>';
  }
  return html;
}

async function sendAIChat() {
  var input = document.getElementById('ai-chat-input');
  var container = document.getElementById('ai-chat-messages');
  if (!input || !container) return;
  var message = input.value.trim();
  if (!message) return;

  // Clear placeholder on first message
  var ph = container.querySelector('.ai-chat-placeholder');
  if (ph) ph.remove();

  // Add user message bubble
  var userDiv = document.createElement('div');
  userDiv.className = 'ai-chat-msg ai-chat-msg-user';
  userDiv.textContent = message;
  container.appendChild(userDiv);
  input.value = '';

  // Add loading bubble
  var loadDiv = document.createElement('div');
  loadDiv.className = 'ai-chat-msg ai-chat-msg-ai';
  loadDiv.textContent = '\\u23f3 Thinking...';
  container.appendChild(loadDiv);
  container.scrollTop = container.scrollHeight;

  try {
    var resp = await fetch('/dashboard/ai-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, history: aiChatHistory })
    });
    var data = await resp.json();
    if (data.success && data.response) {
      loadDiv.innerHTML = data.response.replace(/\\n/g, '<br>');
      aiChatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: data.response });
      if (aiChatHistory.length > 10) aiChatHistory = aiChatHistory.slice(-10);
    } else {
      loadDiv.innerHTML = '<span style="color:#dc2626">' + escHtmlJS(data.error || 'No response from AI') + '</span>';
    }
  } catch (e) {
    loadDiv.innerHTML = '<span style="color:#dc2626">Error: ' + escHtmlJS(e.message) + '</span>';
  }
  container.scrollTop = container.scrollHeight;
}`;
}
