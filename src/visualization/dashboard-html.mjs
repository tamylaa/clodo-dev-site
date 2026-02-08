/**
 * Dashboard HTML Template — Generates the complete HTML page structure.
 * Receives all pre-rendered sections and chart data as arguments.
 */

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
</head>
<body>
  <div class="dashboard">
    <div class="header">
      <h1>📊 SEO Analytics Dashboard</h1>
      <div class="header-controls">
        <span class="site-info">Visibility Analytics · ${d.timestamp}</span>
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
      Dashboard generated at ${d.timestamp} · Data from ${d.dataRange} · Content audited at ${d.auditTime}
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
  <script>
    const chartData = JSON.parse('${d.chartDataJSON.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');
    initializeDashboard(chartData);
  <\/script>
</body>
</html>`;
}
