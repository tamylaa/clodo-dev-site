/**
 * AI View Component — Chat, rewrites, forecasts
 */

import { esc } from '../utils/escaping.mjs';
import { buildEmptyStateCard } from './card-library.mjs';

function rwStr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && v.text) return v.text;
  if (typeof v === 'object' && v.content) return v.content;
  return String(v);
}

/**
 * Format a timestamp as human-readable relative time ("2 hours ago")
 */
function formatTimeAgo(isoString) {
  if (!isoString) return null;
  try {
    const date = new Date(isoString);
    const now = new Date();
    const ms = now.getTime() - date.getTime();
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (seconds < 60) return 'just now';
    if (minutes < 60) return minutes + 'm ago';
    if (hours < 24) return hours + 'h ago';
    if (days < 7) return days + 'd ago';
    
    return date.toLocaleDateString();
  } catch (e) {
    return null;
  }
}

function buildAIOutlookBriefing(aiForecasts, kpis, siteStats, ranked) {
  if (!aiForecasts?.situation && !aiForecasts?.theOneThing && !aiForecasts?.overallOutlook) return '';

  return `
  <section class="ai-briefing-section">
    <div class="ai-briefing-card">
      <div class="ai-briefing-header">
        <span class="ai-briefing-icon">⬡</span>
        <h2 class="ai-briefing-title">AI Briefing</h2>
        <span class="ai-badge">Morning Analysis</span>
      </div>

      <div class="ai-briefing-content">
        <!-- SITUATION -->
        <details class="briefing-section briefing-collapsible" open>
          <summary class="briefing-section-summary">
            <h3 class="briefing-section-title">Situation</h3>
          </summary>
          <div class="briefing-section-content">
            <p class="briefing-text">${esc(aiForecasts.situation)}</p>
          </div>
        </details>

        <!-- CHANGE SINCE LAST BRIEFING -->
        ${aiForecasts.changeSinceLast ? `
        <details class="briefing-section briefing-collapsible" open>
          <summary class="briefing-section-summary">
            <h3 class="briefing-section-title">Change Since Last Briefing</h3>
          </summary>
          <div class="briefing-section-content">
            <p class="briefing-text">${esc(aiForecasts.changeSinceLast)}</p>
          </div>
        </details>
        ` : ''}

        <!-- THE ONE THING -->
        <details class="briefing-section briefing-priority briefing-collapsible" open>
          <summary class="briefing-section-summary">
            <h3 class="briefing-section-title">The One Thing</h3>
          </summary>
          <div class="briefing-section-content">
            <p class="briefing-text">${esc(aiForecasts.theOneThing || aiForecasts.overallOutlook || 'No specific recommendation available yet.')}</p>
            ${aiForecasts.taskLink ? `<a href="#" onclick="${aiForecasts.taskLink.onclick || 'return false;'}" class="briefing-task-link">${esc(aiForecasts.taskLink.text || '→ Start this task')}</a>` : ''}
          </div>
        </details>

        <!-- RISKS (collapsed) -->
        ${aiForecasts.risks?.length ? `
        <details class="briefing-risks">
          <summary class="briefing-risks-summary">
            <span class="briefing-risks-icon">⚠</span>
            <span>Risks to Monitor (${aiForecasts.risks.length})</span>
          </summary>
          <div class="briefing-risks-content">
            <ul class="briefing-risks-list">
              ${aiForecasts.risks.slice(0, 2).map(risk => `<li>${esc(risk)}</li>`).join('')}
            </ul>
          </div>
        </details>
        ` : ''}
      </div>
    </div>
  </section>`;
}

export function buildAIView(d) {
  const { aiEngineStatus, contentRewrites, aiForecasts, aiSummary, kpis, siteStats, ranked } = d;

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
        <div class="ai-rw-column">
          <span class="ai-rw-label">Current</span>
          <div class="ai-rw-before">${esc(rwStr(rw.originalTitle) || rwStr(rw.currentTitle) || '—')}</div>
        </div>
        <div class="ai-rw-column">
          <span class="ai-rw-label">Suggested</span>
          <div class="ai-rw-after">${esc(titleStr)}</div>
          <button class="copy-btn-labeled" onclick="copyText(this, '${esc(titleStr).replace(/'/g, "\\'")}')">Copy title</button>
        </div>
      </div>`;
    }
    
    if (descStr) {
      html += `<div class="ai-rw-field">
        <div class="ai-rw-column">
          <span class="ai-rw-label">Current</span>
          <div class="ai-rw-before">${esc(rwStr(rw.originalDescription) || rwStr(rw.currentDescription) || '—')}</div>
        </div>
        <div class="ai-rw-column">
          <span class="ai-rw-label">Suggested</span>
          <div class="ai-rw-after">${esc(descStr)}</div>
          <button class="copy-btn-labeled" onclick="copyText(this, '${esc(descStr).replace(/'/g, "\\'")}')">Copy description</button>
        </div>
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
  })() : `<div class="empty-state-card">
    <div class="empty-state-icon">📈</div>
    <h3 class="empty-state-heading">7-day visitor predictions with confidence ranges</h3>
    <p class="empty-state-body">AI-powered forecasts help you anticipate trends and plan content calendar adjustments.</p>
    <button class="empty-state-cta" onclick="generateTrafficForecasts()">Generate forecasts →</button>
  </div>`;

  return `<!-- ═══════ AI VIEW ═══════ -->
<main class="view view-ai" id="view-ai" role="tabpanel" aria-labelledby="tab-ai" aria-hidden="true">

  <!-- AI Briefing (compact, at very top) -->
  <!-- AI Outlook Skeleton (shown initially, replaced by content) -->
  <div id="ai-outlook-skeleton" class="skeleton-container" style="display: block;">
    <section class="ai-briefing-section">
      <div class="skeleton-card ai-briefing-skeleton">
        <div class="skeleton-header">
          <div class="skeleton-avatar small"></div>
          <div class="skeleton-title"></div>
          <div class="skeleton-badge"></div>
        </div>
        <div class="skeleton-content">
          <div class="skeleton-line"></div>
          <div class="skeleton-line medium"></div>
          <div class="skeleton-line short"></div>
        </div>
        <div class="skeleton-details">
          <div class="skeleton-line"></div>
          <div class="skeleton-line medium"></div>
        </div>
      </div>
    </section>
  </div>
  
  <!-- AI Outlook Container (hidden initially, shown after loading) -->
  <div id="ai-outlook-container" style="display: none;">
    ${buildAIOutlookBriefing(aiForecasts, kpis, siteStats, ranked)}
  </div>

  <!-- AI Chat (prominent, 50% viewport height) -->
  <section class="ai-chat-section ai-chat-primary">
    <div class="ai-chat-container" id="ai-chat-container">
      <div class="ai-chat-messages" id="ai-chat-messages">
        <!-- Proactive message will be added dynamically on tab activation -->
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
        <button class="ai-suggest-chip" onclick="askAISuggestion('What changed this week in my search performance?')">What changed this week?</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('What\\'s my single biggest lever right now for improving search visibility?')">What's my single biggest lever right now?</button>
      </div>
    </div>
  </section>

  <!-- AI Content Rewrites (below the fold) -->
  <section class="ai-rewrites-full-section">
    <h3 class="subsection-heading">Content Rewrites <span class="ai-badge">⬡ AI Engine</span></h3>
    <p class="section-desc">AI-generated title and description rewrites based on search intent analysis and keyword data.</p>
    <div class="ai-rewrites-controls">
      <button 
        class="btn-small" 
        onclick="generateContentRewrites()" 
        title="Re-runs the AI with your latest ranking and CTR data."
        ${!aiEngineStatus?.available ? 'disabled' : ''}
      >
        Generate fresh suggestions
      </button>
    </div>
    <div class="ai-rewrites-list" id="ai-rewrites-list">
      ${rewritesHtml}
    </div>
  </section>

  <!-- AI Forecasts -->
  <section class="ai-forecast-section">
    <h3 class="subsection-heading">AI Visitor Forecasts <span class="ai-badge">⬡ Predictive</span></h3>
    <p class="section-desc">AI-powered predictions for your search visitors based on current trends, seasonality, and optimization potential.</p>
    ${aiForecasts && (aiForecasts.predictions?.length || aiForecasts.overallOutlook) ? (
      `<div class="ai-forecast-meta">
        <span class="ai-forecast-sync">✓ Auto-generated daily · ${formatTimeAgo(aiForecasts.generatedAt) || 'Last updated recently'}</span>
        <button class="btn-small-ghost" onclick="loadForecasts()" title="Refresh from cache">
          📥 Refresh
        </button>
      </div>`
    ) : (
      `<div class="ai-forecast-controls">
        <button class="btn-small" onclick="loadForecasts()" title="Load cached forecasts">
          📥 Refresh Forecasts
        </button>
      </div>`
    )}
    <div class="ai-forecast-container" id="ai-forecast-container">
      ${forecastsHtml}
    </div>
  </section>

  <!-- AI Engine Status (minimal, bottom of tab) -->
  <section class="ai-status-minimal">
    <div class="ai-status-card">
      <span class="ai-status-icon">⬡</span>
      <span class="ai-status-text">AI Engine: Connected · ${(aiEngineStatus.capabilities || []).length} capabilities active</span>
      ${capabilitiesHtml}
    </div>
  </section>

</main>`;
}
