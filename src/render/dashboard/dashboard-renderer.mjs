/**
 * Dashboard Renderer — Thin Orchestrator
 *
 * Coordinates all dashboard sub-modules to produce the final HTML page.
 * All heavy logic has been extracted into focused modules:
 *   - insight-engine.mjs      → computeDataDrivenInsights()
 *   - insight-renderer.mjs    → renderComputedInsights, renderPageDetailCards, renderAIRecommendations
 *   - section-renderers.mjs   → KPI strip, executive summary, geo table, action plan, content audit
 *   - dashboard-html.mjs      → buildDashboardHTML() template
 *   - dashboard-assets.mjs    → getDashboardCSS(), getDashboardJS() inlined strings
 *   - svg-charts.mjs          → SVG chart renderers
 *   - data-formatter.mjs      → Data formatting for charts
 */

import {
  renderScatterPlot,
  renderSparklines,
  renderGeoHeatmap,
  renderPageHealthCards,
  renderImpactTimeline,
  renderDonutChart,
  renderKPIStrip,
} from '../../visualization/shared/svg-charts.mjs';

import {
  formatScatterPlotData,
  formatSparklineData,
  formatGeoHeatmapData,
  formatPageHealthCards,
  formatImpactTimeline,
  formatKPICards,
  formatDistributionData,
} from '../../visualization/shared/data-formatter.mjs';

import { mergeContentWithPerformance } from '../../extractors/content-analyzer.mjs';
import { computeDataDrivenInsights } from '../../visualization/shared/insight-engine.mjs';
import { renderComputedInsights, renderAIRecommendations } from '../../visualization/shared/insight-renderer.mjs';
import {
  renderKPIStripHTML,
  renderExecutiveSummary,
  renderActionPlanHTML,
  renderGeoTable,
  renderContentAuditSection,
} from '../../visualization/shared/section-renderers.mjs';
import { buildDashboardHTML } from './entry.mjs';
import { getDashboardCSS, getDashboardJS } from '../../assets/dashboard-assets.mjs';

/**
 * Render the full analytics dashboard HTML page.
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
export function renderDashboard(analyticsData = {}, branding = {}) {
  const data = analyticsData || {};
  const {
    consolidatedData = {},
    opportunities = null,
    trends = null,
    clusters = null,
    aiResult = null,
    recommendationBatches = [],
    contentAudit = null,
    intentAnalysis = null,
    serpAnalysis = null,
    indexingResults = null,
    anomalyResults = null,
  } = data;

  // ── Prepare chart data ──────────────────────────────────────────────────
  const scatterData = formatScatterPlotData(opportunities, trends);
  const sparklineData = formatSparklineData(trends, consolidatedData);
  const geoData = formatGeoHeatmapData(consolidatedData);
  const pageData = formatPageHealthCards(opportunities, trends, clusters, consolidatedData);
  const timelineData = formatImpactTimeline(recommendationBatches);
  const kpiData = formatKPICards(consolidatedData, opportunities, trends, aiResult);
  const recs = aiResult?.recommendations || [];
  const distData = formatDistributionData(recs);

  // ── Merge content audit with performance data ───────────────────────────
  let contentInsights = null;
  if (contentAudit?.pages?.length) {
    try {
      contentInsights = mergeContentWithPerformance(contentAudit, consolidatedData);
    } catch {
      /* content analyzer merge failed */
    }
  }

  // ── Compute data-driven insights (always available, no AI dependency) ───
  const extras = { intentAnalysis, serpAnalysis, indexingResults, anomalyResults };
  const computedInsights = computeDataDrivenInsights(
    scatterData,
    pageData,
    sparklineData,
    geoData,
    kpiData,
    consolidatedData,
    contentInsights,
    extras
  );

  // ── Combine AI + computed insights for distribution charts ──────────────
  const allInsights = [
    ...recs,
    ...(computedInsights?.insights || []).map((insight) => ({
      id: insight.id,
      category: 'data_driven',
      priority:
        insight.severity === 'critical' ? 'high' : insight.severity === 'high' ? 'high' : 'medium',
    })),
  ];
  const updatedDistData = formatDistributionData(allInsights);

  // ── Build recommendation status lookup ──────────────────────────────────
  const recStatusMap = new Map();
  for (const batch of recommendationBatches) {
    for (const rec of batch.recommendations || []) {
      if (rec.id) {
        recStatusMap.set(rec.id, rec);
      }
    }
  }
  for (const insight of computedInsights?.insights || []) {
    if (insight.id && !recStatusMap.has(insight.id)) {
      recStatusMap.set(insight.id, {
        id: insight.id,
        status: 'generated',
        title: insight.title,
        source: 'computed-insight',
      });
    }
  }

  // ── Generate SVG fallbacks (server-side rendering) ──────────────────────
  const svgKPIs = renderKPIStrip(kpiData.kpis, { width: 900 });
  const svgScatter = renderScatterPlot(scatterData, {
    width: 700,
    height: 450,
    title: 'Keyword Opportunity Map',
  });
  const svgSparklines = renderSparklines(sparklineData, { width: 600 });
  const svgGeo = renderGeoHeatmap(geoData, { width: 600 });
  const svgPages = renderPageHealthCards(pageData, { width: 700 });
  const svgTimeline = renderImpactTimeline(timelineData, { width: 600 });
  const svgCategories = renderDonutChart(updatedDistData.categories, {
    width: 240,
    title: 'By Category',
  });
  const svgPriorities = renderDonutChart(updatedDistData.priorities, {
    width: 240,
    title: 'By Priority',
  });

  // ── Serialize chart data for client-side Chart.js ───────────────────────
  const chartDataJSON = JSON.stringify({
    scatter: scatterData,
    sparklines: sparklineData,
    geo: geoData,
    pages: pageData,
    timeline: timelineData,
    kpis: kpiData,
    distribution: updatedDistData,
    contentInsights: contentInsights,
  });

  // ── Build section HTML ──────────────────────────────────────────────────
  const timestamp = consolidatedData?.metadata?.extractedAt
    ? new Date(consolidatedData.metadata.extractedAt).toLocaleString()
    : 'No data yet';
  const kpiStripHTML = renderKPIStripHTML(kpiData);
  const executiveSummaryHTML = renderExecutiveSummary(computedInsights, kpiData, pageData);
  const actionPlanHTML = renderActionPlanHTML(
    recs,
    computedInsights,
    recStatusMap,
    renderComputedInsights,
    renderAIRecommendations
  );
  const geoTableHTML = renderGeoTable(geoData);
  const dataRange = consolidatedData?.metadata?.dateRange || 'Unknown';
  const gscEndDate = consolidatedData?.metadata?.gscEndDate || null;
  const auditTime = contentAudit?.analyzedAt
    ? new Date(contentAudit.analyzedAt).toLocaleString()
    : 'Not audited';
  const contentAuditHTML = renderContentAuditSection(contentInsights, contentAudit);

  // ── Build per-source status breakdown ───────────────────────────────────
  const dims = consolidatedData?.metadata?.dimensions || {};
  const summary = consolidatedData?.summary || {};
  const sourceParts = [];
  if (dims.gscQueries > 0 || dims.gscDays > 0) {
    sourceParts.push(`GSC: ${dims.gscQueries || 0} queries, ${dims.gscDays || 0} days`);
  } else {
    sourceParts.push('GSC: no data');
  }
  if (dims.bingQueries > 0 || dims.bingDays > 0) {
    sourceParts.push(`Bing: ${dims.bingQueries || 0} queries`);
  } else {
    sourceParts.push('Bing: no data');
  }
  if (summary.cfVisitors > 0 || summary.cfPageViews > 0 || dims.cfTopPages > 0) {
    sourceParts.push(`CF: ${(summary.cfVisitors || 0).toLocaleString()} visitors`);
  } else {
    sourceParts.push('CF: no data');
  }
  const sourceBreakdown = sourceParts.join(' · ');

  // ── Assemble final HTML ─────────────────────────────────────────────────
  return buildDashboardHTML(
    {
      timestamp,
      kpiStripHTML,
      executiveSummaryHTML,
      actionPlanHTML,
      contentAuditHTML,
      svgScatter,
      svgCategories,
      svgPriorities,
      svgTimeline,
      svgGeo,
      geoTableHTML,
      svgPages,
      svgSparklines,
      chartDataJSON,
      dataRange,
      gscEndDate,
      auditTime,
      sourceBreakdown,
    },
    getDashboardCSS(),
    getDashboardJS(),
    branding
  );
}
