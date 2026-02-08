/**
 * Dashboard Renderer — Modular HTML dashboard with separate CSS/JS files
 *
 * Generates HTML using template.html with placeholders, serves CSS and JS separately.
 * Uses Chart.js CDN for interactive charts with fallback SVG for non-JS environments.
 * Fetches data from /api/analytics/overview API endpoint.
 */

import {
  renderScatterPlot,
  renderSparklines,
  renderGeoHeatmap,
  renderPageHealthCards,
  renderImpactTimeline,
  renderDonutChart,
  renderBarChart,
  renderKPIStrip
} from './svg-charts.mjs';

import {
  formatScatterPlotData,
  formatSparklineData,
  formatGeoHeatmapData,
  formatPageHealthCards,
  formatImpactTimeline,
  formatKPICards,
  formatDistributionData
} from './data-formatter.mjs';

import { mergeContentWithPerformance } from '../extractors/content-analyzer.mjs';

/**
 * Render the full analytics dashboard HTML page.
 * Uses template.html with placeholders and serves CSS/JS separately.
 *
 * @param {object} analyticsData - Combined analytics data containing:
 *   - consolidatedData: from consolidator
 *   - opportunities: from opportunity-scorer
 *   - trends: from trend-detector
 *   - clusters: from keyword-clusters
 *   - aiResult: from recommendation-engine-v2 (with dedup)
 *   - recommendationBatches: prior batches from KV_HISTORY
 * @returns {string} Complete HTML page
 */
export function renderDashboard(analyticsData = {}) {
  const data = analyticsData || {};
  const {
    consolidatedData = {},
    opportunities = null,
    trends = null,
    clusters = null,
    aiResult = null,
    recommendationBatches = [],
    contentAudit = null
  } = data;

  // Prepare chart data
  const scatterData = formatScatterPlotData(opportunities, trends);
  const sparklineData = formatSparklineData(trends, consolidatedData);
  const geoData = formatGeoHeatmapData(consolidatedData);
  const pageData = formatPageHealthCards(opportunities, trends, clusters, consolidatedData);
  const timelineData = formatImpactTimeline(recommendationBatches);
  const kpiData = formatKPICards(consolidatedData, opportunities, trends, aiResult);
  const recs = aiResult?.recommendations || [];
  const distData = formatDistributionData(recs);

  // Merge content audit with performance data FIRST — needed for hyper-specific insights
  let contentInsights = null;
  if (contentAudit?.pages?.length) {
    try {
      contentInsights = mergeContentWithPerformance(contentAudit, consolidatedData);
    } catch { /* content analyzer merge failed */ }
  }

  // Compute data-driven insights (always available, no AI dependency)
  // Pass contentInsights for page-specific title/description recommendations
  const computedInsights = computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData, contentInsights);

  // Combine AI recommendations and computed insights for distribution charts
  const allInsights = [
    ...recs,
    ...(computedInsights?.insights || []).map(insight => ({
      id: insight.id,
      category: 'data_driven', // Map computed insights to a category
      priority: insight.severity === 'critical' ? 'high' : insight.severity === 'high' ? 'high' : 'medium'
    }))
  ];
  const updatedDistData = formatDistributionData(allInsights);

  // Build a lookup of recommendation statuses from batches
  const recStatusMap = new Map();
  for (const batch of recommendationBatches) {
    for (const rec of (batch.recommendations || [])) {
      if (rec.id) {
        recStatusMap.set(rec.id, rec);
      }
    }
  }

  // Add computed insights to status map (they start as 'generated')
  for (const insight of (computedInsights?.insights || [])) {
    if (insight.id && !recStatusMap.has(insight.id)) {
      recStatusMap.set(insight.id, {
        id: insight.id,
        status: 'generated',
        title: insight.title,
        source: 'computed-insight'
      });
    }
  }

  // Generate SVG fallbacks (server-side rendering)
  const svgKPIs = renderKPIStrip(kpiData.kpis, { width: 900 });
  const svgScatter = renderScatterPlot(scatterData, { width: 700, height: 450, title: 'Keyword Opportunity Map' });
  const svgSparklines = renderSparklines(sparklineData, { width: 600 });
  const svgGeo = renderGeoHeatmap(geoData, { width: 600 });
  const svgPages = renderPageHealthCards(pageData, { width: 700 });
  const svgTimeline = renderImpactTimeline(timelineData, { width: 600 });
  const svgCategories = renderDonutChart(updatedDistData.categories, { width: 240, title: 'By Category' });
  const svgPriorities = renderDonutChart(updatedDistData.priorities, { width: 240, title: 'By Priority' });

  // Serialize chart data for client-side Chart.js interactivity
  const chartDataJSON = JSON.stringify({
    scatter: scatterData,
    sparklines: sparklineData,
    geo: geoData,
    pages: pageData,
    timeline: timelineData,
    kpis: kpiData,
    distribution: updatedDistData,
    contentInsights: contentInsights
  });

  // Build replacements
  const timestamp = consolidatedData?.metadata?.extractedAt ? new Date(consolidatedData.metadata.extractedAt).toLocaleString() : 'No data yet';
  const kpiStripHTML = renderKPIStripHTML(kpiData);
  const executiveSummaryHTML = renderExecutiveSummary(computedInsights, kpiData, pageData);
  const actionPlanHTML = renderActionPlanHTML(recs, computedInsights, recStatusMap);
  const geoTableHTML = renderGeoTable(geoData);
  const dataRange = consolidatedData?.metadata?.dateRange || 'Unknown';
  const auditTime = contentAudit?.analyzedAt ? new Date(contentAudit.analyzedAt).toLocaleString() : 'Not audited';
  const contentAuditHTML = renderContentAuditSection(contentInsights, contentAudit);

  // Build per-source status breakdown for the data range banner
  const dims = consolidatedData?.metadata?.dimensions || {};
  const summary = consolidatedData?.summary || {};
  const sourceParts = [];
  if (dims.gscQueries > 0 || dims.gscDays > 0)
    sourceParts.push(`GSC: ${dims.gscQueries || 0} queries, ${dims.gscDays || 0} days`);
  else sourceParts.push('GSC: no data');
  if (dims.bingQueries > 0 || dims.bingDays > 0)
    sourceParts.push(`Bing: ${dims.bingQueries || 0} queries`);
  else sourceParts.push('Bing: no data');
  if (summary.cfVisitors > 0 || summary.cfPageViews > 0 || dims.cfTopPages > 0)
    sourceParts.push(`CF: ${(summary.cfVisitors || 0).toLocaleString()} visitors`);
  else sourceParts.push('CF: no data');
  const sourceBreakdown = sourceParts.join(' · ');

  // Build complete HTML with inlined CSS and JS (Cloudflare Workers have no filesystem)
  return buildDashboardHTML({
    timestamp, kpiStripHTML, executiveSummaryHTML, actionPlanHTML, contentAuditHTML,
    svgScatter, svgCategories, svgPriorities, svgTimeline,
    svgGeo, geoTableHTML, svgPages, svgSparklines,
    chartDataJSON, dataRange, auditTime, sourceBreakdown
  });
}

// ── Inlined CSS for Cloudflare Workers (no filesystem access) ────────────
const DASHBOARD_CSS = `${getDashboardCSS()}`;
const DASHBOARD_JS = `${getDashboardJS()}`;

/**
 * Build complete dashboard HTML with all CSS and JS inlined.
 * Cloudflare Workers have no filesystem, so everything must be embedded.
 */
function buildDashboardHTML(d) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SEO Analytics Dashboard — Visibility Analytics</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"><\/script>
  <style>${DASHBOARD_CSS}</style>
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

  <script>${DASHBOARD_JS}<\/script>
  <script>
    const chartData = JSON.parse('${d.chartDataJSON.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');
    initializeDashboard(chartData);
  <\/script>
</body>
</html>`;
}

// ── Helper functions for template rendering ────────────────────────────────

function renderKPIStripHTML(kpiData) {
  return kpiData.kpis.map(kpi => `
    <div class="kpi-card">
      <div class="kpi-icon">${kpi.icon}</div>
      <div class="kpi-value">${formatKPIValue(kpi)}</div>
      <div class="kpi-label">${escHtml(kpi.label)}</div>
      <div class="kpi-trend" style="color:${kpi.trendColor}">${getTrendArrow(kpi.trend)}</div>
    </div>
  `).join('');
}

function renderActionPlanHTML(recs, computedInsights, recStatusMap) {
  const insightCards = renderComputedInsights(computedInsights?.insights || [], recStatusMap);
  const aiSection = renderAIRecommendations(recs, recStatusMap);

  return `
    ${insightCards}
    ${aiSection ? `<div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 2px solid var(--border);">
      <div style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 1rem; font-weight: 600;">💡 AI-Generated Recommendations</div>
      ${aiSection}
    </div>` : ''}
  `;
}

function renderGeoTable(geoData) {
  if (!geoData?.rows?.length) return '<p>No geographic data available</p>';

  return `
    <table class="geo-table">
      <thead>
        <tr>
          <th>Country</th>
          <th>Impressions</th>
          <th>Clicks</th>
          <th>CTR</th>
          <th>Position</th>
        </tr>
      </thead>
      <tbody>
        ${geoData.rows.slice(0, 10).map(row => `
          <tr>
            <td>${escHtml(row.country || 'Unknown')}</td>
            <td>${row.impressions?.toLocaleString() || 0}</td>
            <td>${row.clicks?.toLocaleString() || 0}</td>
            <td>${row.ctr ? (row.ctr * 100).toFixed(1) + '%' : '0.0%'}</td>
            <td>${row.position?.toFixed(1) || 'N/A'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// ── Utility functions ─────────────────────────────────────────────────────

function formatKPIValue(kpi) {
  if (kpi.format === 'percent') return `${kpi.value.toFixed(1)}%`;
  if (kpi.format === 'number') return kpi.value.toLocaleString();
  if (kpi.format === 'currency') return `$${kpi.value.toLocaleString()}`;
  return kpi.value;
}

function getTrendArrow(trend) {
  if (trend > 0) return '↗️';
  if (trend < 0) return '↘️';
  return '→';
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

function renderExecutiveSummary(computedInsights, kpiData, pageData) {
  if (!computedInsights) return '';

  const { verdict, findings } = computedInsights;
  if (!verdict) return '';

  return `
    <div class="exec-summary">
      <h2>📋 Executive Summary</h2>
      <div class="exec-verdict">${verdict}</div>
      ${findings?.length ? `
        <div class="exec-findings">
          ${findings.map(f => `
            <div class="exec-finding">
              <div class="exec-finding-icon">${f.icon}</div>
              <div class="exec-finding-title">${escHtml(f.title)}</div>
              <div class="exec-finding-detail">${f.detail}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}
/**
 * Compute data-driven insights directly from the analytics data.
 * These are always available when data exists — no AI dependency.
 */
function computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData, contentInsights) {
  const insights = [];
  const findings = [];
  const kpis = kpiData?.kpis || [];

  const totalClicks = kpis.find(k => k.label === 'Total Clicks')?.value || 0;
  const totalImpressions = kpis.find(k => k.label === 'Total Impressions')?.value || 0;
  const avgPosition = kpis.find(k => k.label === 'Avg Position')?.value || 0;
  const avgCTR = kpis.find(k => k.label === 'Avg CTR')?.value || 0;
  const potentialClicks = kpis.find(k => k.label === 'Potential Clicks')?.value || 0;

  const pages = pageData?.pages || [];
  const points = scatterData?.points || [];

  if (!totalImpressions && !points.length) {
    return { verdict: null, findings: [], insights: [] };
  }

  // ── Build lookup maps for page-specific insights ────────────────────

  // Query → Pages lookup from raw GSC queryPageMap
  const qpMap = consolidatedData?.gsc?.queryPageMap || [];
  const queryToPages = {};
  for (const row of qpMap) {
    if (!queryToPages[row.query]) queryToPages[row.query] = [];
    queryToPages[row.query].push({
      page: row.page,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr || 0,
      position: row.position || 0
    });
  }

  // Page URL → content audit data (titles, descriptions, specific actions)
  const pageContentMap = {};
  if (contentInsights && Array.isArray(contentInsights)) {
    for (const ci of contentInsights) {
      if (ci.url) {
        pageContentMap[ci.url] = ci;
        // Also map without trailing slash and by path
        const noSlash = ci.url.endsWith('/') ? ci.url.slice(0, -1) : ci.url + '/';
        pageContentMap[noSlash] = ci;
      }
    }
  }

  /** Look up content audit for a page URL */
  function getPageContent(pageUrl) {
    if (!pageUrl) return null;
    return pageContentMap[pageUrl] || pageContentMap[pageUrl.replace(/\/$/, '')] || pageContentMap[pageUrl + '/'] || null;
  }

  /** Get the best page for a query from queryPageMap */
  function getBestPageForQuery(query) {
    const pages = queryToPages[query];
    if (!pages || pages.length === 0) return null;
    return pages.sort((a, b) => a.position - b.position)[0]; // best position first
  }

  /** Estimate clicks from position (average CTR curves) */
  function estimateClicksFromPosition(position, impressions) {
    const ctrByPosition = { 1: 0.28, 2: 0.15, 3: 0.11, 4: 0.08, 5: 0.06, 6: 0.05, 7: 0.04, 8: 0.03, 9: 0.03, 10: 0.02, 15: 0.005, 20: 0.002 };
    const pos = Math.round(position);
    const expectedCTR = ctrByPosition[pos] || (pos <= 10 ? 0.02 : 0.003);
    return Math.max(1, Math.round(impressions * expectedCTR));
  }

  /** Capitalize first letter of each word */
  function capitalizeKeyword(kw) {
    return kw.replace(/\b\w/g, c => c.toUpperCase());
  }

  // ── Build Executive Summary Verdict ──────────────────────────────────

  let verdictParts = [];

  // CTR Crisis Detection
  if (totalImpressions > 50 && totalClicks === 0) {
    verdictParts.push(
      `Your site received <span class="metric-highlight">${totalImpressions.toLocaleString()} impressions</span> but <span class="metric-highlight">zero clicks</span>. ` +
      `This means Google is showing your pages in search results, but <strong>nobody is clicking through</strong>. ` +
      `The most likely causes are: uncompelling page titles, missing or weak meta descriptions, or content that doesn't match search intent.`
    );
  } else if (totalImpressions > 0 && avgCTR < 1) {
    verdictParts.push(
      `Your site has a <span class="metric-highlight">${avgCTR.toFixed(1)}% CTR</span> across ${totalImpressions.toLocaleString()} impressions. ` +
      `This is significantly below the typical 2-5% for informational content. <strong>Your titles and meta descriptions need work.</strong>`
    );
  }

  // Position analysis
  if (avgPosition > 0 && avgPosition < 50) {
    const positionTrend = kpis.find(k => k.label === 'Avg Position');
    if (positionTrend?.trend === 'improving') {
      verdictParts.push(
        `Your average position is <span class="metric-positive">${avgPosition.toFixed(1)}</span> and improving — ` +
        `Google is beginning to trust your content. But <strong>visibility without clicks means wasted potential</strong>.`
      );
    }
  }

  // Page-1 keywords with no clicks
  const page1NoClicks = points.filter(p => p.y <= 10 && p.x >= 5);
  if (page1NoClicks.length > 0) {
    verdictParts.push(
      `You have <strong>${page1NoClicks.length} keywords on page 1</strong> of Google that are generating <strong>zero clicks</strong>. ` +
      `These are your biggest immediate opportunities — small title/description changes could start driving traffic right away.`
    );
  }

  // Potential clicks
  if (potentialClicks > 10) {
    verdictParts.push(
      `Based on your current positions and impressions, there are an estimated <span class="metric-positive">${potentialClicks} potential clicks per month</span> being left on the table.`
    );
  }

  const verdict = verdictParts.join('<br><br>');

  // ── Build Findings (summary cards) ──────────────────────────────────

  // Finding: CTR
  if (totalImpressions > 0) {
    if (totalClicks === 0) {
      findings.push({
        icon: '🚨',
        title: 'Zero Click-Through Rate',
        detail: `<strong>${totalImpressions}</strong> impressions → <strong>0</strong> clicks. Your search snippets (titles + descriptions) aren't persuading users to click.`
      });
    } else {
      findings.push({
        icon: '🎯',
        title: `${avgCTR.toFixed(1)}% Click-Through Rate`,
        detail: `${totalClicks} clicks from ${totalImpressions} impressions. ${avgCTR < 2 ? 'Below average — room for improvement.' : 'Decent, but look for optimization opportunities.'}`
      });
    }
  }

  // Finding: Page-1 presence
  if (page1NoClicks.length > 0) {
    const topQueries = page1NoClicks
      .sort((a, b) => b.x - a.x)
      .slice(0, 3)
      .map(p => `"${p.query}"`)
      .join(', ');
    findings.push({
      icon: '🔑',
      title: `${page1NoClicks.length} Page-1 Keywords`,
      detail: `Keywords ranking in positions 1-10 with no clicks. Top: ${topQueries}. <strong>Fix titles/descriptions for these first.</strong>`
    });
  }

  // Finding: Pages needing attention
  const criticalPages = pages.filter(p => p.health?.level === 'critical');
  const warningPages = pages.filter(p => p.health?.level === 'warning');
  if (criticalPages.length > 0 || warningPages.length > 0) {
    findings.push({
      icon: '📄',
      title: `${criticalPages.length} Critical Pages`,
      detail: `${criticalPages.length} pages in critical state, ${warningPages.length} need attention. Focus on pages with the most impressions first.`
    });
  }

  // Finding: Geographic concentration
  const geoRows = geoData?.rows || [];
  if (geoRows.length > 0) {
    const topCountry = geoRows[0];
    const topPct = totalImpressions > 0 ? ((topCountry.impressions / totalImpressions) * 100).toFixed(0) : 0;
    findings.push({
      icon: '🌍',
      title: `${geoRows.length} Countries Reached`,
      detail: `${topPct}% of impressions from ${topCountry.country?.toUpperCase()}. ${topCountry.clicks === 0 ? '<strong>Zero clicks from any country</strong> — this is a global snippet problem, not geo-specific.' : ''}`
    });
  }

  // ── Build Actionable Insights (PAGE-SPECIFIC) ─────────────────────

  // Insight 1: CTR Crisis — now with page-specific fixes
  if (totalImpressions >= 50 && totalClicks === 0) {
    // Get the pages with most impressions and zero clicks
    const zeroClickPages = (consolidatedData?.gsc?.pages || [])
      .filter(p => p.impressions > 0 && (p.clicks || 0) === 0)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 5);

    const pageDetails = zeroClickPages.map(p => {
      const content = getPageContent(p.page);
      const pageQueries = qpMap
        .filter(qp => qp.page === p.page)
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 3);
      const topKeyword = pageQueries[0];
      const projectedClicks = estimateClicksFromPosition(p.position || 20, p.impressions);
      const pagePath = p.page.replace(/^https?:\/\/[^/]+/, '') || '/';

      // Find title rewrite from content audit
      const titleAction = content?.specificActions?.find(a => a.type === 'rewrite_title');
      const descAction = content?.specificActions?.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');

      return {
        url: p.page,
        path: pagePath,
        position: p.position || 0,
        impressions: p.impressions,
        clicks: 0,
        ctr: 0,
        topKeyword: topKeyword?.query || null,
        keywords: pageQueries.map(q => ({ query: q.query, position: q.position, impressions: q.impressions })),
        currentTitle: content?.elements?.title || null,
        suggestedTitle: titleAction?.after || null,
        titleProblem: titleAction?.why || (content?.elements?.title ? null : 'No title tag found'),
        currentDescription: content?.elements?.metaDescription || null,
        suggestedDescription: descAction?.after || null,
        descProblem: descAction?.why || (content?.elements?.metaDescription ? null : 'No meta description — Google auto-generates snippet'),
        projectedClicks,
        effort: 'low',
        effortTime: '15 min per page'
      };
    });

    insights.push({
      id: 'insight-ctr-crisis',
      severity: 'critical',
      title: 'Fix Your Search Snippets — You\'re Invisible Despite Ranking',
      why: `Google is showing your pages ${totalImpressions.toLocaleString()} times but nobody clicks. Your page titles and meta descriptions aren't compelling enough to earn clicks. Below are your highest-impression pages with zero clicks — fix these first.`,
      actions: pageDetails.length > 0
        ? pageDetails.map(p => `${p.path}: ${p.impressions} impressions, 0 clicks — ${p.titleProblem || p.descProblem || 'rewrite title and meta description'}`)
        : [
            'Audit every page title — make them specific, benefit-oriented, and include your target keyword naturally',
            'Write unique meta descriptions (150-160 chars) for every page with a clear value proposition',
            'Add structured data (FAQ schema, How-to schema) to earn rich snippets',
            'Study the top-ranking competitors for your keywords — what do their titles say?'
          ],
      evidence: `${totalImpressions.toLocaleString()} impressions, 0 clicks, 0.0% CTR across all pages and all countries`,
      pageDetails
    });
  }

  // Insight 2: Page-1 keyword opportunities — GROUPED BY PAGE for clear action
  if (page1NoClicks.length > 0) {
    // Group keywords by the page they rank on (avoid showing same page N times)
    const pageGroupMap = {};
    for (const p of page1NoClicks) {
      const bestPage = getBestPageForQuery(p.query);
      const pageUrl = bestPage?.page || 'unknown';
      if (!pageGroupMap[pageUrl]) {
        pageGroupMap[pageUrl] = { page: pageUrl, kws: [], totalImp: 0, bestPos: Infinity };
      }
      pageGroupMap[pageUrl].kws.push({ query: p.query, position: p.y, impressions: p.x });
      pageGroupMap[pageUrl].totalImp += p.x;
      pageGroupMap[pageUrl].bestPos = Math.min(pageGroupMap[pageUrl].bestPos, p.y);
    }

    const sortedGroups = Object.values(pageGroupMap).sort((a, b) => b.totalImp - a.totalImp);

    const pageDetails = sortedGroups.map(group => {
      const content = getPageContent(group.page);
      const pagePath = group.page !== 'unknown' ? group.page.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown page';
      const kwsSorted = group.kws.sort((a, b) => b.impressions - a.impressions);
      const topKw = kwsSorted[0];
      const projectedClicks = kwsSorted.reduce((sum, k) => sum + estimateClicksFromPosition(k.position, k.impressions), 0);

      const titleAction = content?.specificActions?.find(a => a.type === 'rewrite_title');
      const descAction = content?.specificActions?.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');

      const currentTitle = content?.elements?.title || null;
      const currentDesc = content?.elements?.metaDescription || null;

      // Fallback: keyword-based title/description suggestions when no content audit
      let suggestedTitle = titleAction?.after || null;
      let suggestedDescription = descAction?.after || null;
      if (!suggestedTitle && !currentTitle && topKw) {
        const slug = pagePath === '/' ? 'Home' : pagePath.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || '';
        suggestedTitle = capitalizeKeyword(topKw.query) + (slug ? ' | ' + capitalizeKeyword(slug) : '') + ' — [Your Brand]';
      }
      if (!suggestedDescription && !currentDesc && topKw) {
        suggestedDescription = `[What you offer about "${topKw.query}"]. [Your unique advantage]. [Call to action].`;
      }

      return {
        url: group.page !== 'unknown' ? group.page : null,
        path: pagePath,
        position: group.bestPos,
        impressions: group.totalImp,
        clicks: 0,
        ctr: 0,
        keywords: kwsSorted,
        currentTitle,
        suggestedTitle,
        titleProblem: titleAction?.why ||
          (!currentTitle
            ? `Page title not scanned yet — click "🔍 Scan My Pages" for your actual title, then we can suggest a rewrite`
            : `Title may not be compelling enough for "${topKw.query}" searchers`),
        currentDescription: currentDesc,
        suggestedDescription,
        descProblem: descAction?.why ||
          (!currentDesc
            ? `Meta description not scanned — click "🔍 Scan My Pages" to check. Add a 150-char description mentioning "${topKw.query}"`
            : null),
        whatToDo: [
          `Open ${pagePath} in your CMS or HTML editor`,
          `Rewrite the <title> tag to naturally include "${topKw.query}" (aim for 50-60 characters)`,
          `Write a meta description (150-160 chars) that mentions the keyword and gives a clear reason to click`,
          kwsSorted.length > 1 ? `This page ranks for ${kwsSorted.length} keywords — cover the main theme they share: ${kwsSorted.slice(0, 3).map(k => '"' + k.query + '"').join(', ')}` : null,
          `Consider adding FAQ schema or How-to schema to earn rich snippets in Google`
        ].filter(Boolean),
        projectedClicks,
        effort: 'low',
        effortTime: '15 min per page'
      };
    });

    const totalProjectedClicks = pageDetails.reduce((s, p) => s + p.projectedClicks, 0);
    const pageCount = sortedGroups.length;

    insights.push({
      id: 'insight-page1-keywords',
      severity: 'high',
      title: `${page1NoClicks.length} Page-1 Keywords on ${pageCount} Page${pageCount !== 1 ? 's' : ''} Getting Zero Clicks`,
      why: `You have <strong>${page1NoClicks.length} keywords</strong> ranking on page 1 across <strong>${pageCount} page${pageCount !== 1 ? 's' : ''}</strong> — all with zero clicks. Below is each page with ALL its ranking keywords grouped together. Fix the title and meta description for each page to start earning clicks. Estimated <strong>${totalProjectedClicks} clicks/month</strong> achievable.`,
      actions: pageDetails.map(p =>
        `${p.path} (${p.keywords.length} keyword${p.keywords.length !== 1 ? 's' : ''}, ${p.impressions} imp) — ${p.currentTitle ? 'rewrite title to be more compelling' : 'add title targeting "' + p.keywords[0].query + '"'}`
      ),
      evidence: `${page1NoClicks.length} page-1 keywords across ${pageCount} pages, ${page1NoClicks.reduce((s, p) => s + p.x, 0)} total impressions, 0 clicks. Estimated ${totalProjectedClicks} clicks/month achievable.`,
      pageDetails,
      totalProjectedClicks
    });
  }

  // Insight 3: Critical pages — now with content audit data
  if (criticalPages.length > 0) {
    const pageDetails = criticalPages.slice(0, 5).map(p => {
      const content = getPageContent(p.page);
      const pagePath = p.page.replace(/^https?:\/\/[^/]+/, '') || '/';
      const pageQueries = qpMap
        .filter(qp => qp.page === p.page)
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 3);
      const projectedClicks = estimateClicksFromPosition(p.metrics.position || 20, p.metrics.impressions || 0);

      const titleAction = content?.specificActions?.find(a => a.type === 'rewrite_title');

      return {
        url: p.page,
        path: pagePath,
        position: p.metrics.position || 0,
        impressions: p.metrics.impressions || 0,
        clicks: p.metrics.clicks || 0,
        healthLevel: p.health?.level || 'unknown',
        keywords: pageQueries.map(q => ({ query: q.query, position: q.position, impressions: q.impressions })),
        currentTitle: content?.elements?.title || null,
        suggestedTitle: titleAction?.after || null,
        currentDescription: content?.elements?.metaDescription || null,
        problem: p.metrics.clicks === 0 && p.metrics.impressions > 0
          ? 'High impressions but zero clicks — title/description failing to convert'
          : `Position ${(p.metrics.position || 0).toFixed(1)} — content not competitive enough`,
        projectedClicks,
        effort: 'medium',
        effortTime: '30 min – 1 hour'
      };
    });

    insights.push({
      id: 'insight-critical-pages',
      severity: 'high',
      title: `${criticalPages.length} Pages Need Urgent Attention`,
      why: `These pages are underperforming significantly — declining positions, zero CTR, or both. Below are the specific pages with their problems and what to fix.`,
      actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
      evidence: `${criticalPages.length} pages flagged as critical based on position trends, CTR, and impression volume`,
      pageDetails
    });
  }

  // Insight 4: Content-intent mismatch — now with page-specific data
  const harvestOpps = points.filter(p => p.quadrant === 'HARVEST' || (p.y <= 3 && p.x >= 10));
  if (harvestOpps.length > 0) {
    const pageDetails = harvestOpps.slice(0, 5).map(p => {
      const bestPage = getBestPageForQuery(p.query);
      const pageUrl = bestPage?.page || null;
      const content = pageUrl ? getPageContent(pageUrl) : null;
      const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';
      const projectedClicks = estimateClicksFromPosition(p.y, p.x);

      return {
        url: pageUrl,
        path: pagePath,
        query: p.query,
        position: p.y,
        impressions: p.x,
        currentTitle: content?.elements?.title || null,
        currentDescription: content?.elements?.metaDescription || null,
        projectedClicks,
        problem: 'Top-3 position but zero clicks — search intent mismatch or competitors have richer snippets',
        effort: 'medium',
        effortTime: '30 min'
      };
    });

    insights.push({
      id: 'insight-intent-mismatch',
      severity: 'medium',
      title: 'Top-3 Rankings Not Converting to Clicks',
      why: `You have ${harvestOpps.length} keywords in the top 3 positions that aren't generating clicks. This usually means your search snippet doesn't match what the searcher is looking for, or competitors have richer snippets (FAQ dropdowns, star ratings, etc).`,
      actions: pageDetails.map(p =>
        `${p.path} → "${p.query}" at #${p.position.toFixed(0)} — ${p.currentTitle ? 'title may not match search intent' : 'check title and snippet'}`
      ),
      evidence: `${harvestOpps.length} top-3 keywords: ${harvestOpps.slice(0, 3).map(p => `"${p.query}"`).join(', ')}`,
      pageDetails
    });
  }

  // Insight 5: Striking distance keywords — now with pages
  const strikingDistance = points.filter(p => p.y > 10 && p.y <= 20 && p.x >= 5);
  if (strikingDistance.length > 0) {
    const pageDetails = strikingDistance.sort((a, b) => a.y - b.y).slice(0, 5).map(p => {
      const bestPage = getBestPageForQuery(p.query);
      const pageUrl = bestPage?.page || null;
      const content = pageUrl ? getPageContent(pageUrl) : null;
      const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';

      return {
        url: pageUrl,
        path: pagePath,
        query: p.query,
        position: p.y,
        impressions: p.x,
        currentTitle: content?.elements?.title || null,
        projectedClicks: estimateClicksFromPosition(8, p.x), // projected if moved to page 1
        positionGap: Math.round(p.y) - 10, // how many positions away from page 1
        effort: p.y <= 15 ? 'low' : 'medium',
        effortTime: p.y <= 15 ? '1-2 hours of content work' : '2-5 hours of content + link building'
      };
    });

    insights.push({
      id: 'insight-striking-distance',
      severity: 'medium',
      title: `${strikingDistance.length} Keywords Just Off Page 1 — Push Them Over`,
      why: `These keywords are on page 2 (positions 11-20). Page 1 gets ~90% of all clicks. Pushing just one keyword from position 11 to position 10 can increase clicks by 5-10x.`,
      actions: pageDetails.map(p =>
        `"${p.query}" at pos ${p.position.toFixed(1)} → ${p.path}: needs ${p.positionGap} position${p.positionGap === 1 ? '' : 's'} improvement (${p.effortTime})`
      ),
      evidence: `${strikingDistance.length} keywords on page 2, ${strikingDistance.reduce((s, p) => s + p.x, 0)} total impressions. Moving to page 1 could yield ${pageDetails.reduce((s, p) => s + p.projectedClicks, 0)} clicks/month.`,
      pageDetails
    });
  }

  // Insight 6: Declining keywords — now with pages
  const decliningKeywords = (sparklineData?.sparklines || []).filter(s => s.direction === 'declining' || s.direction === 'slightly_declining');
  if (decliningKeywords.length >= 3) {
    const pageDetails = decliningKeywords.slice(0, 5).map(s => {
      const bestPage = getBestPageForQuery(s.query);
      const pageUrl = bestPage?.page || null;
      const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';
      const content = pageUrl ? getPageContent(pageUrl) : null;

      return {
        url: pageUrl,
        path: pagePath,
        query: s.query,
        position: s.currentPosition || 0,
        direction: s.direction,
        currentTitle: content?.elements?.title || null,
        effort: 'medium',
        effortTime: '1-3 hours of content refresh'
      };
    });

    insights.push({
      id: 'insight-declining-keywords',
      severity: 'medium',
      title: `${decliningKeywords.length} Keywords Are Losing Position`,
      why: `${decliningKeywords.length} keywords show a declining position trend. Without action, you'll lose impressions and any chance of earning clicks.`,
      actions: pageDetails.map(p =>
        `"${p.query}" (pos ${p.position.toFixed(1)}, ${p.direction}) → ${p.path}: refresh content, add new sections`
      ),
      evidence: `${decliningKeywords.length} of ${sparklineData?.sparklines?.length || 0} tracked keywords declining`,
      pageDetails
    });
  }

  return { verdict, findings, insights };
}

function renderComputedInsights(insights, recStatusMap) {
  if (!insights?.length) return '';

  return insights.map(insight => {
    const status = recStatusMap.get(insight.id);
    const effectiveStatus = status?.status || 'generated';
    const statusClass = `rec-status-${effectiveStatus}`;
    const statusLabel = effectiveStatus === 'completed' ? '✅ Completed' :
                       effectiveStatus === 'acted' ? '🔧 In Progress' :
                       effectiveStatus === 'dismissed' ? '⏭ Dismissed' : '🆕 New';

    const hasPageDetails = insight.pageDetails && insight.pageDetails.length > 0;

    // Render page-specific recommendation cards with per-page lifecycle tracking
    const pageCardsHTML = hasPageDetails ? renderPageDetailCards(insight.pageDetails, insight.id, recStatusMap) : '';

    // Render generic action list (fallback when no page details)
    const genericActionsHTML = !hasPageDetails && insight.actions?.length ? `
      <div class="insight-actions">
        ${insight.actions.slice(0, 5).map(action => `<div class="action-step">• ${escHtml(action)}</div>`).join('')}
      </div>
    ` : '';

    // Per-page progress summary (replaces insight-level lifecycle bar when pages have individual tracking)
    let lifecycleHTML = '';
    if (hasPageDetails) {
      const pageCount = insight.pageDetails.length;
      let doneCount = 0;
      let inProgressCount = 0;
      let dismissedCount = 0;
      for (let i = 0; i < pageCount; i++) {
        const subId = `${insight.id}::page-${i}`;
        const subStatus = recStatusMap.get(subId)?.status || 'generated';
        if (subStatus === 'completed') doneCount++;
        else if (subStatus === 'acted') inProgressCount++;
        else if (subStatus === 'dismissed') dismissedCount++;
      }
      const remaining = pageCount - doneCount - dismissedCount;
      const allDone = doneCount === pageCount;
      const progressPct = Math.round((doneCount / pageCount) * 100);

      lifecycleHTML = `
        <div class="page-progress-summary">
          <div class="page-progress-bar-track">
            <div class="page-progress-bar-fill" style="width:${progressPct}%"></div>
          </div>
          <div class="page-progress-text">
            ${allDone ? '🎉 All pages done!' :
              `✅ ${doneCount}/${pageCount} pages completed` +
              (inProgressCount > 0 ? ` · 🔧 ${inProgressCount} in progress` : '') +
              (remaining > 0 ? ` · ${remaining} remaining` : '')}
          </div>
        </div>
      `;
    } else {
      lifecycleHTML = `
        <div class="rec-lifecycle-bar">
          ${effectiveStatus === 'generated' || effectiveStatus === 'viewed' ? `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${insight.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insight.id}', this)">⏭ Dismiss</button>
          ` : effectiveStatus === 'acted' ? `
            <button class="rec-btn rec-btn-progress" onclick="recAddNote('${insight.id}', this)">📝 Add Note</button>
            <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${insight.id}', this)">✅ Mark Complete</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insight.id}', this)">⏭ Dismiss</button>
          ` : effectiveStatus === 'completed' ? `
            <button class="rec-btn" style="background:#f0fdf4;color:#15803d;border-color:#bbf7d0;cursor:pointer" onclick="viewTimeline('${insight.id}', this)">📊 View Impact</button>
            <span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact measured at 7, 14, 28 days</span>
          ` : effectiveStatus === 'dismissed' ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ${escHtml(status?.reason || 'not specified')}</span>
          ` : `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${insight.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insight.id}', this)">⏭ Dismiss</button>
          `}
        </div>
        ${status?.progressNotes?.length ? `
          <div class="rec-progress-notes">
            <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
            ${status.progressNotes.map(note => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.note)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
    }

    return `
      <div class="insight-card severity-${insight.severity}" data-rec-status="${effectiveStatus}">
        <div class="insight-header">
          <div class="insight-title">${escHtml(insight.title)}</div>
          <div class="rec-status-badge ${statusClass}">${statusLabel}</div>
        </div>
        <div class="insight-why">${insight.why || ''}</div>
        ${pageCardsHTML}
        ${genericActionsHTML}
        <div class="insight-evidence">${escHtml(insight.evidence || '')}</div>
        ${lifecycleHTML}
      </div>
    `;
  }).join('');
}

/**
 * Render page-specific recommendation cards within an insight.
 * Shows before/after titles, affected keywords, effort badges, copy buttons.
 */
function renderPageDetailCards(pageDetails, insightId, recStatusMap) {
  if (!pageDetails || pageDetails.length === 0) return '';
  insightId = insightId || 'insight';
  recStatusMap = recStatusMap || new Map();

  return `
    <div class="page-recommendations">
      ${pageDetails.map((pd, idx) => {
        const subId = `${insightId}::page-${idx}`;
        const subStatus = recStatusMap.get(subId)?.status || 'generated';
        const subStatusData = recStatusMap.get(subId);
        const isDone = subStatus === 'completed';
        const isDismissed = subStatus === 'dismissed';
        const isInProgress = subStatus === 'acted';
        const statusIcon = isDone ? '✅' : isDismissed ? '⏭' : isInProgress ? '🔧' : '⬜';
        const statusText = isDone ? 'Done' : isDismissed ? 'Dismissed' : isInProgress ? 'In Progress' : 'To Do';
        const doneClass = isDone ? ' page-rec-done' : isDismissed ? ' page-rec-dismissed' : '';

        const pageLink = pd.url
          ? `<a href="${escHtml(pd.url)}" target="_blank" rel="noopener" class="page-rec-url">${escHtml(pd.path || pd.url)}</a>`
          : `<span class="page-rec-url">${escHtml(pd.path || 'Unknown page')}</span>`;

        // Metrics badges
        const metricsBadges = [
          pd.position ? `<span class="metric-badge">Pos ${pd.position.toFixed(1)}</span>` : '',
          pd.impressions ? `<span class="metric-badge">${pd.impressions.toLocaleString()} imp</span>` : '',
          pd.clicks !== undefined ? `<span class="metric-badge ${pd.clicks === 0 ? 'metric-badge-critical' : ''}">${pd.clicks} clicks</span>` : ''
        ].filter(Boolean).join('');

        // Keywords count for summary header
        const kwCount = pd.keywords?.length || (pd.query ? 1 : 0);
        const kwSummary = kwCount > 0 ? `<span class="metric-badge">🔑 ${kwCount} keyword${kwCount !== 1 ? 's' : ''}</span>` : '';

        // Impact badge for summary header
        const impactBadge = pd.projectedClicks
          ? `<span class="impact-estimate" style="margin-left:0">📈 +${pd.projectedClicks} clicks/mo</span>`
          : '';

        // Keywords section — rich display for grouped cards with per-keyword metrics
        let keywordsHTML = '';
        if (pd.keywords?.length > 1) {
          keywordsHTML = `
            <div class="page-rec-keywords-list">
              <div class="keywords-list-title">🔑 ${pd.keywords.length} keywords ranking on this page:</div>
              ${pd.keywords.map(k => `
                <div class="keyword-row">
                  <span class="keyword-tag">"${escHtml(k.query)}"</span>
                  <span class="metric-badge">pos ${(k.position != null ? k.position.toFixed(1) : '?')}</span>
                  <span class="metric-badge">${k.impressions || 0} imp</span>
                </div>
              `).join('')}
            </div>
          `;
        } else if (pd.query) {
          keywordsHTML = `<div class="page-rec-keyword">🔑 "${escHtml(pd.query)}"</div>`;
        } else if (pd.keywords?.length === 1) {
          keywordsHTML = `<div class="page-rec-keyword">🔑 "${escHtml(pd.keywords[0].query)}" — pos ${(pd.keywords[0].position != null ? pd.keywords[0].position.toFixed(1) : '?')}, ${pd.keywords[0].impressions || 0} imp</div>`;
        }

        // What to do — clear numbered action steps
        const whatToDoHTML = pd.whatToDo?.length ? `
          <div class="action-steps-box">
            <div class="action-steps-title">✅ What to do:</div>
            ${pd.whatToDo.map((step, i) => `<div class="action-step-item"><strong>${i + 1}.</strong> ${escHtml(step)}</div>`).join('')}
          </div>
        ` : '';

        // Before/After title comparison
        const titleCompare = (pd.currentTitle || pd.suggestedTitle) ? `
          <div class="before-after">
            ${pd.currentTitle ? `
              <div class="before-box">
                <div class="ba-label">Current Title</div>
                <div class="ba-text">${escHtml(pd.currentTitle)}</div>
                <button class="copy-btn" onclick="copyText('${escHtml(pd.currentTitle).replace(/'/g, "\\'")}', this)">📋</button>
              </div>
            ` : `
              <div class="before-box">
                <div class="ba-label">Current Title</div>
                <div class="ba-text" style="opacity:0.6;font-style:italic">Not yet scanned — click "🔍 Scan My Pages" above to see your actual title</div>
              </div>
            `}
            ${pd.suggestedTitle ? `
              <div class="after-box">
                <div class="ba-label">${pd.currentTitle ? '✨ Suggested Title' : '✨ Suggested Title (template — scan pages for a tailored rewrite)'}</div>
                <div class="ba-text">${escHtml(pd.suggestedTitle)}</div>
                <button class="copy-btn" onclick="copyText('${escHtml(pd.suggestedTitle).replace(/'/g, "\\'")}', this)">📋 Copy</button>
              </div>
            ` : ''}
          </div>
        ` : '';

        // Before/After description comparison
        const descCompare = (pd.currentDescription || pd.suggestedDescription) ? `
          <div class="before-after" style="margin-top:0.5rem">
            ${pd.currentDescription ? `
              <div class="before-box">
                <div class="ba-label">Current Description</div>
                <div class="ba-text" style="font-size:0.85rem">${escHtml(pd.currentDescription.substring(0, 160))}</div>
              </div>
            ` : `
              <div class="before-box">
                <div class="ba-label">Meta Description</div>
                <div class="ba-text" style="opacity:0.6;font-style:italic">${escHtml(pd.descProblem || 'Not set — scan pages to check')}</div>
              </div>
            `}
            ${pd.suggestedDescription ? `
              <div class="after-box">
                <div class="ba-label">${pd.currentDescription ? '✨ Suggested Description' : '✨ Description Template'}</div>
                <div class="ba-text" style="font-size:0.85rem">${escHtml(pd.suggestedDescription.substring(0, 160))}</div>
                <button class="copy-btn" onclick="copyText('${escHtml(pd.suggestedDescription).replace(/'/g, "\\'")}', this)">📋 Copy</button>
              </div>
            ` : ''}
          </div>
        ` : '';

        // Problem diagnosis
        const problemHTML = pd.titleProblem || pd.problem
          ? `<div class="action-reason">💡 ${escHtml(pd.titleProblem || pd.problem)}</div>`
          : '';

        // Impact and effort badges
        const effortHTML = pd.effort
          ? `<span class="effort-badge effort-${pd.effort}">${pd.effort === 'low' ? '⚡' : pd.effort === 'medium' ? '🔧' : '🏗️'} ${escHtml(pd.effortTime || pd.effort)}</span>`
          : '';

        // Per-page lifecycle bar
        const subIdEsc = subId.replace(/'/g, "\\'");
        let pageLifecycleHTML = '';
        if (subStatus === 'generated' || subStatus === 'viewed') {
          pageLifecycleHTML = `
            <div class="rec-lifecycle-bar">
              <button class="rec-btn rec-btn-start" onclick="recAction('start', '${subIdEsc}', this)">🚀 Start Working</button>
              <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${subIdEsc}', this)">⏭ Skip This Page</button>
            </div>`;
        } else if (subStatus === 'acted') {
          pageLifecycleHTML = `
            <div class="rec-lifecycle-bar">
              <button class="rec-btn rec-btn-progress" onclick="recAddNote('${subIdEsc}', this)">📝 Add Note</button>
              <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${subIdEsc}', this)">✅ Mark Done</button>
              <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${subIdEsc}', this)">⏭ Skip</button>
            </div>`;
        } else if (subStatus === 'completed') {
          pageLifecycleHTML = `
            <div class="rec-lifecycle-bar">
              <span style="font-size:0.85rem;color:#15803d">✅ Completed — impact will be measured automatically</span>
            </div>`;
        } else if (subStatus === 'dismissed') {
          pageLifecycleHTML = `
            <div class="rec-lifecycle-bar">
              <span style="font-size:0.85rem;color:var(--text-light)">⏭ Skipped: ${escHtml(subStatusData?.reason || '')}</span>
              <button class="rec-btn rec-btn-start" onclick="recAction('start', '${subIdEsc}', this)" style="margin-left:auto">↩ Reopen</button>
            </div>`;
        }

        // Progress notes for this sub-task
        const subNotes = subStatusData?.progressNotes || [];
        const notesHTML = subNotes.length ? `
          <div class="rec-progress-notes">
            <div style="font-size:0.75rem;font-weight:600;color:var(--text-light);margin-bottom:0.3rem">📝 Notes</div>
            ${subNotes.map(note => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.addedAt || note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.text || note.note)}</span>
              </div>
            `).join('')}
          </div>
        ` : '';

        return `
          <div class="page-rec-card${doneClass}" data-page-status="${subStatus}">
            <div class="page-rec-toggle" onclick="togglePageCard(this)">
              <div class="page-rec-toggle-left">
                <span class="page-status-icon">${statusIcon}</span>
                ${pageLink}
              </div>
              <div class="page-rec-toggle-right">
                ${metricsBadges}
                ${kwSummary}
                ${impactBadge}
                ${effortHTML}
                <span class="page-rec-chevron">▸</span>
              </div>
            </div>
            <div class="page-rec-body">
              ${keywordsHTML}
              ${whatToDoHTML}
              ${titleCompare}
              ${descCompare}
              ${problemHTML}
              ${pageLifecycleHTML}
              ${notesHTML}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderAIRecommendations(recommendations, recStatusMap) {
  if (!recommendations?.length) return '';

  return recommendations.map(rec => {
    const status = recStatusMap.get(rec.id);
    const effectiveStatus = status?.status || 'generated';
    const statusClass = `rec-status-${effectiveStatus}`;
    const statusLabel = effectiveStatus === 'completed' ? '✅ Completed' :
                       effectiveStatus === 'acted' ? '🔧 In Progress' :
                       effectiveStatus === 'dismissed' ? '⏭ Dismissed' : '🆕 New';

    // Try to render page-specific details if the AI returned them
    const affectedPages = rec.affectedPages || [];
    const affectedKeywords = rec.affectedKeywords || [];
    const specificChange = rec.specificChange || '';

    // Build page detail cards from AI recommendation data
    let pageCardsHTML = '';
    if (affectedPages.length > 0 || specificChange) {
      const pageDetails = affectedPages.slice(0, 3).map(pageUrl => {
        const pagePath = typeof pageUrl === 'string' ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || pageUrl : '';
        return {
          url: typeof pageUrl === 'string' ? pageUrl : '',
          path: pagePath,
          query: affectedKeywords[0] || null,
          currentTitle: null,
          suggestedTitle: null,
          impressions: rec.currentMetrics?.impressions || 0,
          position: rec.currentMetrics?.position || 0,
          clicks: rec.currentMetrics?.clicks || 0,
          projectedClicks: rec.projectedImpact?.projectedValue ? Math.round(rec.projectedImpact.projectedValue * (rec.currentMetrics?.impressions || 0)) : 0,
          problem: rec.description || '',
          effort: rec.complexity || 'medium',
          effortTime: rec.timeToImplement || ''
        };
      });

      if (pageDetails.length > 0) {
        pageCardsHTML = renderPageDetailCards(pageDetails, rec.id, recStatusMap);
      }
    }

    // Specific change callout
    const specificChangeHTML = specificChange ? `
      <div class="action-reason" style="background:#eff6ff;padding:.75rem 1rem;border-radius:6px;border-left:3px solid var(--accent);margin:.5rem 0">
        <strong>🎯 Specific change:</strong> ${escHtml(specificChange)}
      </div>
    ` : '';

    // Evidence callout
    const evidenceHTML = rec.evidence ? `
      <div class="insight-evidence">📊 ${escHtml(rec.evidence)}</div>
    ` : '';

    return `
      <div class="insight-card severity-${rec.priority === 'critical' ? 'critical' : rec.priority === 'high' ? 'high' : rec.priority === 'medium' ? 'medium' : 'low'}" data-rec-status="${effectiveStatus}">
        <div class="insight-header">
          <div class="insight-title">${escHtml(rec.title || rec.recommendation)}</div>
          <div class="rec-status-badge ${statusClass}">${statusLabel}</div>
        </div>
        <div class="insight-why">${escHtml(rec.description || rec.rationale || rec.explanation || '')}</div>
        ${specificChangeHTML}
        ${pageCardsHTML}
        ${!pageCardsHTML && rec.implementation_steps?.length ? `
          <div class="insight-actions">
            ${rec.implementation_steps.slice(0, 4).map(step => `<div class="action-step">• ${escHtml(step)}</div>`).join('')}
          </div>
        ` : ''}
        ${evidenceHTML}
        ${rec.projectedImpact?.metric ? `
          <div class="page-rec-footer" style="margin-top:.5rem">
            <span class="impact-estimate">📈 ${escHtml(rec.projectedImpact.metric)}: ${(rec.projectedImpact.currentValue || 0)} → ${(rec.projectedImpact.projectedValue || '?')}</span>
            ${rec.complexity ? `<span class="effort-badge effort-${rec.complexity === 'low' ? 'low' : rec.complexity === 'high' ? 'high' : 'medium'}">${rec.complexity === 'low' ? '⚡' : rec.complexity === 'high' ? '🏗️' : '🔧'} ${escHtml(rec.timeToImplement || rec.complexity)}</span>` : ''}
          </div>
        ` : ''}
        <div class="rec-lifecycle-bar">
          ${effectiveStatus === 'generated' || effectiveStatus === 'viewed' ? `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${rec.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          ` : effectiveStatus === 'acted' ? `
            <button class="rec-btn rec-btn-progress" onclick="recAddNote('${rec.id}', this)">📝 Add Note</button>
            <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${rec.id}', this)">✅ Mark Complete</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          ` : effectiveStatus === 'completed' ? `
            <button class="rec-btn" style="background:#f0fdf4;color:#15803d;border-color:#bbf7d0;cursor:pointer" onclick="viewTimeline('${rec.id}', this)">📊 View Impact</button>
            <span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact measured at 7, 14, 28 days</span>
          ` : effectiveStatus === 'dismissed' ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ${escHtml(status?.reason || 'not specified')}</span>
          ` : `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${rec.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          `}
        </div>
        ${status?.progressNotes?.length ? `
          <div class="rec-progress-notes">
            <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
            ${status.progressNotes.map(note => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.note)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function renderContentAuditSection(contentInsights, contentAudit) {
  if (!contentInsights?.pages?.length) return '';

  return `
    <div class="content-audit-section">
      <h3>🔍 Content Audit Results</h3>
      <div class="content-audit-summary">
        <p>Analyzed ${contentInsights.pages.length} pages for SEO opportunities</p>
      </div>
      <div class="content-audit-pages">
        ${contentInsights.pages.slice(0, 5).map(page => `
          <div class="content-audit-page">
            <div class="content-audit-header" onclick="this.nextElementSibling.classList.toggle('open')">
              <span class="content-audit-url">${escHtml(page.url)}</span>
              <span class="content-audit-chevron">▼</span>
            </div>
            <div class="content-audit-details">
              ${page.issues?.map(issue => `
                <div class="content-issue severity-${issue.severity}">
                  <strong>${escHtml(issue.title)}</strong>: ${escHtml(issue.description)}
                  ${issue.suggestion ? `<br><em>Suggestion: ${escHtml(issue.suggestion)}</em>` : ''}
                </div>
              `).join('') || '<p>No issues found</p>'}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderContentCTABanner() {
  return `
    <div class="content-cta">
      <h3>Want hyper-specific SEO recommendations for your actual pages?</h3>
      <p>Get detailed analysis of your content, including title optimization, meta description improvements, and content gap identification.</p>
      <button class="btn btn-primary" onclick="triggerContentCrawl()">🔍 Scan My Website Pages</button>
    </div>
  `;
}

// ══════════════════════════════════════════════════════════════════════════════
// Inlined assets for Cloudflare Workers (no filesystem access)
// These functions return the CSS and JS as strings to be embedded in the HTML.
// The separate dashboard/dashboard.css and dashboard/dashboard.js files remain
// as source-of-truth for development, but the deployed worker uses these inlined
// versions since CF Workers cannot read files at runtime.
// ══════════════════════════════════════════════════════════════════════════════

function getDashboardCSS() {
  return `:root{--bg:#f8fafc;--card:#fff;--border:#e2e8f0;--text:#1e293b;--text-light:#64748b;--accent:#3b82f6;--green:#22c55e;--red:#ef4444;--yellow:#f59e0b;--radius:12px;--shadow:0 1px 3px rgba(0,0,0,.08),0 1px 2px rgba(0,0,0,.06)}*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',sans-serif;background:var(--bg);color:var(--text);line-height:1.5}.dashboard{max-width:1200px;margin:0 auto;padding:20px}.header{background:linear-gradient(135deg,#3b82f6 0%,#8b5cf6 100%);color:#fff;padding:2rem;border-radius:var(--radius);margin-bottom:1.5rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem}.header h1{font-size:1.5rem;font-weight:700}.header .meta,.header .site-info{font-size:.85rem;opacity:.85}.header-controls{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}.header-buttons{display:flex;gap:.5rem;flex-wrap:wrap}.section{background:var(--card);border-radius:var(--radius);border:1px solid var(--border);padding:1.5rem;margin-bottom:1.5rem;box-shadow:var(--shadow)}.section-title{font-size:1.1rem;font-weight:600;margin-bottom:1rem;display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none}.section-title::after{content:'▼';font-size:.65rem;margin-left:auto;transition:transform .2s;color:var(--text-light);flex-shrink:0}.section-title.collapsed::after{transform:rotate(-90deg)}.section-title:hover{color:var(--accent)}.section-body{overflow:hidden;transition:max-height .3s ease}.section-body.collapsed{max-height:0!important;padding-top:0;padding-bottom:0}.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem}.grid-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:1.5rem}@media(max-width:768px){.grid-2,.grid-3{grid-template-columns:1fr}}.svg-container{overflow-x:auto}.svg-container svg{max-width:100%;height:auto}.chart-canvas{position:relative;width:100%;max-height:450px}.alert-list{list-style:none}.alert-item{display:flex;align-items:flex-start;gap:10px;padding:.75rem 0;border-bottom:1px solid var(--border)}.alert-item:last-child{border-bottom:none}.alert-badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:.75rem;font-weight:600;white-space:nowrap}.severity-critical{background:#fee2e2;color:#dc2626}.severity-warning{background:#fef3c7;color:#d97706}.severity-opportunity{background:#dcfce7;color:#16a34a}.severity-info{background:#e0f2fe;color:#0284c7}.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:1rem;margin-bottom:1.5rem}.kpi-card{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:1rem;text-align:center;box-shadow:var(--shadow)}.kpi-icon{font-size:1.3rem;margin-bottom:4px}.kpi-value{font-size:1.5rem;font-weight:700;color:var(--text)}.kpi-label{font-size:.75rem;color:var(--text-light);margin-top:2px}.kpi-trend{font-size:.85rem;margin-top:2px}.tab-bar{display:flex;gap:4px;margin-bottom:1rem;border-bottom:2px solid var(--border)}.tab{padding:.5rem 1rem;cursor:pointer;border:none;background:none;font-size:.9rem;color:var(--text-light);border-bottom:2px solid transparent;margin-bottom:-2px;transition:all .2s}.tab.active{color:var(--accent);border-bottom-color:var(--accent);font-weight:600}.tab:hover{color:var(--text)}.tab-content{display:none}.tab-content.active{display:block}.action-plan{display:grid;gap:1rem}.action-category{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:1.5rem;box-shadow:var(--shadow)}.action-category-title{font-size:1.1rem;font-weight:600;color:var(--text);margin-bottom:1rem;display:flex;align-items:center;gap:.5rem}.action-item{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:1rem;margin-bottom:.75rem;transition:all .2s}.action-item:hover{border-color:var(--accent);box-shadow:0 2px 8px rgba(59,130,246,.1)}.action-header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:.75rem}.action-title{font-weight:600;color:var(--text);margin-bottom:.25rem}.action-meta{display:flex;gap:.5rem;align-items:center;font-size:.8rem}.action-priority{padding:2px 8px;border-radius:12px;font-weight:600;text-transform:uppercase;font-size:.7rem}.priority-high{background:#fee2e2;color:#dc2626}.priority-medium{background:#fef3c7;color:#d97706}.priority-low{background:#dcfce7;color:#16a34a}.action-impact{background:#e0f2fe;color:#0284c7;padding:2px 8px;border-radius:12px;font-weight:600;font-size:.7rem}.action-steps{margin:.75rem 0}.action-step{display:flex;align-items:flex-start;gap:.5rem;margin-bottom:.5rem;font-size:.9rem;color:var(--text-light)}.action-step-number{background:var(--accent);color:#fff;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.8rem;font-weight:600;flex-shrink:0;margin-top:1px}.action-outcome{background:#f0f9ff;border-left:3px solid var(--accent);padding:.75rem;margin-top:.75rem;font-size:.9rem;color:var(--text)}.action-outcome strong{color:var(--accent)}.rec-lifecycle-bar{display:flex;gap:.5rem;align-items:center;margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--border);flex-wrap:wrap}.rec-btn{padding:5px 14px;border-radius:6px;cursor:pointer;font-size:.8rem;font-weight:600;border:1px solid;transition:all .2s;display:inline-flex;align-items:center;gap:4px}.rec-btn:hover{transform:translateY(-1px);box-shadow:0 2px 6px rgba(0,0,0,.1)}.rec-btn:disabled{opacity:.5;cursor:not-allowed;transform:none;box-shadow:none}.rec-btn-start{background:#eff6ff;color:#1d4ed8;border-color:#bfdbfe}.rec-btn-start:hover{background:#dbeafe}.rec-btn-progress{background:#fefce8;color:#a16207;border-color:#fde68a}.rec-btn-progress:hover{background:#fef9c3}.rec-btn-complete{background:#f0fdf4;color:#15803d;border-color:#bbf7d0}.rec-btn-complete:hover{background:#dcfce7}.rec-btn-dismiss{background:#fef2f2;color:#991b1b;border-color:#fecaca;font-weight:400}.rec-btn-dismiss:hover{background:#fee2e2}.rec-status-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:12px;font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.03em}.rec-status-generated{background:#f1f5f9;color:#64748b}.rec-status-viewed{background:#ede9fe;color:#7c3aed}.rec-status-acted{background:#dbeafe;color:#1d4ed8}.rec-status-completed{background:#dcfce7;color:#15803d}.rec-status-dismissed{background:#f1f5f9;color:#94a3b8}.rec-status-expired{background:#fef2f2;color:#dc2626}.rec-progress-notes{margin-top:.5rem;padding:.5rem .75rem;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:0 6px 6px 0;font-size:.85rem}.rec-progress-note{display:flex;gap:.5rem;margin-bottom:.3rem;color:var(--text)}.rec-progress-note:last-child{margin-bottom:0}.rec-note-time{color:var(--text-light);font-size:.75rem;white-space:nowrap}.rec-impact-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:12px;font-size:.7rem;font-weight:700}.rec-impact-positive{background:#dcfce7;color:#15803d}.rec-impact-neutral{background:#f1f5f9;color:#64748b}.rec-impact-pending{background:#fefce8;color:#a16207}.lifecycle-funnel{display:flex;align-items:center;gap:4px;margin:1rem 0;flex-wrap:wrap}.funnel-stage{display:flex;flex-direction:column;align-items:center;padding:.75rem 1rem;background:var(--card);border:1px solid var(--border);border-radius:8px;min-width:80px;text-align:center}.funnel-stage-active{border-color:var(--accent);background:#eff6ff}.funnel-count{font-size:1.3rem;font-weight:700;color:var(--text)}.funnel-label{font-size:.7rem;color:var(--text-light);margin-top:2px}.funnel-arrow{color:var(--text-light);font-size:1.2rem}.timestamp{font-size:.75rem;color:var(--text-light);text-align:right;margin-top:1rem}.exec-summary{background:linear-gradient(135deg,#1e293b 0%,#334155 100%);color:#f8fafc;border-radius:var(--radius);padding:2rem;margin-bottom:1.5rem}.exec-summary h2{font-size:1.2rem;font-weight:700;margin-bottom:1rem;display:flex;align-items:center;gap:.5rem}.exec-verdict{font-size:1.05rem;line-height:1.7;margin-bottom:1.25rem;color:#e2e8f0}.exec-verdict strong{color:#fbbf24}.exec-verdict .metric-highlight{color:#f87171;font-weight:700}.exec-verdict .metric-positive{color:#4ade80;font-weight:700}.exec-findings{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:1rem}.exec-finding{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:1rem}.exec-finding-icon{font-size:1.3rem;margin-bottom:.5rem}.exec-finding-title{font-weight:600;font-size:.95rem;margin-bottom:.25rem}.exec-finding-detail{font-size:.85rem;color:#94a3b8;line-height:1.5}.exec-finding-detail strong{color:#fbbf24}.insight-card{background:#fff;border:1px solid var(--border);border-left:4px solid var(--accent);border-radius:8px;padding:1.25rem;margin-bottom:1rem}.insight-card.severity-critical{border-left-color:#ef4444}.insight-card.severity-high{border-left-color:#f59e0b}.insight-card.severity-medium{border-left-color:#3b82f6}.insight-card.severity-low{border-left-color:#22c55e}.insight-header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:.5rem}.insight-title{font-size:1rem;font-weight:700;color:var(--text)}.insight-severity{font-size:.7rem;font-weight:700;text-transform:uppercase;padding:2px 8px;border-radius:12px;white-space:nowrap}.insight-why{font-size:.9rem;color:var(--text-light);margin-bottom:.75rem;line-height:1.6}.insight-actions{background:#f8fafc;border-radius:6px;padding:.75rem 1rem}.insight-actions-title{font-size:.8rem;font-weight:600;color:var(--text);margin-bottom:.5rem;text-transform:uppercase;letter-spacing:.05em}.insight-action-item{display:flex;align-items:flex-start;gap:.5rem;margin-bottom:.4rem;font-size:.9rem;color:var(--text);line-height:1.5}.insight-action-bullet{color:var(--accent);font-weight:700;flex-shrink:0;margin-top:1px}.insight-evidence{font-size:.8rem;color:var(--text-light);margin-top:.75rem;font-style:italic}.page-recommendations{display:grid;gap:.75rem;margin:.75rem 0}.page-rec-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;transition:border-color .2s}.page-rec-card:hover{border-color:var(--accent)}.page-rec-card.page-rec-done{border-left:3px solid #22c55e;opacity:.75}.page-rec-card.page-rec-dismissed{border-left:3px solid #94a3b8;opacity:.6}.page-rec-toggle{display:flex;justify-content:space-between;align-items:center;padding:.75rem 1rem;cursor:pointer;user-select:none;gap:.5rem;flex-wrap:wrap}.page-rec-toggle:hover{background:#f1f5f9}.page-rec-toggle-left{display:flex;align-items:center;gap:.5rem;flex:1;min-width:0}.page-rec-toggle-right{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}.page-status-icon{font-size:1rem;flex-shrink:0}.page-rec-chevron{font-size:.8rem;color:var(--text-light);transition:transform .2s;flex-shrink:0;margin-left:.25rem}.page-rec-card.page-rec-open .page-rec-chevron{transform:rotate(90deg)}.page-rec-body{display:none;padding:0 1rem 1rem;border-top:1px solid var(--border)}.page-rec-card.page-rec-open .page-rec-body{display:block}.page-rec-url{font-weight:600;color:var(--accent);text-decoration:none;font-size:.95rem;word-break:break-all;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.page-rec-url:hover{text-decoration:underline}.page-rec-metrics{display:flex;gap:.4rem;flex-wrap:wrap}.page-progress-summary{margin-top:.75rem;padding:.75rem 1rem;background:#f8fafc;border-radius:8px;border:1px solid var(--border)}.page-progress-bar-track{height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden;margin-bottom:.5rem}.page-progress-bar-fill{height:100%;background:linear-gradient(90deg,#22c55e,#4ade80);border-radius:3px;transition:width .3s ease}.page-progress-text{font-size:.85rem;color:var(--text-light)}.metric-badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:.7rem;font-weight:600;background:#f1f5f9;color:#475569}.metric-badge-critical{background:#fee2e2;color:#dc2626}.page-rec-keyword{font-size:.85rem;color:var(--text-light);margin-bottom:.5rem}.page-rec-footer{display:flex;gap:.75rem;align-items:center;margin-top:.75rem;flex-wrap:wrap}.effort-badge{display:inline-block;padding:2px 10px;border-radius:12px;font-size:.75rem;font-weight:600}.effort-low{background:#dcfce7;color:#15803d}.effort-medium{background:#fef3c7;color:#a16207}.effort-high{background:#fee2e2;color:#dc2626}.page-rec-keywords-list{margin:.5rem 0}.keywords-list-title{font-size:.8rem;font-weight:600;color:var(--text-light);margin-bottom:.4rem}.keyword-row{display:flex;align-items:center;gap:.4rem;margin-bottom:.3rem;flex-wrap:wrap}.keyword-tag{font-size:.85rem;color:var(--text);background:#f0f9ff;padding:2px 8px;border-radius:4px;border:1px solid #bfdbfe}.action-steps-box{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:.75rem 1rem;margin:.75rem 0}.action-steps-title{font-weight:700;font-size:.85rem;color:#15803d;margin-bottom:.5rem}.action-step-item{font-size:.85rem;color:var(--text);margin-bottom:.3rem;padding-left:.25rem;line-height:1.5}.content-audit-card{background:#fff;border:1px solid var(--border);border-radius:var(--radius);margin-bottom:1rem;overflow:hidden;transition:box-shadow .2s}.content-audit-card:hover{box-shadow:0 4px 12px rgba(0,0,0,.08)}.content-audit-header{display:flex;justify-content:space-between;align-items:center;padding:1rem 1.25rem;cursor:pointer;user-select:none}.content-audit-header:hover{background:#f8fafc}.content-audit-url{font-weight:600;font-size:.95rem;color:var(--accent);word-break:break-all}.content-audit-badges{display:flex;gap:.5rem;align-items:center;flex-shrink:0;margin-left:1rem}.content-audit-badge{font-size:.7rem;font-weight:700;padding:2px 8px;border-radius:12px;white-space:nowrap}.content-audit-body{display:none;padding:0 1.25rem 1.25rem;border-top:1px solid var(--border)}.content-audit-body.open{display:block}.before-after{display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin:.75rem 0}@media(max-width:768px){.before-after{grid-template-columns:1fr}}.before-box,.after-box{border-radius:8px;padding:.75rem 1rem;font-size:.9rem;line-height:1.5;position:relative}.before-box{background:#fef2f2;border:1px solid #fecaca;color:#991b1b}.after-box{background:#f0fdf4;border:1px solid #bbf7d0;color:#166534}.ba-label{font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:.25rem;opacity:.7}.ba-text{word-break:break-word}.copy-btn{position:absolute;top:6px;right:6px;background:rgba(0,0,0,.05);border:none;border-radius:4px;padding:2px 8px;font-size:.7rem;cursor:pointer;opacity:0;transition:opacity .2s}.before-box:hover .copy-btn,.after-box:hover .copy-btn{opacity:1}.copy-btn:hover{background:rgba(0,0,0,.1)}.impact-estimate{display:inline-block;background:#e0f2fe;color:#0369a1;padding:2px 8px;border-radius:12px;font-size:.75rem;font-weight:600;margin-left:.5rem}.action-reason{font-size:.85rem;color:var(--text-light);margin-top:.5rem;line-height:1.5}.filter-bar{display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:1rem;align-items:center}.filter-btn{padding:4px 12px;border:1px solid var(--border);border-radius:20px;background:var(--card);cursor:pointer;font-size:.8rem;transition:all .2s}.filter-btn.active{background:var(--accent);color:#fff;border-color:var(--accent)}.filter-btn:hover{border-color:var(--accent)}.search-input{padding:6px 12px;border:1px solid var(--border);border-radius:20px;font-size:.85rem;outline:none;width:200px;transition:border-color .2s}.search-input:focus{border-color:var(--accent)}.admin-btn{padding:.5rem 1.2rem;border-radius:8px;cursor:pointer;font-size:.9rem;font-weight:600;border:1px solid;transition:all .2s}.admin-btn-crawl{background:rgba(255,255,255,.95);color:#1d4ed8;border-color:rgba(255,255,255,.5);box-shadow:0 0 12px rgba(255,255,255,.3)}.admin-btn-crawl:hover{background:#fff;transform:translateY(-1px);box-shadow:0 2px 16px rgba(255,255,255,.4)}.admin-btn-reset{background:rgba(255,255,255,.15);color:rgba(255,255,255,.9);border-color:rgba(255,255,255,.3)}.admin-btn-reset:hover{background:rgba(255,255,255,.25)}.admin-btn:disabled{opacity:.5;cursor:not-allowed}.geo-table{width:100%;border-collapse:collapse;margin-top:1rem;font-size:.9rem}.geo-table th{text-align:left;padding:.5rem;border-bottom:2px solid var(--border);color:var(--text-light);font-weight:600}.geo-table td{padding:.5rem;border-bottom:1px solid var(--border)}.modal-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:1000;align-items:center;justify-content:center}.modal-overlay.open{display:flex}.modal{background:var(--card);border-radius:var(--radius);padding:2rem;max-width:500px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,.3)}.modal h3{margin-bottom:1rem}.modal-actions{display:flex;gap:.5rem;margin-top:1.5rem;justify-content:flex-end}.modal-btn{padding:.5rem 1.5rem;border-radius:6px;cursor:pointer;font-size:.9rem;font-weight:600;border:1px solid var(--border)}.modal-btn-cancel{background:var(--card);color:var(--text)}.modal-btn-danger{background:#dc2626;color:#fff;border-color:#dc2626}.modal-btn-danger:hover{background:#b91c1c}.reset-options{margin:1rem 0}.reset-option{display:flex;align-items:center;gap:.5rem;padding:.5rem 0;font-size:.9rem}.reset-option input{accent-color:#dc2626}.chevron{font-size:.8rem;transition:transform .2s;flex-shrink:0}.chevron.open{transform:rotate(90deg)}.funnel-stage{cursor:pointer;transition:transform .15s,box-shadow .15s}.funnel-stage:hover{transform:translateY(-2px);box-shadow:0 4px 12px rgba(59,130,246,.15)}`;
}

function getDashboardJS() {
  return `// Dashboard JS — Inlined for Cloudflare Workers
document.querySelectorAll('.tab').forEach(tab=>{tab.addEventListener('click',()=>{const parent=tab.closest('.section');parent.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));parent.querySelectorAll('.tab-content').forEach(c=>c.classList.remove('active'));tab.classList.add('active');const target=document.getElementById(tab.dataset.tab);if(target)target.classList.add('active')})});
function toggleSection(titleEl){const body=titleEl.nextElementSibling;if(!body||!body.classList.contains('section-body'))return;const isCollapsed=body.classList.contains('collapsed');if(isCollapsed){body.classList.remove('collapsed');body.style.maxHeight=body.scrollHeight+'px';titleEl.classList.remove('collapsed');setTimeout(()=>{body.style.maxHeight='none'},300)}else{body.style.maxHeight=body.scrollHeight+'px';requestAnimationFrame(()=>{body.classList.add('collapsed');titleEl.classList.add('collapsed')})}}
document.querySelectorAll('.collapsible-trigger').forEach(trigger=>{trigger.addEventListener('click',()=>{const targetId=trigger.dataset.collapse;const body=document.getElementById(targetId);if(!body)return;const isCollapsed=body.classList.contains('collapsed');if(isCollapsed){body.classList.remove('collapsed');body.style.maxHeight=body.scrollHeight+'px';trigger.classList.remove('collapsed')}else{body.style.maxHeight=body.scrollHeight+'px';requestAnimationFrame(()=>{body.classList.add('collapsed');trigger.classList.add('collapsed')})}})});
document.querySelectorAll('.content-audit-header').forEach(header=>{header.addEventListener('click',()=>{const body=header.nextElementSibling;const chevron=header.querySelector('.chevron');if(!body)return;body.classList.toggle('open');if(chevron)chevron.classList.toggle('open')})});
function filterInsights(severity){document.querySelectorAll('.action-plan-filters .filter-btn').forEach(b=>{b.classList.toggle('active',b.dataset.filter===severity)});document.querySelectorAll('#action-plan-list .insight-card').forEach(card=>{if(severity==='all'){card.style.display=''}else{card.style.display=card.classList.contains('severity-'+severity)?'':'none'}})}
function searchInsights(query){const q=query.toLowerCase();document.querySelectorAll('#action-plan-list .insight-card').forEach(card=>{card.style.display=card.textContent.toLowerCase().includes(q)?'':'none'});document.querySelectorAll('.action-plan-filters .filter-btn').forEach(b=>{b.classList.toggle('active',b.dataset.filter==='all')})}
function copyText(text,btn){navigator.clipboard.writeText(text).then(()=>{const original=btn.textContent;btn.textContent='✓ Copied';setTimeout(()=>{btn.textContent=original},1500)}).catch(()=>{const ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand('copy');document.body.removeChild(ta);const original=btn.textContent;btn.textContent='✓ Copied';setTimeout(()=>{btn.textContent=original},1500)})}
function togglePageCard(toggleEl){const card=toggleEl.closest('.page-rec-card');if(!card)return;card.classList.toggle('page-rec-open');event?.stopPropagation()}
function updatePageProgress(card){const insightCard=card.closest('.insight-card');if(!insightCard)return;const allCards=insightCard.querySelectorAll('.page-rec-card');const total=allCards.length;let done=0,inProg=0,dismissed=0;allCards.forEach(c=>{const s=c.dataset.pageStatus;if(s==='completed')done++;else if(s==='acted')inProg++;else if(s==='dismissed')dismissed++});const remaining=total-done-dismissed;const pct=Math.round((done/total)*100);const bar=insightCard.querySelector('.page-progress-summary');if(bar){bar.querySelector('.page-progress-bar-fill').style.width=pct+'%';const txt=bar.querySelector('.page-progress-text');if(done===total){txt.textContent='🎉 All pages done!'}else{let msg='✅ '+done+'/'+total+' pages completed';if(inProg>0)msg+=' · 🔧 '+inProg+' in progress';if(remaining>0)msg+=' · '+remaining+' remaining';txt.textContent=msg}}}
async function triggerContentCrawl(){const btn=event?.target||document.querySelector('button[onclick*="triggerContentCrawl"]');if(!btn){alert('Could not find scan button');return}const originalText=btn.textContent;btn.disabled=true;btn.textContent='⏳ Scanning your pages...';try{const resp=await fetch('/dashboard/crawl-content',{method:'POST',headers:{'Content-Type':'application/json'}});if(!resp.ok)throw new Error('HTTP '+resp.status+': '+resp.statusText);const result=await resp.json();if(result.success&&(result.pagesAnalyzed||0)>0){btn.textContent='✅ '+result.pagesAnalyzed+' pages scanned! Reloading...';btn.style.background='#dcfce7';btn.style.color='#16a34a';btn.style.borderColor='#bbf7d0';setTimeout(()=>location.reload(),2000)}else if(result.success&&(result.pagesAnalyzed||0)===0){btn.textContent='⚠️ 0 pages scanned';btn.style.background='#fef3c7';btn.style.color='#a16207';btn.style.borderColor='#fde68a';const msg=result.pagesFailed>0?result.pagesFailed+' page(s) failed to load. ':'';alert(msg+'No pages were scanned successfully. Try clicking "Pull Fresh Data" first to load GSC data, then scan again.');btn.disabled=false;setTimeout(()=>{btn.textContent=originalText;btn.style.background='';btn.style.color='';btn.style.borderColor=''},3000)}else{throw new Error(result.error||'Unknown error')}}catch(e){alert('Scan failed: '+e.message);btn.disabled=false;btn.textContent=originalText;console.error('Scan error:',e)}}
async function triggerAnalysis(){const btn=event?.target||document.querySelector('button[onclick*="triggerAnalysis"]');if(!btn){alert('Button not found');return}const originalText=btn.textContent;btn.disabled=true;btn.textContent='⏳ Pulling data from GSC, Bing, Cloudflare...';try{const resp=await fetch('/dashboard/trigger-analysis',{method:'POST',headers:{'Content-Type':'application/json'}});if(!resp.ok)throw new Error('HTTP '+resp.status+': '+resp.statusText);const result=await resp.json();if(result.success){const parts=['✅ Done!'];if(result.hasData)parts.push('Data refreshed.');if(result.hasRecommendations)parts.push('New AI recs generated.');parts.push('Reloading...');btn.textContent=parts.join(' ');btn.style.background='#dcfce7';btn.style.color='#16a34a';btn.style.borderColor='#bbf7d0';setTimeout(()=>location.reload(),3000)}else{throw new Error(result.error||'Unknown error')}}catch(e){alert('Analysis failed: '+e.message);btn.disabled=false;btn.textContent=originalText;console.error('Analysis error:',e)}}
function openResetModal(){document.getElementById('reset-modal').classList.add('open')}
function closeResetModal(){document.getElementById('reset-modal').classList.remove('open');document.getElementById('reset-status').style.display='none'}
async function executeReset(){const scopes=Array.from(document.querySelectorAll('input[name="reset-scope"]:checked')).map(c=>c.value);if(scopes.length===0){alert('Select at least one category to reset.');return}if(!confirm('Are you sure you want to reset the selected data? This cannot be undone.'))return;const statusEl=document.getElementById('reset-status');const btn=document.getElementById('reset-confirm-btn');if(!statusEl||!btn){alert('Modal elements not found');return}btn.disabled=true;statusEl.style.display='block';statusEl.textContent='⏳ Resetting...';statusEl.style.color='var(--text-light)';try{const resp=await fetch('/dashboard/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scopes})});if(!resp.ok)throw new Error('HTTP '+resp.status+': '+resp.statusText);const result=await resp.json();if(result.success){statusEl.textContent='✅ Reset complete! '+(result.deleted||0)+' items removed. Reloading...';statusEl.style.color='#16a34a';setTimeout(()=>location.reload(),2000)}else{throw new Error(result.error||'Unknown error')}}catch(e){statusEl.textContent='❌ Reset failed: '+e.message;statusEl.style.color='#dc2626';btn.disabled=false;console.error('Reset error:',e)}}
(function(){const resetModal=document.getElementById('reset-modal');if(resetModal){resetModal.addEventListener('click',e=>{if(e.target===e.currentTarget)closeResetModal()})}})();
function toggleTheme(){const isDark=document.documentElement.getAttribute('data-theme')==='dark';const newTheme=isDark?'light':'dark';document.documentElement.setAttribute('data-theme',newTheme);localStorage.setItem('dashboard-theme',newTheme)}
(function(){const savedTheme=localStorage.getItem('dashboard-theme')||'light';document.documentElement.setAttribute('data-theme',savedTheme)})();
async function recAction(action,recId,btn){const originalText=btn.textContent;btn.disabled=true;btn.textContent='⏳...';const isPageTask=recId.includes('::page-');const card=isPageTask?btn.closest('.page-rec-card'):btn.closest('.action-item')||btn.closest('.insight-card');const cardTitle=card?(card.querySelector('.action-title')||card.querySelector('.insight-title')||card.querySelector('.page-rec-url'))?.textContent:'';try{let body={};if(action==='complete'){const notes=prompt('Completion notes (what did you do?):');if(notes===null){btn.disabled=false;btn.textContent=originalText;return}body={notes}}else if(action==='dismiss'){const reason=prompt('Why are you skipping this?');if(reason===null){btn.disabled=false;btn.textContent=originalText;return}body={reason}}else if(action==='start'){const desc=prompt('Brief description of what you plan to do (optional):')||'Started from dashboard';body={description:desc,title:cardTitle}}const resp=await fetch('/dashboard/actions/'+action+'/'+encodeURIComponent(recId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!resp.ok)throw new Error('HTTP '+resp.status+': '+resp.statusText);const result=await resp.json();if(result.success){if(isPageTask&&card){const statusMap={start:'acted',complete:'completed',dismiss:'dismissed'};const iconMap={start:'🔧',complete:'✅',dismiss:'⏭'};const newStatus=statusMap[action];card.dataset.pageStatus=newStatus;const statusIcon=card.querySelector('.page-status-icon');if(statusIcon)statusIcon.textContent=iconMap[action];card.classList.remove('page-rec-done','page-rec-dismissed');if(newStatus==='completed')card.classList.add('page-rec-done');if(newStatus==='dismissed')card.classList.add('page-rec-dismissed');const bar=card.querySelector('.rec-lifecycle-bar');if(bar){if(action==='complete'){bar.innerHTML='<span style=\"font-size:0.85rem;color:#15803d\">✅ Completed — impact will be measured automatically</span>'}else if(action==='dismiss'){bar.innerHTML='<span style=\"font-size:0.85rem;color:var(--text-light)\">⏭ Skipped: '+escHtmlJS(body.reason||'')+'</span><button class=\"rec-btn rec-btn-start\" onclick=\"recAction(\\'start\\',\\''+recId.replace(/'/g,\"\\\\'\")+'\\'  ,this)\" style=\"margin-left:auto\">↩ Reopen</button>'}else if(action==='start'){bar.innerHTML='<button class=\"rec-btn rec-btn-progress\" onclick=\"recAddNote(\\''+recId.replace(/'/g,\"\\\\'\")+'\\'  ,this)\">📝 Add Note</button><button class=\"rec-btn rec-btn-complete\" onclick=\"recAction(\\'complete\\',\\''+recId.replace(/'/g,\"\\\\'\")+'\\'  ,this)\">✅ Mark Done</button><button class=\"rec-btn rec-btn-dismiss\" onclick=\"recAction(\\'dismiss\\',\\''+recId.replace(/'/g,\"\\\\'\")+'\\'  ,this)\">⏭ Skip</button>'}}updatePageProgress(card)}else if(card){const badge=card.querySelector('.rec-status-badge');const statusMap={start:'acted',complete:'completed',dismiss:'dismissed'};const labelMap={start:'🔧 In Progress',complete:'✅ Completed',dismiss:'⏭ Dismissed'};const newStatus=statusMap[action];if(badge){badge.className='rec-status-badge rec-status-'+newStatus;badge.textContent=labelMap[action]}card.dataset.recStatus=newStatus;const bar=card.querySelector('.rec-lifecycle-bar');if(bar){if(action==='complete'){bar.innerHTML='<span style=\"font-size:0.8rem;color:var(--text-light)\">🎯 Impact will be measured at 7, 14, and 28 days</span>';card.style.opacity='0.7'}else if(action==='dismiss'){bar.innerHTML='<span style=\"font-size:0.8rem;color:var(--text-light)\">Dismissed: '+escHtmlJS(body.reason||'not specified')+'</span>';card.style.opacity='0.7'}else if(action==='start'){bar.innerHTML='<button class=\"rec-btn rec-btn-progress\" onclick=\"recAddNote(\\''+recId+'\\',this)\">📝 Add Note</button><button class=\"rec-btn rec-btn-complete\" onclick=\"recAction(\\'complete\\',\\''+recId+'\\',this)\">✅ Mark Complete</button><button class=\"rec-btn rec-btn-dismiss\" onclick=\"recAction(\\'dismiss\\',\\''+recId+'\\',this)\">⏭ Dismiss</button>'}}if(result.message){const msg=document.createElement('div');msg.style.cssText='font-size:0.8rem;color:#15803d;padding:0.5rem;background:#f0fdf4;border-radius:6px;margin-top:0.5rem';msg.textContent='✓ '+result.message;card.appendChild(msg);setTimeout(()=>msg.remove(),5000)}}}else{alert('Action failed: '+(result.error||'Unknown error'));btn.disabled=false;btn.textContent=originalText}}catch(e){alert('Error: '+e.message);btn.disabled=false;btn.textContent=originalText}}
async function recAddNote(recId,btn){const note=prompt('Add a progress note:');if(!note)return;const originalText=btn.textContent;btn.disabled=true;btn.textContent='⏳...';try{const resp=await fetch('/dashboard/actions/progress/'+encodeURIComponent(recId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({note})});if(!resp.ok)throw new Error('HTTP '+resp.status+': '+resp.statusText);const result=await resp.json();if(result.success){const isPageTask=recId.includes('::page-');const card=isPageTask?btn.closest('.page-rec-card'):btn.closest('.action-item')||btn.closest('.insight-card');let notesContainer=card.querySelector('.rec-progress-notes');if(!notesContainer){notesContainer=document.createElement('div');notesContainer.className='rec-progress-notes';notesContainer.innerHTML='<div style="font-size:0.75rem;font-weight:600;color:var(--text-light);margin-bottom:0.3rem">📝 Progress Notes</div>';const outcome=card.querySelector('.action-outcome')||card.querySelector('.insight-evidence');if(outcome){outcome.after(notesContainer)}else{const steps=card.querySelector('.action-steps')||card.querySelector('.insight-actions');if(steps)steps.after(notesContainer)}}const noteEl=document.createElement('div');noteEl.className='rec-progress-note';noteEl.innerHTML='<span class="rec-note-time">just now</span><span>'+escHtmlJS(note)+'</span>';notesContainer.appendChild(noteEl);btn.disabled=false;btn.textContent=originalText}else{alert('Failed to add note: '+(result.error||'Unknown'));btn.disabled=false;btn.textContent=originalText}}catch(e){alert('Error: '+e.message);btn.disabled=false;btn.textContent=originalText}}
function escHtmlJS(str){const div=document.createElement('div');div.textContent=str;return div.innerHTML}
async function loadLifecycleSummary(){const container=document.getElementById('lifecycle-content');if(!container)return;try{const resp=await fetch('/dashboard/actions/summary');if(!resp.ok)throw new Error('HTTP '+resp.status+': '+resp.statusText);const data=await resp.json();if(!data.success){container.innerHTML='<p style="color:var(--text-light);padding:0.5rem 0">Failed to load lifecycle data: '+(data.error||'Unknown error')+'</p>';return}if(data.totalRecommendations===0){container.innerHTML='<p style="color:var(--text-light);padding:0.5rem 0">No recommendations tracked yet. Once the AI generates recommendations and you start acting on them, the full lifecycle loop will be visible here.</p>';return}const sc=data.statusCounts||{};const q=data.quality;const lifecycle=q?.lifecycle||{};const eff=data.effectiveness;const totalRecs=data.totalRecommendations;const funnel=[{label:'Generated',count:totalRecs,icon:'🆕'},{label:'Viewed',count:(sc.viewed||0)+(sc.acted||0)+(sc.completed||0),icon:'👁'},{label:'In Progress',count:sc.acted||0,icon:'🔧'},{label:'Completed',count:sc.completed||0,icon:'✅'},{label:'Impact Measured',count:lifecycle.completed||0,icon:'📊'}];let html='<div style="margin-bottom:1.5rem"><div style="font-size:0.85rem;font-weight:600;color:var(--text-light);margin-bottom:0.75rem">RECOMMENDATION → ACTION → IMPACT → LEARNING LOOP</div><div class="lifecycle-funnel">';funnel.forEach((stage,i)=>{html+='<div class="funnel-stage'+(stage.count>0?' funnel-stage-active':'')+'" style="cursor:pointer" onclick="filterByFunnelStage(\\''+stage.label+'\\')" title="Click to filter action plan"><div class="funnel-count">'+stage.count+'</div><div class="funnel-label">'+stage.icon+' '+stage.label+'</div></div>';if(i<funnel.length-1)html+='<div class="funnel-arrow">→</div>'});html+='</div>';if((sc.dismissed||0)>0||(sc.expired||0)>0){html+='<div style="font-size:0.8rem;color:var(--text-light);margin-top:0.25rem">';if(sc.dismissed)html+='⏭ '+sc.dismissed+' dismissed';if(sc.dismissed&&sc.expired)html+=' · ';if(sc.expired)html+='⏰ '+sc.expired+' expired';html+='</div>'}html+='</div>';if(lifecycle.totalRecommendations>0){html+='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:0.75rem;margin-bottom:1.5rem">';const metrics=[{label:'Action Rate',value:(lifecycle.actionRate?.toFixed(0)||0)+'%',color:lifecycle.actionRate>30?'#15803d':'#dc2626'},{label:'Completion Rate',value:(lifecycle.completionRate?.toFixed(0)||0)+'%',color:lifecycle.completionRate>20?'#15803d':'#d97706'},{label:'Avg Time to Action',value:lifecycle.avgTimeToAction?lifecycle.avgTimeToAction.toFixed(1)+'d':'N/A',color:'var(--text)'},{label:'Avg Time to Complete',value:lifecycle.avgTimeToCompletion?lifecycle.avgTimeToCompletion.toFixed(1)+'d':'N/A',color:'var(--text)'}];metrics.forEach(m=>{html+='<div class="kpi-card"><div class="kpi-value" style="color:'+m.color+'">'+m.value+'</div><div class="kpi-label">'+m.label+'</div></div>'});html+='</div>'}if(q?.learningMemory){const lm=q.learningMemory;html+='<div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:1rem;font-size:0.85rem"><div style="font-weight:600;margin-bottom:0.5rem">🧠 AI Learning Memory</div><div style="color:var(--text-light)">The AI learns from your actions. ';if(lm.topInsight){html+=escHtmlJS(lm.topInsight)}else{html+='Start completing recommendations to build the learning loop.'}html+='</div>';if(lm.actionabilityScore){html+='<div style="margin-top:0.5rem">Actionability score: <strong>'+(lm.actionabilityScore*100).toFixed(0)+'%</strong></div>'}html+='</div>'}if(eff?.overall?.total>0){html+='<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:1rem;font-size:0.85rem;margin-top:0.75rem"><div style="font-weight:600;margin-bottom:0.5rem">📈 Impact Effectiveness</div><div>'+eff.overall.successful+' of '+eff.overall.total+' measured recommendations showed positive impact ('+((eff.overall.successful/eff.overall.total)*100).toFixed(0)+'% success rate)</div>';if(eff.recentWins?.length>0){html+='<div style="margin-top:0.5rem;color:#15803d">Recent wins: '+eff.recentWins.slice(0,3).map(w=>escHtmlJS(w.title||w.recommendationId)).join(', ')+'</div>'}html+='</div>'}container.innerHTML=html}catch(e){container.innerHTML='<p style="color:var(--text-light);padding:0.5rem 0">Could not load lifecycle data: '+e.message+'</p>';console.warn('Lifecycle load failed:',e)}}
function initializeDashboard(chartData){if(!chartData){console.warn('No chart data provided');return}loadLifecycleSummary();try{const scatterCtx=document.getElementById('scatterChart');if(scatterCtx&&chartData.scatter?.points?.length>0){const quadrantColors={QUICK_WINS:'rgba(34,197,94,0.7)',HARVEST:'rgba(59,130,246,0.7)',LONG_SHOTS:'rgba(245,158,11,0.7)',MAINTAIN:'rgba(107,114,128,0.5)'};const datasets={};for(const p of chartData.scatter.points){if(!datasets[p.quadrant]){datasets[p.quadrant]={label:chartData.scatter.quadrants?.[p.quadrant]?.label||p.quadrant,data:[],backgroundColor:quadrantColors[p.quadrant]||'rgba(107,114,128,0.5)',pointRadius:[],pointHoverRadius:[]}}datasets[p.quadrant].data.push({x:p.x,y:p.y,query:p.query,score:p.score});datasets[p.quadrant].pointRadius.push(Math.max(4,p.size||5));datasets[p.quadrant].pointHoverRadius.push(Math.max(6,(p.size||5)+2))}new Chart(scatterCtx,{type:'scatter',data:{datasets:Object.values(datasets)},options:{responsive:true,maintainAspectRatio:true,plugins:{tooltip:{callbacks:{label:ctx=>{const d=ctx.raw;return(d.query||'Unknown')+' — Pos: '+d.y.toFixed(1)+', Imp: '+d.x}}},legend:{position:'top'}},scales:{x:{title:{display:true,text:'Impressions'},beginAtZero:true},y:{title:{display:true,text:'Position (lower = better)'},reverse:true,beginAtZero:true}}}})}}catch(e){console.warn('Scatter chart failed:',e)}try{const catCtx=document.getElementById('categoryChart');if(catCtx&&chartData.distribution?.categories?.length>0){new Chart(catCtx,{type:'doughnut',data:{labels:chartData.distribution.categories.map(c=>c.name||'Unknown'),datasets:[{data:chartData.distribution.categories.map(c=>c.count||0),backgroundColor:chartData.distribution.categories.map(c=>c.color||'#ccc'),borderWidth:2,borderColor:'#fff'}]},options:{responsive:true,plugins:{legend:{position:'bottom'}}}})}}catch(e){console.warn('Category chart failed:',e)}try{const priCtx=document.getElementById('priorityChart');if(priCtx&&chartData.distribution?.priorities?.length>0){new Chart(priCtx,{type:'doughnut',data:{labels:chartData.distribution.priorities.map(p=>p.name||'Unknown'),datasets:[{data:chartData.distribution.priorities.map(p=>p.count||0),backgroundColor:chartData.distribution.priorities.map(p=>p.color||'#ccc'),borderWidth:2,borderColor:'#fff'}]},options:{responsive:true,plugins:{legend:{position:'bottom'}}}})}}catch(e){console.warn('Priority chart failed:',e)}}
function filterByStatus(status){document.querySelectorAll('.action-plan-filters .filter-btn').forEach(b=>{if(b.dataset.status){b.classList.toggle('active',b.dataset.status===status)}else{b.classList.remove('active')}});document.querySelectorAll('#action-plan-list .insight-card').forEach(card=>{const cardStatus=card.dataset.recStatus||'generated';if(status==='all'){card.style.display=''}else{card.style.display=cardStatus===status?'':'none'}})}
function filterByFunnelStage(stageName){const statusMap={Generated:'generated',Viewed:'viewed','In Progress':'acted',Completed:'completed','Impact Measured':'completed'};const targetStatus=statusMap[stageName]||'generated';filterByStatus(targetStatus);const section=document.querySelector('#action-plan-list')?.closest('.section');if(section)section.scrollIntoView({behavior:'smooth',block:'start'})}
async function viewTimeline(recId,btn){const modal=document.getElementById('timeline-modal');const title=document.getElementById('timeline-modal-title');const body=document.getElementById('timeline-modal-body');if(!modal||!body)return;modal.classList.add('open');body.innerHTML='<p style="color:var(--text-light)">Loading timeline...</p>';try{const resp=await fetch('/dashboard/actions/timeline/'+recId);if(!resp.ok)throw new Error('HTTP '+resp.status);const data=await resp.json();if(!data.success){body.innerHTML='<p style="color:var(--text-light)">'+escHtmlJS(data.error||'Failed to load')+'</p>';return}let html='';const rec=data.recommendation;if(rec){title.textContent='📊 '+escHtmlJS(rec.title||rec.recommendation||recId);html+='<div style="display:flex;gap:0.5rem;margin-bottom:1rem;flex-wrap:wrap"><span class="rec-status-badge rec-status-'+(rec.status||'generated')+'">'+(rec.status||'generated').toUpperCase()+'</span>';if(rec.category)html+='<span style="background:#e0f2fe;color:#0369a1;padding:2px 8px;border-radius:12px;font-size:0.75rem">'+escHtmlJS(rec.category)+'</span>';html+='</div>'}const tl=data.timeline||[];if(tl.length>0){html+='<div style="border-left:3px solid var(--accent);padding-left:1rem;margin:1rem 0">';tl.forEach(ev=>{const d=new Date(ev.timestamp);const timeStr=d.toLocaleDateString()+' '+d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});const icons={generated:'🆕',viewed:'👁',acted:'🔧',completed:'✅',dismissed:'⏭',note:'📝'};html+='<div style="margin-bottom:1rem"><div style="font-size:0.75rem;color:var(--text-light)">'+timeStr+'</div><div style="font-weight:600">'+(icons[ev.type]||'•')+' '+escHtmlJS(ev.label||ev.type)+'</div>';if(ev.detail)html+='<div style="font-size:0.85rem;color:var(--text-light);margin-top:2px">'+escHtmlJS(ev.detail)+'</div>';html+='</div>'});html+='</div>'}else{html+='<p style="color:var(--text-light)">No timeline events recorded yet.</p>'}const impact=data.impact;if(impact&&impact.measurements?.length>0){html+='<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:1rem;margin-top:1rem"><div style="font-weight:600;margin-bottom:0.5rem">📈 Impact Measurements</div>';impact.measurements.forEach(m=>{html+='<div style="margin-bottom:0.5rem;font-size:0.85rem"><strong>'+escHtmlJS(m.metric||'Metric')+':</strong> '+escHtmlJS(m.before||'?')+' → '+escHtmlJS(m.after||'?')+' <span style="color:'+(m.improved?'#15803d':'#dc2626')+'">('+(m.improved?'↗':'↘')+' '+(m.change||'')+')</span></div>'});html+='</div>'}body.innerHTML=html||'<p style="color:var(--text-light)">No data available for this recommendation.</p>'}catch(e){body.innerHTML='<p style="color:#dc2626">Error: '+escHtmlJS(e.message)+'</p>'}}
(function(){const tm=document.getElementById('timeline-modal');if(tm){tm.addEventListener('click',e=>{if(e.target===e.currentTarget)tm.classList.remove('open')})}})();`;
}