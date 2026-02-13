/**
 * AI View Component — Chat, rewrites, forecasts
 */

import { esc } from '../utils/escaping.mjs';

function rwStr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && v.text) return v.text;
  if (typeof v === 'object' && v.content) return v.content;
  return String(v);
}

export function buildAIView(d) {
  const { aiEngineStatus, contentRewrites, aiForecasts, aiSummary } = d;

  if (!aiEngineStatus?.available) {
    return `<!-- ═══════ AI VIEW ═══════ -->
<main class="view view-ai" id="view-ai" role="tabpanel" aria-labelledby="tab-ai" aria-hidden="true">
  <section class="ai-header-section">
    <div class="ai-header-card">
      <div class="ai-header-icon">⬡</div>
      <div class="ai-header-info">
        <h2>AI Engine</h2>
        <p class="help-text">AI Engine is offline — content analysis and chat are unavailable</p>
      </div>
      <span class="ai-live-dot ai-offline"></span>
    </div>
  </section>
</main>`;
  }

  // Build capabilities chip list
  const capabilitiesHtml = aiEngineStatus?.capabilities?.length ? `<div class="ai-capabilities">
      ${aiEngineStatus.capabilities.map(c => {
        const capName = typeof c === 'string' ? c : c.name || c.id || 'unknown';
        return `<span class="ai-cap-chip">${esc(capName)}</span>`;
      }).join('')}
    </div>` : '';

  // Build content rewrites
  const rewritesHtml = contentRewrites?.rewrites?.length ? contentRewrites.rewrites.map(rw => {
    const path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
    const titleStr = rwStr(rw.title);
    const descStr = rwStr(rw.description);
    const confPct = rw.confidence ? Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100) : 0;
    
    let html = `<div class="ai-rewrite-card-full">
      <div class="ai-rw-url-full">${rw.url ? `<a href="${esc(rw.url)}" target="_blank" rel="noopener">${esc(path)}</a>` : esc(path)}</div>`;
    
    if (titleStr) {
      html += `<div class="ai-rw-field">
        <span class="ai-rw-label">Title</span>
        <div class="ai-rw-before">${esc(rwStr(rw.originalTitle) || rwStr(rw.currentTitle) || '—')}</div>
        <div class="ai-rw-after">${esc(titleStr)} <button class="copy-btn" onclick="copySibling(this)">📋</button></div>
      </div>`;
    }
    
    if (descStr) {
      html += `<div class="ai-rw-field">
        <span class="ai-rw-label">Description</span>
        <div class="ai-rw-before">${esc(rwStr(rw.originalDescription) || rwStr(rw.currentDescription) || '—')}</div>
        <div class="ai-rw-after">${esc(descStr)} <button class="copy-btn" onclick="copySibling(this)">📋</button></div>
      </div>`;
    }
    
    if (rw.reasoning) {
      html += `<div class="ai-rw-reasoning"><strong>AI Reasoning:</strong> ${esc(rwStr(rw.reasoning))}</div>`;
    }
    
    if (confPct > 0) {
      html += `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${confPct}%"></span> ${confPct}% confidence</div>`;
    }
    
    html += `</div>`;
    return html;
  }).join('') : '<div class="empty-state-card"><span class="empty-icon">⬡</span><p>No content rewrites yet.</p><p class="help-text">Click "Generate New Rewrites" to have the AI Engine optimize your page titles and descriptions.</p></div>';

  // Build forecasts
  const forecastsHtml = aiForecasts?.predictions?.length ? (() => {
    let html = '';
    
    if (aiForecasts.overallOutlook) {
      html += `<div class="ai-fc-outlook">
        <span class="ai-fc-outlook-icon">⬡</span>
        <p>${esc(aiForecasts.overallOutlook)}</p>
      </div>`;
    }
    
    html += `<div class="ai-forecast-grid">`;
    html += aiForecasts.predictions.slice(0, 6).map(f => {
      const pct = f.changePercent || 0;
      const isGood = f.invertSentiment ? pct <= 0 : pct >= 0;
      const changeClass = isGood ? 'positive' : 'negative';
      const suffix = f.displaySuffix || '';
      const fmtVal = (v) => v != null ? v.toLocaleString() + suffix : '—';
      const confPct = f.confidence ? Math.round((f.confidence > 1 ? f.confidence : f.confidence * 100)) : 0;
      
      let fHtml = `<div class="ai-forecast-card">
        <div class="ai-fc-metric">${esc(f.metric || f.keyword || 'Traffic')}</div>
        <div class="ai-fc-values">
          <span class="ai-fc-current">${fmtVal(f.currentValue)}</span>
          <span class="ai-fc-arrow">→</span>
          <span class="ai-fc-predicted">${fmtVal(f.predictedValue)}</span>
        </div>
        <div class="ai-fc-change ${changeClass}">
          ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% predicted${f.invertSentiment && pct > 0 ? ' ⚠' : ''}
        </div>`;
      
      if (confPct > 0) {
        fHtml += `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${confPct}%"></span> ${confPct}% confidence</div>`;
      }
      
      if (f.reasoning) {
        fHtml += `<div class="ai-fc-reasoning">${esc(f.reasoning)}</div>`;
      }
      
      fHtml += `</div>`;
      return fHtml;
    }).join('');
    html += `</div>`;
    
    if (aiForecasts.risks?.length || aiForecasts.opportunities?.length) {
      html += `<div class="ai-fc-signals">`;
      
      if (aiForecasts.risks?.length) {
        html += `<div class="ai-fc-signal-group">
          <h4 class="ai-fc-signal-heading ai-fc-risks-heading">⚠ Risks</h4>
          <ul class="ai-fc-signal-list">${aiForecasts.risks.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>`;
      }
      
      if (aiForecasts.opportunities?.length) {
        html += `<div class="ai-fc-signal-group">
          <h4 class="ai-fc-signal-heading ai-fc-opps-heading">✦ Opportunities</h4>
          <ul class="ai-fc-signal-list">${aiForecasts.opportunities.map(o => `<li>${esc(o)}</li>`).join('')}</ul>
        </div>`;
      }
      
      html += `</div>`;
    }
    
    if (aiForecasts.summary) {
      html += `<div class="ai-forecast-summary"><strong>Summary:</strong> ${esc(aiForecasts.summary)}</div>`;
    }
    
    return html;
  })() : '<div class="empty-state-card"><span class="empty-icon">📊</span><p>No AI forecasts available yet.</p><p class="help-text">Click "🔮 Generate Forecasts" to have the AI Engine predict your traffic trends.</p></div>';

  return `<!-- ═══════ AI VIEW ═══════ -->
<main class="view view-ai" id="view-ai" role="tabpanel" aria-labelledby="tab-ai" aria-hidden="true">

  <!-- AI Engine Status -->
  <section class="ai-header-section">
    <div class="ai-header-card">
      <div class="ai-header-icon">⬡</div>
      <div class="ai-header-info">
        <h2>AI Engine</h2>
        <p class="help-text" id="ai-status-text">Connected via ${esc(aiEngineStatus.connectionMethod || 'http')} · ${(aiEngineStatus.capabilities || []).length} capabilities active</p>
      </div>
      <span class="ai-live-dot ai-online"></span>
    </div>
    ${capabilitiesHtml}
  </section>


  <!-- AI Chat -->
  <section class="ai-chat-section">
    <h3 class="subsection-heading">Ask AI About Your Site</h3>
    <p class="section-desc">Chat with the AI Engine about your search visibility, content strategy, or specific SEO questions. It has full context of your analytics data.</p>
    <div class="ai-chat-container" id="ai-chat-container">
      <div class="ai-chat-messages" id="ai-chat-messages">
        <div class="ai-chat-msg ai-msg-system">
          <span class="ai-msg-icon">⬡</span>
          <div class="ai-msg-body">Hi! I'm your AI SEO assistant. I have context on your site's analytics — ask me anything about your search visibility, content strategy, or technical SEO.</div>
        </div>
      </div>
      <div class="ai-chat-input-area">
        <input type="text" class="ai-chat-input" id="ai-chat-input" placeholder="Ask about your site's SEO..." onkeydown="if(event.key==='Enter')sendAIChat()">
        <button class="ai-chat-send" onclick="sendAIChat()" ${!aiEngineStatus?.available ? 'disabled' : ''}>Send</button>
      </div>
      <div class="ai-chat-suggestions">
        <button class="ai-suggest-chip" onclick="askAISuggestion('What are my biggest SEO opportunities right now?')">Biggest opportunities</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('Which pages should I optimize first for better rankings?')">Pages to optimize</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('What content strategy would improve my click-through rate?')">Improve CTR</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('Are there any technical SEO issues I should address?')">Technical issues</button>
      </div>
    </div>
  </section>

  <!-- AI Content Rewrites (full list) -->
  <section class="ai-rewrites-full-section">
    <h3 class="subsection-heading">Content Rewrites <span class="ai-badge">⬡ AI Engine</span></h3>
    <p class="section-desc">AI-generated title and description rewrites based on search intent analysis and keyword data.</p>
    <div class="ai-rewrites-controls">
      <button class="btn-small" onclick="generateContentRewrites()" ${!aiEngineStatus?.available ? 'disabled' : ''}>
        🔄 Generate New Rewrites
      </button>
      <button class="btn-small" onclick="loadContentRewrites()">
        📥 Refresh Rewrites
      </button>
    </div>
    <div class="ai-rewrites-list" id="ai-rewrites-list">
      ${rewritesHtml}
    </div>
  </section>

  <!-- AI Forecasts -->
  <section class="ai-forecast-section">
    <h3 class="subsection-heading">AI Traffic Forecasts <span class="ai-badge">⬡ Predictive</span></h3>
    <p class="section-desc">AI-powered predictions for your search traffic based on current trends, seasonality, and optimization potential.</p>
    <div class="ai-forecast-controls">
      <button class="btn-small" onclick="generateForecasts()" ${!aiEngineStatus?.available ? 'disabled' : ''}>
        🔮 Generate Forecasts
      </button>
      <button class="btn-small" onclick="loadForecasts()">
        📥 Refresh Forecasts
      </button>
    </div>
    <div class="ai-forecast-container" id="ai-forecast-container">
      ${forecastsHtml}
    </div>
  </section>

</main>`;
}
