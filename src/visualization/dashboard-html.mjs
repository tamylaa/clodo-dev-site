/**
 * Dashboard HTML Template — Generates the complete HTML page structure.
 * Receives all pre-rendered sections and chart data as arguments.
 */

import { getAIDashboardCSS, getAIDashboardJS } from './dashboard-ai-assets.mjs';

/**
 * Build complete dashboard HTML with all CSS and JS inlined.
 * Cloudflare Workers have no filesystem, so everything must be embedded.
 */
export function buildDashboardHTML(d, cssString, jsString) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SEO Analytics Dashboard — Visibility Analytics</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"><\/script>
  <style>${cssString}</style>
  <style>${getAIDashboardCSS()}</style>
</head>
<body>
  <noscript>
    <div style="text-align:center;padding:2rem;font-family:Arial,sans-serif;background:#f8fafc;color:#1e293b;min-height:100vh;display:flex;flex-direction:column;justify-content:center;">
      <h1 style="color:#ef4444;margin-bottom:1rem;">⚠️ JavaScript Required</h1>
      <p style="font-size:1.1rem;margin-bottom:1rem;">This dashboard requires JavaScript to display interactive charts and analytics.</p>
      <p style="color:#64748b;">Please enable JavaScript in your browser to view the SEO Analytics Dashboard.</p>
    </div>
  </noscript>
  <div class="dashboard">
    <div class="header">
      <h1>📊 SEO Analytics Dashboard</h1>
      <div class="header-controls">
        <span class="site-info">Visibility Analytics · Last analyzed: ${d.timestamp}</span>
        <div class="header-buttons">
          <button class="admin-btn admin-btn-crawl" onclick="triggerContentCrawl()" title="Crawls your website pages to read their titles, meta descriptions, and content — needed for tailored before/after rewrite suggestions">🔍 Scan My Pages</button>
          <button class="admin-btn admin-btn-crawl" onclick="triggerAnalysis()" title="Pulls fresh data from Google Search Console, Bing, and Cloudflare, then generates new AI recommendations">🚀 Pull Fresh Data &amp; AI Recs</button>
          <button class="admin-btn admin-btn-crawl" onclick="location.reload()" title="Reload the dashboard to see updated data">↻ Refresh</button>
          <button class="admin-btn admin-btn-reset" onclick="openResetModal()" title="Delete stored analytics data">🗑️ Reset</button>
          <button class="admin-btn admin-btn-reset" onclick="toggleTheme()">🌓 Theme</button>
          <div class="export-divider"></div>
          <button class="export-btn" onclick="downloadReport()" title="Download a clean HTML report you can share with your team"><span class="export-icon">📥</span> Download</button>
          <button class="export-btn" onclick="printReport()" title="Print this report or save as PDF"><span class="export-icon">🖨️</span> Print / PDF</button>
          <button class="export-btn" onclick="shareReport()" title="Copy a shareable link to this dashboard"><span class="export-icon">🔗</span> Share</button>
          <button class="export-btn" onclick="exportJSON()" title="Export raw chart data as JSON for further analysis"><span class="export-icon">📊</span> Export Data</button>
        </div>
      </div>
    </div>

    <!-- KPI Strip -->
    <div class="kpi-grid">
      ${d.kpiStripHTML}
    </div>
    <div style="text-align:center;padding:0.25rem 0 0.5rem;font-size:0.82rem;color:var(--text-light);opacity:0.85">
      📅 <strong>${d.dataRange}</strong> · ${d.sourceBreakdown} · Updated ${d.timestamp}
    </div>

    <!-- Executive Summary -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">📋 Executive Summary</div>
      <div class="section-body">
        ${d.executiveSummaryHTML}
      </div>
    </div>

    <!-- Action Plan -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🎯 Action Plan — What To Do Next</div>
      <div class="section-body">
        <div class="action-plan-filters filter-bar">
          <button class="filter-btn active" data-filter="all" onclick="filterInsights('all')">All</button>
          <button class="filter-btn" data-filter="critical" onclick="filterInsights('critical')">🔴 Critical</button>
          <button class="filter-btn" data-filter="high" onclick="filterInsights('high')">🟡 High</button>
          <button class="filter-btn" data-filter="medium" onclick="filterInsights('medium')">🔵 Medium</button>
          <span style="border-left:1px solid var(--border);height:20px;margin:0 4px"></span>
          <button class="filter-btn" data-status="generated" onclick="filterByStatus('generated')">🆕 New</button>
          <button class="filter-btn" data-status="acted" onclick="filterByStatus('acted')">🔧 In Progress</button>
          <button class="filter-btn" data-status="completed" onclick="filterByStatus('completed')">✅ Done</button>
          <button class="filter-btn" data-status="dismissed" onclick="filterByStatus('dismissed')">⏭ Dismissed</button>
          <input type="text" class="search-input" placeholder="🔍 Search actions..." oninput="searchInsights(this.value)" />
        </div>
        <div class="action-plan" id="action-plan-list">
          ${d.actionPlanHTML}
        </div>
      </div>
    </div>

    <!-- Charts Grid -->
    <div class="grid-2">
      <!-- Keyword Opportunity Map -->
      <div class="section">
        <div class="section-title" onclick="toggleSection(this)">🎯 Keyword Opportunity Map</div>
        <div class="section-body">
          <div class="tab-bar">
            <button class="tab active" data-tab="scatter-interactive">Interactive</button>
            <button class="tab" data-tab="scatter-svg">Static</button>
          </div>
          <div class="tab-content active" id="scatter-interactive">
            <div class="chart-canvas"><canvas id="scatterChart"></canvas></div>
          </div>
          <div class="tab-content" id="scatter-svg">
            <div class="svg-container">${d.svgScatter}</div>
          </div>
        </div>
      </div>

      <!-- Recommendation Categories -->
      <div class="section">
        <div class="section-title" onclick="toggleSection(this)">📋 Recommendation Categories</div>
        <div class="section-body">
          <div class="tab-bar">
            <button class="tab active" data-tab="cat-interactive">Interactive</button>
            <button class="tab" data-tab="cat-svg">Static</button>
          </div>
          <div class="tab-content active" id="cat-interactive">
            <div class="chart-canvas"><canvas id="categoryChart"></canvas></div>
          </div>
          <div class="tab-content" id="cat-svg">
            <div class="svg-container">${d.svgCategories}</div>
          </div>
        </div>
      </div>

      <!-- Priority Breakdown -->
      <div class="section">
        <div class="section-title" onclick="toggleSection(this)">🔴 Priority Breakdown</div>
        <div class="section-body">
          <div class="tab-bar">
            <button class="tab active" data-tab="pri-interactive">Interactive</button>
            <button class="tab" data-tab="pri-svg">Static</button>
          </div>
          <div class="tab-content active" id="pri-interactive">
            <div class="chart-canvas"><canvas id="priorityChart"></canvas></div>
          </div>
          <div class="tab-content" id="pri-svg">
            <div class="svg-container">${d.svgPriorities}</div>
          </div>
        </div>
      </div>

      <!-- Recommendation Timeline -->
      <div class="section">
        <div class="section-title" onclick="toggleSection(this)">📈 Recommendation Timeline</div>
        <div class="section-body">
          <div class="svg-container">${d.svgTimeline}</div>
        </div>
      </div>
    </div>

    <!-- Geographic Performance -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🌍 Geographic Performance</div>
      <div class="section-body">
        <div class="svg-container">${d.svgGeo}</div>
        ${d.geoTableHTML}
      </div>
    </div>

    <!-- Page Health Overview -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🏥 Page Health Overview</div>
      <div class="section-body">
        ${d.svgPages}
      </div>
    </div>

    <!-- Content Audit -->
    ${d.contentAuditHTML ? `
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🔍 Content Audit — Page-Level SEO Analysis</div>
      <div class="section-body">
        ${d.contentAuditHTML}
      </div>
    </div>` : ''}

    <!-- AI Engine — Premium Capabilities -->
    <div class="section" id="ai-engine-section">
      <div class="section-title" onclick="toggleSection(this)">🤖 AI Engine — Premium Capabilities</div>
      <div class="section-body">
        <div id="ai-status-bar" class="ai-status-bar ai-status-checking">
          <span id="ai-status-text">⏳ Checking AI Engine availability...</span>
        </div>
        <div class="ai-grid">
          <button class="ai-cap-btn" onclick="triggerAICap('intent')" id="ai-btn-intent" disabled title="LLM-powered keyword intent analysis — replaces regex heuristics with real AI classification">
            <span class="ai-cap-icon">🎯</span>
            <span class="ai-cap-name">Classify Intent</span>
            <span class="ai-cap-desc">LLM keyword intent analysis</span>
          </button>
          <button class="ai-cap-btn" onclick="triggerAICap('anomaly')" id="ai-btn-anomaly" disabled title="AI root-cause analysis for metric anomalies — identifies why metrics changed">
            <span class="ai-cap-icon">🔍</span>
            <span class="ai-cap-name">Diagnose Anomalies</span>
            <span class="ai-cap-desc">Root-cause analysis for changes</span>
          </button>
          <button class="ai-cap-btn" onclick="triggerAICap('cluster')" id="ai-btn-cluster" disabled title="Semantic keyword clustering using AI embeddings — groups by meaning, not text">
            <span class="ai-cap-icon">🔗</span>
            <span class="ai-cap-name">Cluster Keywords</span>
            <span class="ai-cap-desc">Semantic grouping via embeddings</span>
          </button>
          <button class="ai-cap-btn" onclick="triggerAICap('rewrite')" id="ai-btn-rewrite" disabled title="AI-generated title, meta description, and H1 rewrites for better CTR">
            <span class="ai-cap-icon">✍️</span>
            <span class="ai-cap-name">Content Rewrites</span>
            <span class="ai-cap-desc">AI title &amp; meta suggestions</span>
          </button>
          <button class="ai-cap-btn" onclick="triggerAICap('refine')" id="ai-btn-refine" disabled title="Multi-pass AI critique and improvement of existing recommendations">
            <span class="ai-cap-icon">💎</span>
            <span class="ai-cap-name">Refine Recs</span>
            <span class="ai-cap-desc">Multi-pass critique &amp; improvement</span>
          </button>
          <button class="ai-cap-btn" onclick="triggerAICap('forecast')" id="ai-btn-forecast" disabled title="Context-aware trend prediction — considers seasonality, algorithm updates, competition">
            <span class="ai-cap-icon">📈</span>
            <span class="ai-cap-name">Smart Forecast</span>
            <span class="ai-cap-desc">Context-aware trend prediction</span>
          </button>
        </div>
        <div class="ai-chat-box">
          <div class="ai-chat-label">💬 Ask AI About Your Analytics</div>
          <div id="ai-chat-messages" class="ai-chat-messages">
            <div class="ai-chat-placeholder">Ask questions like "Why did my impressions drop?" or "Which keywords should I focus on?"</div>
          </div>
          <div class="ai-chat-input-row">
            <input type="text" id="ai-chat-input" class="ai-chat-input" placeholder="Ask about your SEO data..." onkeydown="if(event.key==='Enter')sendAIChat()" disabled />
            <button onclick="sendAIChat()" id="ai-chat-send" class="ai-chat-send" disabled>Send</button>
          </div>
        </div>
        <div id="ai-result-panel" class="ai-result-panel" style="display:none">
          <div class="ai-result-header">
            <span id="ai-result-title" class="ai-result-title">AI Result</span>
            <button onclick="document.getElementById('ai-result-panel').style.display='none'" class="ai-result-close">✕</button>
          </div>
          <div id="ai-result-body" class="ai-result-body"></div>
        </div>
      </div>
    </div>

    <!-- Keyword Trends -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">📈 Keyword Trends</div>
      <div class="section-body">
        <div class="svg-container">${d.svgSparklines}</div>
      </div>
    </div>

    <!-- Timeline/Impact Modal -->
    <div class="modal-overlay" id="timeline-modal">
      <div class="modal" style="max-width:650px">
        <h3 id="timeline-modal-title">📊 Recommendation Timeline</h3>
        <div id="timeline-modal-body" style="max-height:60vh;overflow-y:auto;margin:1rem 0">
          <p style="color:var(--text-light)">Loading...</p>
        </div>
        <div class="modal-actions">
          <button class="modal-btn modal-btn-cancel" onclick="document.getElementById('timeline-modal').classList.remove('open')">Close</button>
        </div>
      </div>
    </div>

    <!-- Recommendation Lifecycle -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🔄 Recommendation Lifecycle</div>
      <div class="section-body">
        <div id="lifecycle-content">
          <p style="color: var(--text-light); padding: 0.5rem 0;">Loading lifecycle data...</p>
        </div>
      </div>
    </div>

    <!-- Footer -->
    <div class="timestamp">
      Last analyzed: ${d.timestamp}${d.gscEndDate ? ` · Google Search data through ${d.gscEndDate} <span style="opacity:0.7;font-size:0.85em">(Google has a 2–3 day processing delay — this is normal)</span>` : ` · Data from ${d.dataRange}`} · Content audited: ${d.auditTime} · ${d.sourceBreakdown || ''}
    </div>

    <!-- Reset Modal -->
    <div class="modal-overlay" id="reset-modal">
      <div class="modal">
        <h3>🗑️ Reset Analytics Data</h3>
        <p style="color: var(--text-light); margin-bottom: 0.5rem;">Select what to reset. This action cannot be undone.</p>
        <div class="reset-options">
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="analytics" checked /> Analytics data (consolidated, trends, opportunities)</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="ai" checked /> AI recommendations & learning memory</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="content" checked /> Content audit cache</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="history" /> History & recommendation batches</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="r2" /> Raw extraction data (R2 storage)</label>
        </div>
        <div class="modal-actions">
          <button class="modal-btn modal-btn-cancel" onclick="closeResetModal()">Cancel</button>
          <button class="modal-btn modal-btn-danger" onclick="executeReset()" id="reset-confirm-btn">Reset Selected</button>
        </div>
        <div id="reset-status" style="margin-top: 0.75rem; font-size: 0.85rem; display: none;"></div>
      </div>
    </div>
  </div>

  <script>${jsString}<\/script>
  <script>${getAIDashboardJS()}<\/script>
  <script>
    const chartData = JSON.parse('${d.chartDataJSON.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');
    initializeDashboard(chartData);
    checkAIEngine();
  <\/script>
</body>
</html>`;
}
