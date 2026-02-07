/**
 * Dashboard Renderer — Full interactive HTML dashboard with Chart.js
 * 
 * Generates a complete HTML page that replaces the existing task-tracker dashboard.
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
 * Generates server-side SVG fallbacks and includes client-side Chart.js for interactivity.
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

  // Build a lookup of recommendation statuses from batches
  const recStatusMap = new Map();
  for (const batch of recommendationBatches) {
    for (const rec of (batch.recommendations || [])) {
      if (rec.id) {
        recStatusMap.set(rec.id, rec);
      }
    }
  }

  // Generate SVG fallbacks (server-side rendering)
  const svgKPIs = renderKPIStrip(kpiData.kpis, { width: 900 });
  const svgScatter = renderScatterPlot(scatterData, { width: 700, height: 450, title: 'Keyword Opportunity Map' });
  const svgSparklines = renderSparklines(sparklineData, { width: 600 });
  const svgGeo = renderGeoHeatmap(geoData, { width: 600 });
  const svgPages = renderPageHealthCards(pageData, { width: 700 });
  const svgTimeline = renderImpactTimeline(timelineData, { width: 600 });
  const svgCategories = renderDonutChart(distData.categories, { width: 240, title: 'By Category' });
  const svgPriorities = renderDonutChart(distData.priorities, { width: 240, title: 'By Priority' });

  // Compute data-driven insights (always available, no AI dependency)
  const computedInsights = computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData);

  // Merge content audit with performance data for hyper-specific recommendations
  let contentInsights = null;
  if (contentAudit?.pages?.length) {
    try {
      contentInsights = mergeContentWithPerformance(contentAudit, consolidatedData);
    } catch { /* content analyzer merge failed */ }
  }

  // Serialize chart data for client-side Chart.js interactivity
  const chartDataJSON = JSON.stringify({
    scatter: scatterData,
    sparklines: sparklineData,
    geo: geoData,
    pages: pageData,
    timeline: timelineData,
    kpis: kpiData,
    distribution: distData,
    contentInsights: contentInsights
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SEO Analytics Dashboard — Visibility Analytics</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"><\/script>
  <style>
    :root {
      --bg: #f8fafc;
      --card: #ffffff;
      --border: #e2e8f0;
      --text: #1e293b;
      --text-light: #64748b;
      --accent: #3b82f6;
      --green: #22c55e;
      --red: #ef4444;
      --yellow: #f59e0b;
      --radius: 12px;
      --shadow: 0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06);
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .dashboard { max-width: 1200px; margin: 0 auto; padding: 20px; }
    .header {
      background: linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%);
      color: white;
      padding: 2rem;
      border-radius: var(--radius);
      margin-bottom: 1.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .header h1 { font-size: 1.5rem; font-weight: 700; }
    .header .meta { font-size: 0.85rem; opacity: 0.85; }
    .section {
      background: var(--card);
      border-radius: var(--radius);
      border: 1px solid var(--border);
      padding: 1.5rem;
      margin-bottom: 1.5rem;
      box-shadow: var(--shadow);
    }
    .section-title {
      font-size: 1.1rem;
      font-weight: 600;
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      user-select: none;
    }
    .section-title::after {
      content: '▼';
      font-size: 0.65rem;
      margin-left: auto;
      transition: transform 0.2s;
      color: var(--text-light);
      flex-shrink: 0;
    }
    .section-title.collapsed::after {
      transform: rotate(-90deg);
    }
    .section-title:hover { color: var(--accent); }
    .section-body {
      overflow: hidden;
      transition: max-height 0.3s ease;
    }
    .section-body.collapsed {
      max-height: 0 !important;
      padding-top: 0;
      padding-bottom: 0;
    }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }
    .grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 1.5rem; }
    @media (max-width: 768px) {
      .grid-2, .grid-3 { grid-template-columns: 1fr; }
    }
    .svg-container { overflow-x: auto; }
    .svg-container svg { max-width: 100%; height: auto; }
    .chart-canvas { position: relative; width: 100%; max-height: 450px; }
    .alert-list { list-style: none; }
    .alert-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 0.75rem 0;
      border-bottom: 1px solid var(--border);
    }
    .alert-item:last-child { border-bottom: none; }
    .alert-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 10px;
      font-size: 0.75rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .severity-critical { background: #fee2e2; color: #dc2626; }
    .severity-warning { background: #fef3c7; color: #d97706; }
    .severity-opportunity { background: #dcfce7; color: #16a34a; }
    .severity-info { background: #e0f2fe; color: #0284c7; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .kpi-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1rem;
      text-align: center;
      box-shadow: var(--shadow);
    }
    .kpi-icon { font-size: 1.3rem; margin-bottom: 4px; }
    .kpi-value { font-size: 1.5rem; font-weight: 700; color: var(--text); }
    .kpi-label { font-size: 0.75rem; color: var(--text-light); margin-top: 2px; }
    .kpi-trend { font-size: 0.85rem; margin-top: 2px; }
    .tab-bar { display: flex; gap: 4px; margin-bottom: 1rem; border-bottom: 2px solid var(--border); }
    .tab {
      padding: 0.5rem 1rem;
      cursor: pointer;
      border: none;
      background: none;
      font-size: 0.9rem;
      color: var(--text-light);
      border-bottom: 2px solid transparent;
      margin-bottom: -2px;
      transition: all 0.2s;
    }
    .tab.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
    .tab:hover { color: var(--text); }
    .tab-content { display: none; }
    .tab-content.active { display: block; }
    .refresh-btn {
      background: rgba(255,255,255,0.2);
      color: white;
      border: 1px solid rgba(255,255,255,0.3);
      padding: 0.4rem 1rem;
      border-radius: 6px;
      cursor: pointer;
      font-size: 0.85rem;
      transition: all 0.2s;
    }
    .refresh-btn:hover { background: rgba(255,255,255,0.3); }
    .action-plan {
      display: grid;
      gap: 1rem;
    }
    .action-category {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.5rem;
      box-shadow: var(--shadow);
    }
    .action-category-title {
      font-size: 1.1rem;
      font-weight: 600;
      color: var(--text);
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .action-item {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 1rem;
      margin-bottom: 0.75rem;
      transition: all 0.2s;
    }
    .action-item:hover {
      border-color: var(--accent);
      box-shadow: 0 2px 8px rgba(59, 130, 246, 0.1);
    }
    .action-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 0.75rem;
    }
    .action-title {
      font-weight: 600;
      color: var(--text);
      margin-bottom: 0.25rem;
    }
    .action-meta {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      font-size: 0.8rem;
    }
    .action-priority {
      padding: 2px 8px;
      border-radius: 12px;
      font-weight: 600;
      text-transform: uppercase;
      font-size: 0.7rem;
    }
    .priority-high { background: #fee2e2; color: #dc2626; }
    .priority-medium { background: #fef3c7; color: #d97706; }
    .priority-low { background: #dcfce7; color: #16a34a; }
    .action-impact {
      background: #e0f2fe;
      color: #0284c7;
      padding: 2px 8px;
      border-radius: 12px;
      font-weight: 600;
      font-size: 0.7rem;
    }
    .action-steps {
      margin: 0.75rem 0;
    }
    .action-step {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
      font-size: 0.9rem;
      color: var(--text-light);
    }
    .action-step-number {
      background: var(--accent);
      color: white;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.8rem;
      font-weight: 600;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .action-outcome {
      background: #f0f9ff;
      border-left: 3px solid var(--accent);
      padding: 0.75rem;
      margin-top: 0.75rem;
      font-size: 0.9rem;
      color: var(--text);
    }
    .action-outcome strong {
      color: var(--accent);
    }
    /* Recommendation lifecycle controls */
    .rec-lifecycle-bar {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      margin-top: 0.75rem;
      padding-top: 0.75rem;
      border-top: 1px solid var(--border);
      flex-wrap: wrap;
    }
    .rec-btn {
      padding: 5px 14px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 0.8rem;
      font-weight: 600;
      border: 1px solid;
      transition: all 0.2s;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .rec-btn:hover { transform: translateY(-1px); box-shadow: 0 2px 6px rgba(0,0,0,0.1); }
    .rec-btn:disabled { opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none; }
    .rec-btn-start { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .rec-btn-start:hover { background: #dbeafe; }
    .rec-btn-progress { background: #fefce8; color: #a16207; border-color: #fde68a; }
    .rec-btn-progress:hover { background: #fef9c3; }
    .rec-btn-complete { background: #f0fdf4; color: #15803d; border-color: #bbf7d0; }
    .rec-btn-complete:hover { background: #dcfce7; }
    .rec-btn-dismiss { background: #fef2f2; color: #991b1b; border-color: #fecaca; font-weight: 400; }
    .rec-btn-dismiss:hover { background: #fee2e2; }
    .rec-status-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 10px;
      border-radius: 12px;
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .rec-status-generated { background: #f1f5f9; color: #64748b; }
    .rec-status-viewed { background: #ede9fe; color: #7c3aed; }
    .rec-status-acted { background: #dbeafe; color: #1d4ed8; }
    .rec-status-completed { background: #dcfce7; color: #15803d; }
    .rec-status-dismissed { background: #f1f5f9; color: #94a3b8; }
    .rec-status-expired { background: #fef2f2; color: #dc2626; }
    .rec-progress-notes {
      margin-top: 0.5rem;
      padding: 0.5rem 0.75rem;
      background: #fffbeb;
      border-left: 3px solid #f59e0b;
      border-radius: 0 6px 6px 0;
      font-size: 0.85rem;
    }
    .rec-progress-note {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.3rem;
      color: var(--text);
    }
    .rec-progress-note:last-child { margin-bottom: 0; }
    .rec-note-time { color: var(--text-light); font-size: 0.75rem; white-space: nowrap; }
    .rec-impact-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 10px;
      border-radius: 12px;
      font-size: 0.7rem;
      font-weight: 700;
    }
    .rec-impact-positive { background: #dcfce7; color: #15803d; }
    .rec-impact-neutral { background: #f1f5f9; color: #64748b; }
    .rec-impact-pending { background: #fefce8; color: #a16207; }
    /* Feedback loop section */
    .lifecycle-funnel {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 1rem 0;
      flex-wrap: wrap;
    }
    .funnel-stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 0.75rem 1rem;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 8px;
      min-width: 80px;
      text-align: center;
    }
    .funnel-stage-active { border-color: var(--accent); background: #eff6ff; }
    .funnel-count { font-size: 1.3rem; font-weight: 700; color: var(--text); }
    .funnel-label { font-size: 0.7rem; color: var(--text-light); margin-top: 2px; }
    .funnel-arrow { color: var(--text-light); font-size: 1.2rem; }
    .timestamp { font-size: 0.75rem; color: var(--text-light); text-align: right; margin-top: 1rem; }
    noscript .svg-container { display: block !important; }
    /* Executive Summary */
    .exec-summary {
      background: linear-gradient(135deg, #1e293b 0%, #334155 100%);
      color: #f8fafc;
      border-radius: var(--radius);
      padding: 2rem;
      margin-bottom: 1.5rem;
    }
    .exec-summary h2 {
      font-size: 1.2rem;
      font-weight: 700;
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .exec-verdict {
      font-size: 1.05rem;
      line-height: 1.7;
      margin-bottom: 1.25rem;
      color: #e2e8f0;
    }
    .exec-verdict strong { color: #fbbf24; }
    .exec-verdict .metric-highlight { color: #f87171; font-weight: 700; }
    .exec-verdict .metric-positive { color: #4ade80; font-weight: 700; }
    .exec-findings {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 1rem;
    }
    .exec-finding {
      background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 8px;
      padding: 1rem;
    }
    .exec-finding-icon { font-size: 1.3rem; margin-bottom: 0.5rem; }
    .exec-finding-title { font-weight: 600; font-size: 0.95rem; margin-bottom: 0.25rem; }
    .exec-finding-detail { font-size: 0.85rem; color: #94a3b8; line-height: 1.5; }
    .exec-finding-detail strong { color: #fbbf24; }
    /* Insight cards for computed action plan */
    .insight-card {
      background: #ffffff;
      border: 1px solid var(--border);
      border-left: 4px solid var(--accent);
      border-radius: 8px;
      padding: 1.25rem;
      margin-bottom: 1rem;
    }
    .insight-card.severity-critical { border-left-color: #ef4444; }
    .insight-card.severity-high { border-left-color: #f59e0b; }
    .insight-card.severity-medium { border-left-color: #3b82f6; }
    .insight-card.severity-low { border-left-color: #22c55e; }
    .insight-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 0.5rem;
    }
    .insight-title {
      font-size: 1rem;
      font-weight: 700;
      color: var(--text);
    }
    .insight-severity {
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 2px 8px;
      border-radius: 12px;
      white-space: nowrap;
    }
    .insight-why {
      font-size: 0.9rem;
      color: var(--text-light);
      margin-bottom: 0.75rem;
      line-height: 1.6;
    }
    .insight-actions {
      background: #f8fafc;
      border-radius: 6px;
      padding: 0.75rem 1rem;
    }
    .insight-actions-title {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text);
      margin-bottom: 0.5rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .insight-action-item {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      margin-bottom: 0.4rem;
      font-size: 0.9rem;
      color: var(--text);
      line-height: 1.5;
    }
    .insight-action-bullet {
      color: var(--accent);
      font-weight: 700;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .insight-evidence {
      font-size: 0.8rem;
      color: var(--text-light);
      margin-top: 0.75rem;
      font-style: italic;
    }
    /* Content Audit Cards */
    .content-audit-card {
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      margin-bottom: 1rem;
      overflow: hidden;
      transition: box-shadow 0.2s;
    }
    .content-audit-card:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
    .content-audit-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 1rem 1.25rem;
      cursor: pointer;
      user-select: none;
    }
    .content-audit-header:hover { background: #f8fafc; }
    .content-audit-url {
      font-weight: 600;
      font-size: 0.95rem;
      color: var(--accent);
      word-break: break-all;
    }
    .content-audit-badges { display: flex; gap: 0.5rem; align-items: center; flex-shrink: 0; margin-left: 1rem; }
    .content-audit-badge {
      font-size: 0.7rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 12px;
      white-space: nowrap;
    }
    .content-audit-body {
      display: none;
      padding: 0 1.25rem 1.25rem;
      border-top: 1px solid var(--border);
    }
    .content-audit-body.open { display: block; }
    .before-after {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
      margin: 0.75rem 0;
    }
    @media (max-width: 768px) { .before-after { grid-template-columns: 1fr; } }
    .before-box, .after-box {
      border-radius: 8px;
      padding: 0.75rem 1rem;
      font-size: 0.9rem;
      line-height: 1.5;
      position: relative;
    }
    .before-box {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
    }
    .after-box {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      color: #166534;
    }
    .ba-label {
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.25rem;
      opacity: 0.7;
    }
    .ba-text { word-break: break-word; }
    .copy-btn {
      position: absolute;
      top: 6px;
      right: 6px;
      background: rgba(0,0,0,0.05);
      border: none;
      border-radius: 4px;
      padding: 2px 8px;
      font-size: 0.7rem;
      cursor: pointer;
      opacity: 0;
      transition: opacity 0.2s;
    }
    .before-box:hover .copy-btn, .after-box:hover .copy-btn { opacity: 1; }
    .copy-btn:hover { background: rgba(0,0,0,0.1); }
    .impact-estimate {
      display: inline-block;
      background: #e0f2fe;
      color: #0369a1;
      padding: 2px 8px;
      border-radius: 12px;
      font-size: 0.75rem;
      font-weight: 600;
      margin-left: 0.5rem;
    }
    .action-reason {
      font-size: 0.85rem;
      color: var(--text-light);
      margin-top: 0.5rem;
      line-height: 1.5;
    }
    /* Legacy collapsible (kept for backward compat) */
    .collapsible-trigger {
      cursor: pointer;
      user-select: none;
    }
    .collapsible-body {
      overflow: hidden;
      transition: max-height 0.3s ease;
    }
    .collapsible-body.collapsed {
      max-height: 0 !important;
      padding-top: 0;
      padding-bottom: 0;
    }
    /* Filter controls */
    .filter-bar {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
      align-items: center;
    }
    .filter-btn {
      padding: 4px 12px;
      border: 1px solid var(--border);
      border-radius: 20px;
      background: var(--card);
      cursor: pointer;
      font-size: 0.8rem;
      transition: all 0.2s;
    }
    .filter-btn.active { background: var(--accent); color: white; border-color: var(--accent); }
    .filter-btn:hover { border-color: var(--accent); }
    .search-input {
      padding: 6px 12px;
      border: 1px solid var(--border);
      border-radius: 20px;
      font-size: 0.85rem;
      outline: none;
      width: 200px;
      transition: border-color 0.2s;
    }
    .search-input:focus { border-color: var(--accent); }
    /* Admin controls */
    .admin-bar {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      flex-wrap: wrap;
    }
    .admin-btn {
      padding: 0.5rem 1.2rem;
      border-radius: 8px;
      cursor: pointer;
      font-size: 0.9rem;
      font-weight: 600;
      border: 1px solid;
      transition: all 0.2s;
    }
    .admin-btn-crawl {
      background: rgba(255,255,255,0.95);
      color: #1d4ed8;
      border-color: rgba(255,255,255,0.5);
      box-shadow: 0 0 12px rgba(255,255,255,0.3);
    }
    .admin-btn-crawl:hover { background: #ffffff; transform: translateY(-1px); box-shadow: 0 2px 16px rgba(255,255,255,0.4); }
    .admin-btn-reset {
      background: rgba(255,255,255,0.15);
      color: rgba(255,255,255,0.9);
      border-color: rgba(255,255,255,0.3);
    }
    .admin-btn-reset:hover { background: rgba(255,255,255,0.25); }
    .admin-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    /* Getting Started CTA Banner */
    .cta-banner {
      background: linear-gradient(135deg, #1e40af 0%, #7c3aed 50%, #db2777 100%);
      color: white;
      border-radius: var(--radius);
      padding: 2rem;
      margin-bottom: 1.5rem;
      text-align: center;
      position: relative;
      overflow: hidden;
    }
    .cta-banner::before {
      content: '';
      position: absolute;
      inset: 0;
      background: repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(255,255,255,0.03) 10px, rgba(255,255,255,0.03) 20px);
    }
    .cta-banner h2 { font-size: 1.3rem; margin-bottom: 0.5rem; position: relative; }
    .cta-banner p { font-size: 0.95rem; opacity: 0.9; margin-bottom: 1.25rem; max-width: 600px; margin-left: auto; margin-right: auto; position: relative; }
    .cta-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.75rem 2rem;
      background: white;
      color: #1e40af;
      border: none;
      border-radius: 50px;
      font-size: 1rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.3s;
      box-shadow: 0 4px 15px rgba(0,0,0,0.2);
      position: relative;
    }
    .cta-btn:hover { transform: translateY(-2px); box-shadow: 0 6px 20px rgba(0,0,0,0.3); }
    .cta-btn:active { transform: translateY(0); }
    @keyframes pulse-ring {
      0% { box-shadow: 0 0 0 0 rgba(255,255,255,0.4); }
      70% { box-shadow: 0 0 0 10px rgba(255,255,255,0); }
      100% { box-shadow: 0 0 0 0 rgba(255,255,255,0); }
    }
    .cta-btn { animation: pulse-ring 2s ease infinite; }
    .cta-btn:hover { animation: none; }
    .cta-steps {
      display: flex;
      justify-content: center;
      gap: 2rem;
      margin-top: 1.5rem;
      flex-wrap: wrap;
      position: relative;
    }
    .cta-step {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.85rem;
      opacity: 0.85;
    }
    .cta-step-num {
      width: 24px;
      height: 24px;
      background: rgba(255,255,255,0.2);
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.75rem;
      font-weight: 700;
    }
    /* Feature highlights */
    .features-bar {
      display: flex;
      gap: 1rem;
      margin-bottom: 1.5rem;
      flex-wrap: wrap;
    }
    .feature-chip {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 50px;
      padding: 0.5rem 1rem;
      font-size: 0.8rem;
      color: var(--text-light);
      box-shadow: var(--shadow);
    }
    .feature-chip strong { color: var(--text); }
    .feature-new {
      font-size: 0.6rem;
      font-weight: 700;
      background: #dcfce7;
      color: #16a34a;
      padding: 1px 6px;
      border-radius: 8px;
      text-transform: uppercase;
    }
    /* Modal */
    .modal-overlay {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.5);
      z-index: 1000;
      align-items: center;
      justify-content: center;
    }
    .modal-overlay.open { display: flex; }
    .modal {
      background: var(--card);
      border-radius: var(--radius);
      padding: 2rem;
      max-width: 500px;
      width: 90%;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
    }
    .modal h3 { margin-bottom: 1rem; }
    .modal-actions { display: flex; gap: 0.5rem; margin-top: 1.5rem; justify-content: flex-end; }
    .modal-btn {
      padding: 0.5rem 1.5rem;
      border-radius: 6px;
      cursor: pointer;
      font-size: 0.9rem;
      font-weight: 600;
      border: 1px solid var(--border);
    }
    .modal-btn-cancel { background: var(--card); color: var(--text); }
    .modal-btn-danger { background: #dc2626; color: white; border-color: #dc2626; }
    .modal-btn-danger:hover { background: #b91c1c; }
    .reset-options { margin: 1rem 0; }
    .reset-option {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 0;
      font-size: 0.9rem;
    }
    .reset-option input { accent-color: #dc2626; }
    .chevron {
      font-size: 0.8rem;
      transition: transform 0.2s;
      flex-shrink: 0;
    }
    .chevron.open { transform: rotate(90deg); }
  </style>
</head>
<body>
  <div class="dashboard">
    <!-- Header -->
    <div class="header">
      <div>
        <h1>📊 SEO Analytics Dashboard</h1>
        <div class="meta">Visibility Analytics · ${escHtml(consolidatedData?.metadata?.extractedAt ? new Date(consolidatedData.metadata.extractedAt).toLocaleString() : 'No data yet')}</div>
      </div>
      <div class="admin-bar">
        <button class="admin-btn admin-btn-crawl" onclick="triggerContentCrawl()" id="crawl-btn" title="Crawl your website pages to get specific SEO recommendations">🔍 Scan My Pages</button>
        <button class="admin-btn admin-btn-reset" onclick="openResetModal()" title="Reset analytics data and start fresh">🗑️ Reset</button>
        <button class="refresh-btn" onclick="location.reload()">↻ Refresh</button>
      </div>
    </div>

    <!-- Feature Highlights Bar -->
    <div class="features-bar">
      <div class="feature-chip">💡 <strong>Click any section title</strong> to collapse/expand <span class="feature-new">new</span></div>
      <div class="feature-chip">🔍 <strong>Filter & search</strong> in the Action Plan <span class="feature-new">new</span></div>
      <div class="feature-chip">📋 <strong>Copy suggestions</strong> with one click <span class="feature-new">new</span></div>
    </div>

    <!-- KPI Cards -->
    <div class="kpi-grid" id="kpi-grid">
      ${kpiData.kpis.map(kpi => `
        <div class="kpi-card">
          <div class="kpi-icon">${kpi.icon}</div>
          <div class="kpi-value">${formatKPIValue(kpi)}</div>
          <div class="kpi-label">${escHtml(kpi.label)}</div>
          <div class="kpi-trend" style="color:${kpi.trendColor}">${getTrendArrow(kpi.trend)}</div>
        </div>
      `).join('')}
    </div>

    <!-- Executive Summary — The Story -->
    ${renderExecutiveSummary(computedInsights, kpiData, pageData)}

    <!-- Content Audit (or CTA) — Moved up for visibility -->
    ${contentInsights || contentAudit ? renderContentAuditSection(contentInsights, contentAudit) : renderContentCTABanner()}

    <!-- Opportunity Map -->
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
        <div class="svg-container">${svgScatter}</div>
      </div>
      </div>
    </div>

    <!-- Two column: Sparklines + Alerts -->
    <div class="grid-2">
      <!-- Keyword Trends -->
      <div class="section">
        <div class="section-title" onclick="toggleSection(this)">📈 Keyword Trends</div>
        <div class="section-body">
        <div class="svg-container">${svgSparklines}</div>
        </div>
      </div>

      <!-- Active Alerts -->
      <div class="section">
        <div class="section-title" onclick="toggleSection(this)">⚠️ Active Alerts</div>
        <div class="section-body">
        ${renderAlertsList(trends?.alerts || [])}
        </div>
      </div>
    </div>

    <!-- Action Plan - Data-driven recommendations (always populated when data exists) -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🎯 Action Plan — What To Do Next</div>
      <div class="section-body">
        <div class="filter-bar" id="insight-filters">
          <button class="filter-btn active" data-filter="all" onclick="filterInsights('all')">All</button>
          <button class="filter-btn" data-filter="critical" onclick="filterInsights('critical')">🔴 Critical</button>
          <button class="filter-btn" data-filter="high" onclick="filterInsights('high')">🟡 High</button>
          <button class="filter-btn" data-filter="medium" onclick="filterInsights('medium')">🔵 Medium</button>
          <input type="text" class="search-input" placeholder="🔍 Search actions..." oninput="searchInsights(this.value)" />
        </div>
        <div class="action-plan" id="action-plan-list">
          ${renderActionPlan(recs, computedInsights, opportunities, consolidatedData, recStatusMap)}
        </div>
      </div>
    </div>

    <!-- Two column: Category + Priority distribution -->
    <div class="grid-2">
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
          <div class="svg-container">${svgCategories}</div>
        </div>
        </div>
      </div>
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
          <div class="svg-container">${svgPriorities}</div>
        </div>
        </div>
      </div>
    </div>

    <!-- Geographic Performance -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">🌍 Geographic Performance</div>
      <div class="section-body">
      <div class="svg-container">${svgGeo}</div>
      </div>
    </div>

    <!-- Page Health -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">📄 Page Health Overview</div>
      <div class="section-body">
      <div class="svg-container">${svgPages}</div>
      </div>
    </div>

    <!-- Impact Timeline -->
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">📅 Recommendation Timeline</div>
      <div class="section-body">
      <div class="svg-container">${svgTimeline}</div>
      </div>
    </div>

    <!-- Recommendation Lifecycle & Feedback Loop -->
    <div class="section" id="lifecycle-section">
      <div class="section-title" onclick="toggleSection(this)">🔄 Recommendation Lifecycle — Feedback Loop</div>
      <div class="section-body">
        <div id="lifecycle-content" style="min-height: 80px;">
          <p style="color: var(--text-light); padding: 0.5rem 0;">Loading lifecycle data...</p>
        </div>
      </div>
    </div>

    <div class="timestamp">
      Dashboard generated at ${new Date().toISOString()} ·
      Data from ${escHtml(consolidatedData?.period?.start || '?')} to ${escHtml(consolidatedData?.period?.end || '?')}
      ${contentAudit ? ` · Content audited at ${escHtml(contentAudit.analyzedAt || '?')}` : ''}
    </div>

    <!-- Reset Data Modal -->
    <div class="modal-overlay" id="reset-modal">
      <div class="modal">
        <h3>🗑️ Reset Analytics Data</h3>
        <p style="color: var(--text-light); margin-bottom: 0.5rem;">Select what to reset. This action cannot be undone.</p>
        <div class="reset-options">
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="analytics" checked /> Analytics data (consolidated, trends, opportunities)</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="ai" checked /> AI recommendations &amp; learning memory</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="content" checked /> Content audit cache</label>
          <label class="reset-option"><input type="checkbox" name="reset-scope" value="history" /> History &amp; recommendation batches</label>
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

  <noscript>
    <style>.tab-bar, .chart-canvas { display: none !important; } .tab-content { display: block !important; }</style>
  </noscript>

  <script>
    // ── Tab switching ────────────────────────────────────────────────
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const parent = tab.closest('.section');
        parent.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        parent.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        tab.classList.add('active');
        const target = document.getElementById(tab.dataset.tab);
        if (target) target.classList.add('active');
      });
    });

    // ── Collapsible sections (universal — every section title) ──────
    function toggleSection(titleEl) {
      const body = titleEl.nextElementSibling;
      if (!body || !body.classList.contains('section-body')) return;
      const isCollapsed = body.classList.contains('collapsed');
      if (isCollapsed) {
        body.classList.remove('collapsed');
        body.style.maxHeight = body.scrollHeight + 'px';
        titleEl.classList.remove('collapsed');
        setTimeout(() => { body.style.maxHeight = 'none'; }, 300);
      } else {
        body.style.maxHeight = body.scrollHeight + 'px';
        requestAnimationFrame(() => {
          body.classList.add('collapsed');
          titleEl.classList.add('collapsed');
        });
      }
    }

    // Also support old collapsible-trigger class
    document.querySelectorAll('.collapsible-trigger').forEach(trigger => {
      trigger.addEventListener('click', () => {
        const targetId = trigger.dataset.collapse;
        const body = document.getElementById(targetId);
        if (!body) return;
        const isCollapsed = body.classList.contains('collapsed');
        if (isCollapsed) {
          body.classList.remove('collapsed');
          body.style.maxHeight = body.scrollHeight + 'px';
          trigger.classList.remove('collapsed');
        } else {
          body.style.maxHeight = body.scrollHeight + 'px';
          requestAnimationFrame(() => {
            body.classList.add('collapsed');
            trigger.classList.add('collapsed');
          });
        }
      });
    });

    // ── Content audit expand/collapse ────────────────────────────────
    document.querySelectorAll('.content-audit-header').forEach(header => {
      header.addEventListener('click', () => {
        const body = header.nextElementSibling;
        const chevron = header.querySelector('.chevron');
        if (!body) return;
        body.classList.toggle('open');
        if (chevron) chevron.classList.toggle('open');
      });
    });

    // ── Insight filtering ────────────────────────────────────────────
    function filterInsights(severity) {
      document.querySelectorAll('#insight-filters .filter-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === severity);
      });
      document.querySelectorAll('#action-plan-list .insight-card').forEach(card => {
        if (severity === 'all') {
          card.style.display = '';
        } else {
          card.style.display = card.classList.contains('severity-' + severity) ? '' : 'none';
        }
      });
    }

    function searchInsights(query) {
      const q = query.toLowerCase();
      document.querySelectorAll('#action-plan-list .insight-card').forEach(card => {
        card.style.display = card.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
      // Reset filter buttons
      document.querySelectorAll('#insight-filters .filter-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === 'all');
      });
    }

    // ── Copy to clipboard ────────────────────────────────────────────
    function copyText(text, btn) {
      navigator.clipboard.writeText(text).then(() => {
        const original = btn.textContent;
        btn.textContent = '✓ Copied';
        setTimeout(() => { btn.textContent = original; }, 1500);
      }).catch(() => {
        // Fallback
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        const original = btn.textContent;
        btn.textContent = '✓ Copied';
        setTimeout(() => { btn.textContent = original; }, 1500);
      });
    }

    // ── Content Crawl Trigger (no token needed from dashboard) ─────
    async function triggerContentCrawl() {
      const btn = document.getElementById('crawl-btn');
      btn.disabled = true;
      btn.textContent = '⏳ Scanning...';

      try {
        const resp = await fetch('/dashboard/crawl-content', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        const result = await resp.json();

        if (result.success) {
          btn.textContent = '✅ ' + (result.pagesAnalyzed || 0) + ' pages scanned! Reloading...';
          btn.style.background = '#dcfce7';
          btn.style.color = '#16a34a';
          btn.style.borderColor = '#bbf7d0';
          setTimeout(() => location.reload(), 2000);
        } else {
          alert('Scan failed: ' + (result.error || 'Unknown error'));
          btn.disabled = false;
          btn.textContent = '🔍 Scan My Pages';
        }
      } catch (e) {
        alert('Scan error: ' + e.message);
        btn.disabled = false;
        btn.textContent = '🔍 Scan My Pages';
      }
    }

    // ── Reset Data ───────────────────────────────────────────────────
    function openResetModal() {
      document.getElementById('reset-modal').classList.add('open');
    }

    function closeResetModal() {
      document.getElementById('reset-modal').classList.remove('open');
      document.getElementById('reset-status').style.display = 'none';
    }

    async function executeReset() {
      const scopes = Array.from(document.querySelectorAll('input[name="reset-scope"]:checked')).map(c => c.value);
      if (scopes.length === 0) { alert('Select at least one category to reset.'); return; }

      if (!confirm('Are you sure you want to reset the selected data? This cannot be undone.')) return;

      const statusEl = document.getElementById('reset-status');
      const btn = document.getElementById('reset-confirm-btn');
      btn.disabled = true;
      statusEl.style.display = 'block';
      statusEl.textContent = '⏳ Resetting...';
      statusEl.style.color = 'var(--text-light)';

      try {
        const resp = await fetch('/dashboard/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scopes })
        });
        const result = await resp.json();

        if (result.success) {
          statusEl.textContent = '✅ Reset complete! ' + (result.deleted || 0) + ' items removed. Reloading...';
          statusEl.style.color = '#16a34a';
          setTimeout(() => location.reload(), 2000);
        } else {
          statusEl.textContent = '❌ Reset failed: ' + (result.error || 'Unknown error');
          statusEl.style.color = '#dc2626';
          btn.disabled = false;
        }
      } catch (e) {
        statusEl.textContent = '❌ Error: ' + e.message;
        statusEl.style.color = '#dc2626';
        btn.disabled = false;
      }
    }

    // Close modal on overlay click
    document.getElementById('reset-modal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeResetModal();
    });

    // ── Recommendation lifecycle actions ─────────────────────────────
    async function recAction(action, recId, btn) {
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳...';

      // Find the parent card (works for both .action-item and .insight-card)
      const card = btn.closest('.action-item') || btn.closest('.insight-card');
      const cardTitle = card ? (card.querySelector('.action-title') || card.querySelector('.insight-title'))?.textContent : '';

      try {
        let body = {};
        if (action === 'complete') {
          const notes = prompt('Completion notes (what did you do?):');
          if (notes === null) { btn.disabled = false; btn.textContent = originalText; return; }
          body = { notes };
        } else if (action === 'dismiss') {
          const reason = prompt('Why are you dismissing this? (e.g. not relevant, already done, too complex)');
          if (reason === null) { btn.disabled = false; btn.textContent = originalText; return; }
          body = { reason };
        } else if (action === 'start') {
          const desc = prompt('Brief description of what you plan to do (optional):') || 'Started from dashboard';
          body = { description: desc, title: cardTitle };
        }

        const resp = await fetch('/dashboard/actions/' + action + '/' + recId, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const result = await resp.json();

        if (result.success) {
          // Update the card visually
          if (card) {
            const badge = card.querySelector('.rec-status-badge');
            const statusMap = { start: 'acted', complete: 'completed', dismiss: 'dismissed' };
            const labelMap = { start: '🔧 In Progress', complete: '✅ Completed', dismiss: '⏭ Dismissed' };
            const newStatus = statusMap[action];

            if (badge) {
              badge.className = 'rec-status-badge rec-status-' + newStatus;
              badge.textContent = labelMap[action];
            }
            card.dataset.recStatus = newStatus;

            // Update buttons
            const bar = card.querySelector('.rec-lifecycle-bar');
            if (bar) {
              if (action === 'complete') {
                bar.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact will be measured at 7, 14, and 28 days</span>';
                card.style.opacity = '0.7';
              } else if (action === 'dismiss') {
                bar.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ' + escHtmlJS(body.reason || 'not specified') + '</span>';
                card.style.opacity = '0.7';
              } else if (action === 'start') {
                bar.innerHTML = '<button class="rec-btn rec-btn-progress" onclick="recAddNote(\\'+ recId + '\\', this)">📝 Add Note</button>' +
                  '<button class="rec-btn rec-btn-complete" onclick="recAction(\\'complete\\', \\'' + recId + '\\', this)">✅ Mark Complete</button>' +
                  '<button class="rec-btn rec-btn-dismiss" onclick="recAction(\\'dismiss\\', \\'' + recId + '\\', this)">⏭ Dismiss</button>';
              }
            }

            if (result.message) {
              const msg = document.createElement('div');
              msg.style.cssText = 'font-size: 0.8rem; color: #15803d; padding: 0.5rem; background: #f0fdf4; border-radius: 6px; margin-top: 0.5rem;';
              msg.textContent = '✓ ' + result.message;
              card.appendChild(msg);
              setTimeout(() => msg.remove(), 5000);
            }
          }
        } else {
          alert('Action failed: ' + (result.error || 'Unknown error'));
          btn.disabled = false;
          btn.textContent = originalText;
        }
      } catch (e) {
        alert('Error: ' + e.message);
        btn.disabled = false;
        btn.textContent = originalText;
      }
    }

    async function recAddNote(recId, btn) {
      const note = prompt('Add a progress note:');
      if (!note) return;

      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳...';

      try {
        const resp = await fetch('/dashboard/actions/progress/' + recId, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note })
        });
        const result = await resp.json();

        if (result.success) {
          // Add note to the card (works for both .action-item and .insight-card)
          const card = btn.closest('.action-item') || btn.closest('.insight-card');
          let notesContainer = card.querySelector('.rec-progress-notes');
          if (!notesContainer) {
            notesContainer = document.createElement('div');
            notesContainer.className = 'rec-progress-notes';
            notesContainer.innerHTML = '<div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>';
            const outcome = card.querySelector('.action-outcome') || card.querySelector('.insight-evidence');
            if (outcome) { outcome.after(notesContainer); }
            else {
              const steps = card.querySelector('.action-steps') || card.querySelector('.insight-actions');
              if (steps) steps.after(notesContainer);
            }
          }
          const noteEl = document.createElement('div');
          noteEl.className = 'rec-progress-note';
          noteEl.innerHTML = '<span class="rec-note-time">just now</span><span>' + escHtmlJS(note) + '</span>';
          notesContainer.appendChild(noteEl);

          btn.disabled = false;
          btn.textContent = originalText;
        } else {
          alert('Failed to add note: ' + (result.error || 'Unknown'));
          btn.disabled = false;
          btn.textContent = originalText;
        }
      } catch (e) {
        alert('Error: ' + e.message);
        btn.disabled = false;
        btn.textContent = originalText;
      }
    }

    function escHtmlJS(str) {
      const div = document.createElement('div');
      div.textContent = str;
      return div.innerHTML;
    }

    // ── Load recommendation lifecycle summary ────────────────────────
    async function loadLifecycleSummary() {
      const container = document.getElementById('lifecycle-content');
      if (!container) return;

      try {
        const resp = await fetch('/dashboard/actions/summary');
        const data = await resp.json();

        if (!data.success || data.totalRecommendations === 0) {
          container.innerHTML = '<p style="color: var(--text-light); padding: 0.5rem 0;">No recommendations tracked yet. Once the AI generates recommendations and you start acting on them, the full lifecycle loop will be visible here.</p>';
          return;
        }

        const sc = data.statusCounts || {};
        const q = data.quality;
        const lifecycle = q?.lifecycle || {};
        const eff = data.effectiveness;

        // Funnel visualization
        const totalRecs = data.totalRecommendations;
        const funnel = [
          { label: 'Generated', count: totalRecs, icon: '🆕' },
          { label: 'Viewed', count: sc.viewed + sc.acted + sc.completed, icon: '👁' },
          { label: 'In Progress', count: sc.acted, icon: '🔧' },
          { label: 'Completed', count: sc.completed, icon: '✅' },
          { label: 'Impact Measured', count: lifecycle.completed || 0, icon: '📊' }
        ];

        let html = '<div style="margin-bottom: 1.5rem;">';
        html += '<div style="font-size: 0.85rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.75rem;">RECOMMENDATION → ACTION → IMPACT → LEARNING LOOP</div>';
        html += '<div class="lifecycle-funnel">';
        funnel.forEach((stage, i) => {
          html += '<div class="funnel-stage' + (stage.count > 0 ? ' funnel-stage-active' : '') + '">';
          html += '<div class="funnel-count">' + stage.count + '</div>';
          html += '<div class="funnel-label">' + stage.icon + ' ' + stage.label + '</div>';
          html += '</div>';
          if (i < funnel.length - 1) html += '<div class="funnel-arrow">→</div>';
        });
        html += '</div>';

        // Dismissal & expiry stats
        if (sc.dismissed > 0 || sc.expired > 0) {
          html += '<div style="font-size: 0.8rem; color: var(--text-light); margin-top: 0.25rem;">';
          if (sc.dismissed) html += '⏭ ' + sc.dismissed + ' dismissed';
          if (sc.dismissed && sc.expired) html += ' · ';
          if (sc.expired) html += '⏰ ' + sc.expired + ' expired';
          html += '</div>';
        }
        html += '</div>';

        // Quality scores (if available)
        if (lifecycle.totalRecommendations > 0) {
          html += '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.75rem; margin-bottom: 1.5rem;">';
          const metrics = [
            { label: 'Action Rate', value: lifecycle.actionRate?.toFixed(0) + '%', color: lifecycle.actionRate > 30 ? '#15803d' : '#dc2626' },
            { label: 'Completion Rate', value: lifecycle.completionRate?.toFixed(0) + '%', color: lifecycle.completionRate > 20 ? '#15803d' : '#d97706' },
            { label: 'Avg Time to Action', value: lifecycle.avgTimeToAction ? lifecycle.avgTimeToAction.toFixed(1) + 'd' : 'N/A', color: 'var(--text)' },
            { label: 'Avg Time to Complete', value: lifecycle.avgTimeToCompletion ? lifecycle.avgTimeToCompletion.toFixed(1) + 'd' : 'N/A', color: 'var(--text)' }
          ];
          metrics.forEach(m => {
            html += '<div class="kpi-card"><div class="kpi-value" style="color:' + m.color + ';">' + m.value + '</div><div class="kpi-label">' + m.label + '</div></div>';
          });
          html += '</div>';
        }

        // Learning memory status
        if (q?.learningMemory) {
          const lm = q.learningMemory;
          html += '<div style="background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 1rem; font-size: 0.85rem;">';
          html += '<div style="font-weight: 600; margin-bottom: 0.5rem;">🧠 AI Learning Memory</div>';
          html += '<div style="color: var(--text-light);">The AI learns from your actions. ';
          if (lm.topInsight) {
            html += escHtmlJS(lm.topInsight);
          } else {
            html += 'Start completing recommendations to build the learning loop.';
          }
          html += '</div>';
          if (lm.actionabilityScore) {
            html += '<div style="margin-top: 0.5rem;">Actionability score: <strong>' + (lm.actionabilityScore * 100).toFixed(0) + '%</strong></div>';
          }
          html += '</div>';
        }

        // Impact effectiveness
        if (eff?.overall?.total > 0) {
          html += '<div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 1rem; font-size: 0.85rem; margin-top: 0.75rem;">';
          html += '<div style="font-weight: 600; margin-bottom: 0.5rem;">📈 Impact Effectiveness</div>';
          html += '<div>' + eff.overall.successful + ' of ' + eff.overall.total + ' measured recommendations showed positive impact';
          html += ' (' + ((eff.overall.successful / eff.overall.total) * 100).toFixed(0) + '% success rate)</div>';

          if (eff.recentWins?.length > 0) {
            html += '<div style="margin-top: 0.5rem; color: #15803d;">Recent wins: ' + eff.recentWins.slice(0, 3).map(w => escHtmlJS(w.title || w.recommendationId)).join(', ') + '</div>';
          }
          html += '</div>';
        }

        container.innerHTML = html;
      } catch (e) {
        container.innerHTML = '<p style="color: var(--text-light); padding: 0.5rem 0;">Could not load lifecycle data.</p>';
        console.warn('Lifecycle load failed:', e);
      }
    }

    // Load lifecycle data on page load
    loadLifecycleSummary();

    // Chart.js interactive charts
    const chartData = ${chartDataJSON};

    // Scatter Plot
    try {
      const scatterCtx = document.getElementById('scatterChart');
      if (scatterCtx && chartData.scatter.points.length > 0) {
        const quadrantColors = {
          QUICK_WINS: 'rgba(34,197,94,0.7)',
          HARVEST: 'rgba(59,130,246,0.7)',
          LONG_SHOTS: 'rgba(245,158,11,0.7)',
          MAINTAIN: 'rgba(107,114,128,0.5)'
        };

        // Group by quadrant
        const datasets = {};
        for (const p of chartData.scatter.points) {
          if (!datasets[p.quadrant]) {
            datasets[p.quadrant] = {
              label: chartData.scatter.quadrants[p.quadrant]?.label || p.quadrant,
              data: [],
              backgroundColor: quadrantColors[p.quadrant] || 'rgba(107,114,128,0.5)',
              pointRadius: [],
              pointHoverRadius: []
            };
          }
          datasets[p.quadrant].data.push({ x: p.x, y: p.y, query: p.query, score: p.score });
          datasets[p.quadrant].pointRadius.push(Math.max(4, p.size));
          datasets[p.quadrant].pointHoverRadius.push(Math.max(6, p.size + 2));
        }

        new Chart(scatterCtx, {
          type: 'scatter',
          data: { datasets: Object.values(datasets) },
          options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const d = ctx.raw;
                    return d.query + ' — Pos: ' + d.y.toFixed(1) + ', Imp: ' + d.x;
                  }
                }
              },
              legend: { position: 'top' }
            },
            scales: {
              x: { title: { display: true, text: 'Impressions' }, beginAtZero: true },
              y: { title: { display: true, text: 'Position (lower = better)' }, reverse: true, beginAtZero: true }
            }
          }
        });
      }
    } catch (e) { console.warn('Scatter chart failed:', e); }

    // Category Donut
    try {
      const catCtx = document.getElementById('categoryChart');
      if (catCtx && chartData.distribution.categories.length > 0) {
        new Chart(catCtx, {
          type: 'doughnut',
          data: {
            labels: chartData.distribution.categories.map(c => c.name),
            datasets: [{
              data: chartData.distribution.categories.map(c => c.count),
              backgroundColor: chartData.distribution.categories.map(c => c.color),
              borderWidth: 2,
              borderColor: '#fff'
            }]
          },
          options: {
            responsive: true,
            plugins: { legend: { position: 'bottom' } }
          }
        });
      }
    } catch (e) { console.warn('Category chart failed:', e); }

    // Priority Donut
    try {
      const priCtx = document.getElementById('priorityChart');
      if (priCtx && chartData.distribution.priorities.length > 0) {
        new Chart(priCtx, {
          type: 'doughnut',
          data: {
            labels: chartData.distribution.priorities.map(p => p.name),
            datasets: [{
              data: chartData.distribution.priorities.map(p => p.count),
              backgroundColor: chartData.distribution.priorities.map(p => p.color),
              borderWidth: 2,
              borderColor: '#fff'
            }]
          },
          options: {
            responsive: true,
            plugins: { legend: { position: 'bottom' } }
          }
        });
      }
    } catch (e) { console.warn('Priority chart failed:', e); }
  <\/script>
</body>
</html>`;
}

// ── Helper functions ──────────────────────────────────────────────────────

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatKPIValue(kpi) {
  if (kpi.format === 'percent') return `${kpi.value.toFixed(1)}%`;
  if (kpi.format === 'decimal') return kpi.value.toFixed(1);
  return Number(kpi.value).toLocaleString();
}

function getTrendArrow(trend) {
  if (trend === 'increasing' || trend === 'improving' || trend === 'opportunity') return '↑';
  if (trend === 'decreasing' || trend === 'declining') return '↓';
  return '→';
}

function renderAlertsList(alerts) {
  if (!alerts?.length) {
    return '<p style="color: var(--text-light); padding: 1rem;">No active alerts — your site is looking good! 🎉</p>';
  }

  const items = alerts.slice(0, 10).map(alert => `
    <li class="alert-item">
      <span class="alert-badge severity-${alert.severity}">${escHtml(alert.severity)}</span>
      <div>
        <div style="font-weight:500;font-size:0.9rem;">${escHtml(alert.message)}</div>
        <div style="font-size:0.8rem;color:var(--text-light);">${escHtml(alert.action)}</div>
      </div>
    </li>
  `).join('');

  return `<ul class="alert-list">${items}</ul>`;
}

/**
 * Render detailed action plan — combines AI recommendations with computed data-driven insights
 */
function renderActionPlan(recommendations, computedInsights, opportunities, consolidatedData, recStatusMap) {
  // AI recommendations (if available)
  const aiSection = recommendations?.length ? renderAIRecommendations(recommendations, recStatusMap) : '';

  // Data-driven computed insights (always available when data exists)
  const insightCards = computedInsights?.insights?.length
    ? computedInsights.insights.map(insight => renderInsightCard(insight, recStatusMap)).join('')
    : '';

  if (!aiSection && !insightCards) {
    return '<p style="color: var(--text-light); padding: 1rem;">No data available yet. Once analytics data is collected, actionable recommendations will appear here.</p>';
  }

  return `
    ${insightCards}
    ${aiSection ? `<div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 2px solid var(--border);">
      <div style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 1rem; font-weight: 600;">💡 AI-Generated Recommendations</div>
      ${aiSection}
    </div>` : ''}
  `;
}

function renderAIRecommendations(recommendations, recStatusMap = new Map()) {
  const renderActionItem = (rec) => {
    const priorityClass = `priority-${rec.priority || 'medium'}`;
    const impactText = rec.estimated_impact ? `${rec.estimated_impact} impact` : 'medium impact';
    const steps = rec.implementation_steps || rec.steps || ['Research and implement this recommendation'];

    // Get lifecycle status from batch data
    const tracked = recStatusMap.get(rec.id) || rec;
    const status = tracked.status || 'generated';
    const progressNotes = tracked.progressNotes || [];
    const hasImpact = tracked.impactMeasured;
    const impactSuccess = tracked.impact?.success;

    // Status badge rendering
    const statusLabels = {
      generated: '🆕 New',
      viewed: '👁 Viewed',
      acted: '🔧 In Progress',
      completed: '✅ Completed',
      dismissed: '⏭ Dismissed',
      expired: '⏰ Expired'
    };
    const statusLabel = statusLabels[status] || status;

    // Determine which action buttons to show
    const showStart = ['generated', 'viewed'].includes(status);
    const showProgress = status === 'acted';
    const showComplete = status === 'acted';
    const showDismiss = !['completed', 'dismissed', 'expired'].includes(status);
    const isResolved = ['completed', 'dismissed', 'expired'].includes(status);

    return `
      <div class="action-item" data-rec-id="${escHtml(rec.id || '')}" data-rec-status="${status}" style="${isResolved ? 'opacity: 0.7;' : ''}">
        <div class="action-header">
          <div>
            <div class="action-title">${escHtml(rec.title || rec.recommendation)}</div>
            <div class="action-meta">
              <span class="action-priority ${priorityClass}">${rec.priority || 'medium'}</span>
              <span class="action-impact">${impactText}</span>
              ${rec.category ? `<span style="color: var(--text-light);">${escHtml(rec.category)}</span>` : ''}
              <span class="rec-status-badge rec-status-${status}">${statusLabel}</span>
              ${hasImpact ? `<span class="rec-impact-badge ${impactSuccess ? 'rec-impact-positive' : 'rec-impact-neutral'}">${impactSuccess ? '📈 Positive Impact' : '📊 No Impact Yet'}</span>` : ''}
              ${status === 'completed' && !hasImpact ? '<span class="rec-impact-badge rec-impact-pending">⏳ Measuring impact...</span>' : ''}
            </div>
          </div>
        </div>
        <div class="action-steps">
          ${steps.map((step, i) => `
            <div class="action-step">
              <div class="action-step-number">${i + 1}</div>
              <div>${escHtml(step)}</div>
            </div>
          `).join('')}
        </div>
        ${rec.expected_outcome ? `
          <div class="action-outcome">
            <strong>Expected Outcome:</strong> ${escHtml(rec.expected_outcome)}
          </div>
        ` : ''}
        ${progressNotes.length > 0 ? `
          <div class="rec-progress-notes">
            <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
            ${progressNotes.map(note => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${formatTimeAgo(note.addedAt)}</span>
                <span>${escHtml(note.text)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
        ${rec.id ? `
          <div class="rec-lifecycle-bar">
            ${showStart ? `<button class="rec-btn rec-btn-start" onclick="recAction('start', '${escAttr(rec.id)}', this)">🚀 Start Working</button>` : ''}
            ${showProgress ? `<button class="rec-btn rec-btn-progress" onclick="recAddNote('${escAttr(rec.id)}', this)">📝 Add Note</button>` : ''}
            ${showComplete ? `<button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${escAttr(rec.id)}', this)">✅ Mark Complete</button>` : ''}
            ${showDismiss ? `<button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${escAttr(rec.id)}', this)">⏭ Dismiss</button>` : ''}
            ${isResolved ? `<span style="font-size: 0.8rem; color: var(--text-light);">
              ${status === 'completed' ? '🎯 Impact will be measured at 7, 14, and 28 days' : ''}
              ${status === 'dismissed' ? `Reason: ${escHtml(tracked.reason || 'not specified')}` : ''}
              ${status === 'expired' ? 'Auto-expired — no action taken' : ''}
            </span>` : ''}
          </div>
        ` : ''}
      </div>
    `;
  };

  return recommendations.map(renderActionItem).join('');
}

function renderInsightCard(insight, recStatusMap = new Map()) {
  const severityStyles = {
    critical: { bg: '#fef2f2', color: '#dc2626', label: 'Critical' },
    high: { bg: '#fffbeb', color: '#d97706', label: 'High Priority' },
    medium: { bg: '#eff6ff', color: '#2563eb', label: 'Medium' },
    low: { bg: '#f0fdf4', color: '#16a34a', label: 'Opportunity' }
  };
  const style = severityStyles[insight.severity] || severityStyles.medium;

  // Lifecycle tracking for computed insights
  const tracked = insight.id ? (recStatusMap.get(insight.id) || {}) : {};
  const status = tracked.status || 'generated';
  const progressNotes = tracked.progressNotes || [];
  const statusLabels = {
    generated: '🆕 New', viewed: '👁 Viewed', acted: '🔧 In Progress',
    completed: '✅ Completed', dismissed: '⏭ Dismissed', expired: '⏰ Expired'
  };
  const showStart = ['generated', 'viewed'].includes(status);
  const showProgress = status === 'acted';
  const showComplete = status === 'acted';
  const showDismiss = !['completed', 'dismissed', 'expired'].includes(status);
  const isResolved = ['completed', 'dismissed', 'expired'].includes(status);

  return `
    <div class="insight-card severity-${insight.severity}" data-rec-id="${escHtml(insight.id || '')}" data-rec-status="${status}" style="${isResolved ? 'opacity: 0.7;' : ''}">
      <div class="insight-header">
        <div class="insight-title">${escHtml(insight.title)}</div>
        <div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;">
          <span class="insight-severity" style="background: ${style.bg}; color: ${style.color};">${style.label}</span>
          ${insight.id ? `<span class="rec-status-badge rec-status-${status}">${statusLabels[status] || status}</span>` : ''}
        </div>
      </div>
      <div class="insight-why">${escHtml(insight.why)}</div>
      <div class="insight-actions">
        <div class="insight-actions-title">What to do</div>
        ${insight.actions.map(a => `
          <div class="insight-action-item">
            <span class="insight-action-bullet">→</span>
            <span>${escHtml(a)}</span>
          </div>
        `).join('')}
      </div>
      ${insight.evidence ? `<div class="insight-evidence">📊 ${escHtml(insight.evidence)}</div>` : ''}
      ${progressNotes.length > 0 ? `
        <div class="rec-progress-notes">
          <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
          ${progressNotes.map(note => `
            <div class="rec-progress-note">
              <span class="rec-note-time">${formatTimeAgo(note.addedAt)}</span>
              <span>${escHtml(note.text)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
      ${insight.id ? `
        <div class="rec-lifecycle-bar">
          ${showStart ? `<button class="rec-btn rec-btn-start" onclick="recAction('start', '${escAttr(insight.id)}', this)">🚀 Start Working</button>` : ''}
          ${showProgress ? `<button class="rec-btn rec-btn-progress" onclick="recAddNote('${escAttr(insight.id)}', this)">📝 Add Note</button>` : ''}
          ${showComplete ? `<button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${escAttr(insight.id)}', this)">✅ Mark Complete</button>` : ''}
          ${showDismiss ? `<button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${escAttr(insight.id)}', this)">⏭ Dismiss</button>` : ''}
          ${isResolved ? `<span style="font-size: 0.8rem; color: var(--text-light);">
            ${status === 'completed' ? '🎯 Impact will be measured at 7, 14, and 28 days' : ''}
            ${status === 'dismissed' ? 'Reason: ' + escHtml(tracked.reason || 'not specified') : ''}
            ${status === 'expired' ? 'Auto-expired — no action taken' : ''}
          </span>` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

/**
 * Render a prominent CTA banner encouraging the user to run the content crawl.
 * Shown when no content audit data exists.
 */
function renderContentCTABanner() {
  return `
    <div class="cta-banner" id="cta-banner">
      <h2>🔍 Get Page-Level SEO Recommendations</h2>
      <p>Scan your actual website pages to get specific before/after suggestions for titles, meta descriptions, schema markup, and more — all merged with your search performance data.</p>
      <button class="cta-btn" onclick="triggerContentCrawl()" id="cta-crawl-btn">
        🚀 Scan My Pages Now
      </button>
      <div class="cta-steps">
        <div class="cta-step"><span class="cta-step-num">1</span> We crawl your pages</div>
        <div class="cta-step"><span class="cta-step-num">2</span> Analyze SEO elements</div>
        <div class="cta-step"><span class="cta-step-num">3</span> Show before/after fixes</div>
      </div>
    </div>
  `;
}

/**
 * Render the Content Audit section — shows specific before/after recommendations
 * for each crawled page, merged with GSC performance data.
 */
function renderContentAuditSection(contentInsights, contentAudit) {
  // No content audit data at all — caller shows CTA banner instead
  if (!contentAudit && (!contentInsights || contentInsights.length === 0)) {
    return '';
  }

  // Have content audit but no performance-merged insights
  const pages = contentInsights?.length ? contentInsights : (contentAudit?.pages || []);
  if (pages.length === 0) {
    return '';
  }

  const summary = contentAudit?.summary || {};

  return `
    <div class="section">
      <div class="section-title" onclick="toggleSection(this)">
        🔍 Content Audit — Page-Level Recommendations
        <span style="font-size: 0.8rem; font-weight: 400; color: var(--text-light);">(${pages.length} pages analyzed)</span>
      </div>
      <div class="section-body">
        ${summary.totalSuggestions ? `
          <div style="display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem;">
            <div class="kpi-card" style="flex: 1; min-width: 120px;">
              <div class="kpi-value" style="color: #dc2626;">${summary.criticalIssues || 0}</div>
              <div class="kpi-label">Critical Issues</div>
            </div>
            <div class="kpi-card" style="flex: 1; min-width: 120px;">
              <div class="kpi-value" style="color: #d97706;">${summary.warningIssues || 0}</div>
              <div class="kpi-label">Warnings</div>
            </div>
            <div class="kpi-card" style="flex: 1; min-width: 120px;">
              <div class="kpi-value">${summary.totalSuggestions || 0}</div>
              <div class="kpi-label">Total Suggestions</div>
            </div>
            <div class="kpi-card" style="flex: 1; min-width: 120px;">
              <div class="kpi-value">${summary.avgWordCount || 0}</div>
              <div class="kpi-label">Avg Word Count</div>
            </div>
          </div>
        ` : ''}
        ${pages.map((page, idx) => renderContentAuditCard(page, idx)).join('')}
        <div style="text-align: center; padding: 0.75rem; margin-top: 0.5rem;">
          <button class="admin-btn admin-btn-crawl" onclick="triggerContentCrawl()" style="font-size: 0.85rem;">🔄 Re-scan Pages</button>
          <span style="font-size: 0.8rem; color: var(--text-light); margin-left: 0.5rem;">Last scanned: ${escHtml(contentAudit?.analyzedAt ? new Date(contentAudit.analyzedAt).toLocaleString() : 'unknown')}</span>
        </div>
      </div>
    </div>
  `;
}

/**
 * Render a single content audit card for a page.
 */
function renderContentAuditCard(page, idx) {
  const url = page.url || page.path || '(unknown)';
  const path = safeURLPath(url) || url;
  const el = page.elements || {};
  const perf = page.performance || {};
  const actions = page.specificActions || page.suggestions || [];
  const issues = page.issues || [];

  const criticalCount = issues.filter(i => i.severity === 'critical').length;
  const warningCount = issues.filter(i => i.severity === 'warning').length;
  const hasImpressions = perf.impressions > 0;

  return `
    <div class="content-audit-card">
      <div class="content-audit-header">
        <div style="flex: 1;">
          <div class="content-audit-url">${escHtml(path)}</div>
          <div style="font-size: 0.8rem; color: var(--text-light); margin-top: 2px;">
            ${hasImpressions ? `${perf.impressions} imp · ${perf.clicks} clicks · pos ${(perf.position || 0).toFixed(1)}` : 'No search data yet'}
            ${el.wordCount ? ` · ${el.wordCount} words` : ''}
          </div>
        </div>
        <div class="content-audit-badges">
          ${criticalCount > 0 ? `<span class="content-audit-badge" style="background:#fee2e2;color:#dc2626;">${criticalCount} critical</span>` : ''}
          ${warningCount > 0 ? `<span class="content-audit-badge" style="background:#fef3c7;color:#d97706;">${warningCount} warnings</span>` : ''}
          ${actions.length > 0 ? `<span class="content-audit-badge" style="background:#dbeafe;color:#1d4ed8;">${actions.length} fixes</span>` : ''}
          <span class="chevron">▶</span>
        </div>
      </div>
      <div class="content-audit-body">
        ${actions.length > 0 ? `
          <div style="margin-top: 0.75rem;">
            <div style="font-size: 0.85rem; font-weight: 600; margin-bottom: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-light);">Specific Changes</div>
            ${actions.map(action => renderBeforeAfterAction(action)).join('')}
          </div>
        ` : ''}
        ${issues.length > 0 ? `
          <div style="margin-top: 1rem;">
            <div style="font-size: 0.85rem; font-weight: 600; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-light);">Issues Found</div>
            ${issues.map(issue => `
              <div style="display: flex; gap: 0.5rem; align-items: flex-start; margin-bottom: 0.4rem;">
                <span class="content-audit-badge" style="background: ${issue.severity === 'critical' ? '#fee2e2; color: #dc2626' : issue.severity === 'warning' ? '#fef3c7; color: #d97706' : '#e0f2fe; color: #0284c7'};">${issue.severity}</span>
                <span style="font-size: 0.85rem; color: var(--text);">${escHtml(issue.message)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
        ${el.title ? `
          <div style="margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid var(--border);">
            <div style="font-size: 0.85rem; font-weight: 600; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-light);">Current Elements</div>
            <div style="font-size: 0.85rem; margin-bottom: 0.3rem;"><strong>Title:</strong> ${escHtml(el.title)} <span style="color:var(--text-light);">(${el.titleLength} chars)</span></div>
            ${el.metaDescription ? `<div style="font-size: 0.85rem; margin-bottom: 0.3rem;"><strong>Description:</strong> ${escHtml(el.metaDescription)} <span style="color:var(--text-light);">(${el.metaDescriptionLength} chars)</span></div>` : '<div style="font-size: 0.85rem; margin-bottom: 0.3rem; color: #dc2626;"><strong>Description:</strong> ⚠️ Missing</div>'}
            ${el.h1s?.length ? `<div style="font-size: 0.85rem; margin-bottom: 0.3rem;"><strong>H1:</strong> ${el.h1s.map(h => escHtml(h)).join(' | ')}</div>` : '<div style="font-size: 0.85rem; margin-bottom: 0.3rem; color: #d97706;"><strong>H1:</strong> ⚠️ Missing</div>'}
            ${el.h2Count > 0 ? `<div style="font-size: 0.85rem; margin-bottom: 0.3rem;"><strong>H2s:</strong> ${el.h2Count} subheadings</div>` : ''}
            <div style="font-size: 0.85rem; margin-bottom: 0.3rem;"><strong>Schema:</strong> ${el.hasSchema ? el.schemas?.map(s => s.type).join(', ') : '⚠️ None'}</div>
            <div style="font-size: 0.85rem;"><strong>Links:</strong> ${el.internalLinks || 0} internal, ${el.externalLinks || 0} external</div>
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

/**
 * Render a before/after action with copy button.
 */
function renderBeforeAfterAction(action) {
  const priorityColors = {
    critical: { bg: '#fee2e2', color: '#dc2626' },
    high: { bg: '#fef3c7', color: '#d97706' },
    medium: { bg: '#dbeafe', color: '#1d4ed8' },
    low: { bg: '#dcfce7', color: '#16a34a' }
  };
  const pc = priorityColors[action.priority] || priorityColors.medium;

  return `
    <div style="margin-bottom: 1rem;">
      <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;">
        <span class="content-audit-badge" style="background: ${pc.bg}; color: ${pc.color};">${action.priority || 'medium'}</span>
        <strong style="font-size: 0.9rem;">${escHtml(action.type?.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || 'Optimization')}</strong>
        ${action.estimatedImpact ? `<span class="impact-estimate">${escHtml(action.estimatedImpact)}</span>` : ''}
      </div>
      <div class="before-after">
        <div class="before-box">
          <div class="ba-label">❌ Current</div>
          <div class="ba-text">${escHtml(action.before || action.current || '(empty)')}</div>
        </div>
        <div class="after-box">
          <div class="ba-label">✅ Suggested</div>
          <div class="ba-text">${escHtml(action.after || action.suggested || '')}</div>
          <button class="copy-btn" onclick="event.stopPropagation(); copyText('${escAttr(action.after || action.suggested || '')}', this)">📋 Copy</button>
        </div>
      </div>
      ${action.why || action.reason ? `<div class="action-reason">${escHtml(action.why || action.reason)}</div>` : ''}
    </div>
  `;
}

function safeURLPath(url) {
  try { return new URL(url).pathname; } catch { return null; }
}

function escAttr(str) {
  return String(str || '').replace(/'/g, "\\'").replace(/\n/g, ' ');
}

function formatTimeAgo(dateStr) {
  if (!dateStr) return '';
  try {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(dateStr).toLocaleDateString();
  } catch { return ''; }
}

/**
 * Render executive summary — the narrative of what's happening
 */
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
function computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData) {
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

  // ── Build Actionable Insights ──────────────────────────────────────

  // Insight 1: CTR Crisis (if applicable)
  if (totalImpressions >= 50 && totalClicks === 0) {
    insights.push({
      id: 'insight-ctr-crisis',
      severity: 'critical',
      title: 'Fix Your Search Snippets — You\'re Invisible Despite Ranking',
      why: `Google is showing your pages ${totalImpressions} times but nobody clicks. Your page titles and meta descriptions aren't compelling enough to earn clicks. This is the #1 thing holding your site back right now.`,
      actions: [
        'Audit every page title — make them specific, benefit-oriented, and include your target keyword naturally',
        'Write unique meta descriptions (150-160 chars) for every page that include a clear value proposition and call-to-action',
        'Add structured data (FAQ schema, How-to schema) to earn rich snippets that stand out in search results',
        'Study the top-ranking competitors for your keywords — what do their titles and descriptions say that yours don\'t?',
        'Consider adding the current year, numbers, or power words ("Complete Guide", "Step-by-Step") to titles'
      ],
      evidence: `${totalImpressions} impressions, 0 clicks, 0.0% CTR across all pages and all countries`
    });
  }

  // Insight 2: Page-1 keyword opportunities
  if (page1NoClicks.length > 0) {
    const topOps = page1NoClicks.sort((a, b) => b.x - a.x).slice(0, 5);
    const keywordList = topOps.map(p => `"${p.query}" (pos ${p.y.toFixed(1)}, ${p.x} imp)`);

    insights.push({
      id: 'insight-page1-keywords',
      severity: 'high',
      title: 'Optimize Titles for Your Page-1 Keywords',
      why: `You have ${page1NoClicks.length} keywords ranking on page 1 with zero clicks. These are your fastest path to traffic — they already rank well, they just need better search snippets.`,
      actions: [
        ...keywordList.map(kw => `Rewrite title/description for: ${kw}`),
        'For each keyword, search Google yourself and compare your snippet against competitors — what makes theirs more clickable?'
      ],
      evidence: `${page1NoClicks.length} page-1 keywords generating ${page1NoClicks.reduce((s, p) => s + p.x, 0)} impressions with 0 clicks`
    });
  }

  // Insight 3: Critical pages
  if (criticalPages.length > 0) {
    const pageActions = criticalPages.slice(0, 3).map(p => {
      const url = p.page.replace(/^https?:\/\/[^/]+/, '');
      const reason = p.metrics.clicks === 0 && p.metrics.impressions > 0
        ? `${p.metrics.impressions} impressions, 0 clicks — rewrite title and meta description`
        : `Position ${p.metrics.position?.toFixed(1)} — improve content depth and internal linking`;
      return `${url}: ${reason}`;
    });

    insights.push({
      id: 'insight-critical-pages',
      severity: 'high',
      title: `${criticalPages.length} Pages Need Urgent Attention`,
      why: `These pages are underperforming significantly — declining positions, zero CTR, or both. Without action, they'll continue to lose visibility.`,
      actions: pageActions,
      evidence: `${criticalPages.length} pages flagged as critical based on position trends, CTR, and impression volume`
    });
  }

  // Insight 4: Content-intent mismatch (high position, high impressions, 0 clicks)
  const harvestOpps = points.filter(p => p.quadrant === 'HARVEST' || (p.y <= 3 && p.x >= 10));
  if (harvestOpps.length > 0) {
    insights.push({
      id: 'insight-intent-mismatch',
      severity: 'medium',
      title: 'Top-3 Rankings Not Converting to Clicks',
      why: `You have ${harvestOpps.length} keywords in the top 3 positions that aren't generating clicks. This usually means the search result snippet doesn't match what the searcher is looking for, or competitors have richer snippets (FAQ dropdowns, star ratings, etc).`,
      actions: [
        'Search for these keywords in Google and screenshot your result vs competitors',
        'Add FAQ schema markup to pages ranking for question-based queries',
        'Ensure your page titles exactly match the search intent — informational queries need "What is..." or "How to..." phrasing',
        'Check if Google is showing a featured snippet above your result — if so, format your content to win it'
      ],
      evidence: `${harvestOpps.length} top-3 keywords: ${harvestOpps.slice(0, 3).map(p => `"${p.query}"`).join(', ')}`
    });
  }

  // Insight 5: Striking distance keywords
  const strikingDistance = points.filter(p => p.y > 10 && p.y <= 20 && p.x >= 5);
  if (strikingDistance.length > 0) {
    insights.push({
      id: 'insight-striking-distance',
      severity: 'medium',
      title: `${strikingDistance.length} Keywords in Striking Distance (Positions 11-20)`,
      why: `These keywords are just off page 1. Pushing them onto page 1 could dramatically increase visibility and clicks, since page 1 results get ~90% of all clicks.`,
      actions: [
        'Add more comprehensive, in-depth content to the pages ranking for these keywords',
        'Build internal links from your stronger pages pointing to these pages using the target keyword as anchor text',
        'Update the content with fresh data, examples, or case studies to signal relevance to Google',
        ...strikingDistance.slice(0, 3).map(p => `Target: "${p.query}" (currently position ${p.y.toFixed(1)}, ${p.x} impressions)`)
      ],
      evidence: `${strikingDistance.length} keywords on page 2, total ${strikingDistance.reduce((s, p) => s + p.x, 0)} impressions`
    });
  }

  // Insight 6: Declining keywords
  const decliningKeywords = (sparklineData?.sparklines || []).filter(s => s.direction === 'declining' || s.direction === 'slightly_declining');
  if (decliningKeywords.length >= 3) {
    insights.push({
      id: 'insight-declining-keywords',
      severity: 'medium',
      title: `${decliningKeywords.length} Keywords Are Losing Position`,
      why: `${decliningKeywords.length} keywords show a declining position trend. If this continues, you'll lose impressions and any chance of earning clicks from these terms.`,
      actions: [
        'Refresh the content for pages ranking for declining keywords — add new sections, update statistics, improve examples',
        'Check if competitors have published newer, better content for these topics',
        'Strengthen internal linking to pages with declining keywords',
        ...decliningKeywords.slice(0, 3).map(s => `Declining: "${s.query}" — currently position ${s.currentPosition?.toFixed(1)}`)
      ],
      evidence: `${decliningKeywords.length} of ${sparklineData?.sparklines?.length || 0} tracked keywords showing negative position trends`
    });
  }

  return { verdict, findings, insights };}