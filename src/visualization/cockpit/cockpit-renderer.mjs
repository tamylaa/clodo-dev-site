/**
 * Visibility Cockpit — Renderer
 *
 * A focused, progressive-disclosure command center that surfaces
 * only what matters RIGHT NOW. Built on the same data and insight
 * engine as the full dashboard, but designed around three principles:
 *
 *   1. Focus  — Show the top 3 priorities, not everything at once
 *   2. Flow   — Guide the user through one task at a time
 *   3. Delight — Celebrate progress, reduce cognitive load
 *
 * Three views:
 *   Pulse  → Health score + top priorities + quick wins + progress
 *   Action → Step-by-step page-level task flow with inline interactions
 *   Explore → Charts and full insight list (on demand)
 */

import {
  formatScatterPlotData,
  formatSparklineData,
  formatGeoHeatmapData,
  formatPageHealthCards,
  formatKPICards
} from '../data-formatter.mjs';

import { mergeContentWithPerformance } from '../../extractors/content-analyzer.mjs';
import { computeDataDrivenInsights } from '../insight-engine.mjs';
import { buildCockpitHTML } from './cockpit-html-refactored.mjs';

// Domain-specific computation modules
import { rankPriorities, estimateInsightImpact, estimateInsightEffort, estimateEffortTime } from './utils/ranking-engine.mjs';
import { computeHealthScore } from './utils/health-scorer.mjs';
import { computeSiteHealth } from './utils/site-health-scorer.mjs';
import { extractKPIs, computeProgress, computeKPITrend, computeWoWDeltas } from './utils/kpi-calculator.mjs';
import { computeGeoOpportunities, generateGeoRecommendation } from './utils/geo-analyzer.mjs';
import { buildTimeContext, computePeriodKPIs } from './utils/time-context.mjs';
import { diagnose, extractDiagnosticSignals } from '../../analysis/diagnostic-engine.mjs';
import { assignTier, computeWeeklyAggregates } from './utils/milestone-tiers.mjs';

// Impact tracking for measurement feedback loop
import { generateCheckIns } from '../../feedback/impact-tracker.mjs';

// ═══════════════════════════════════════════════════════════════════
// MAIN RENDER
// ═══════════════════════════════════════════════════════════════════

export function renderCockpit(analyticsData = {}) {
  const {
    consolidatedData = {},
    opportunities = null,
    trends = null,
    clusters = null,
    aiResult = null,
    recommendationBatches = [],
    contentAudit = null,
    contentRewrites = null,
    intentAnalysis = null,
    serpAnalysis = null,
    indexingResults = null,
    anomalyResults = null,
    aiEngineStatus = null,
    impactData = null,
    predictions = null,
    pageSpeed = null,
    backlinks = null,
    contentBriefs = null,
    backlinkTrends = null
  } = analyticsData || {};

  // ── Reuse existing data formatters ──────────────────────────────────
  const scatterData = formatScatterPlotData(opportunities, trends);
  const sparklineData = formatSparklineData(trends, consolidatedData);
  const geoData = formatGeoHeatmapData(consolidatedData);
  const pageData = formatPageHealthCards(opportunities, trends, clusters, consolidatedData);
  const kpiData = formatKPICards(consolidatedData, opportunities, trends, aiResult);

  // ── Content audit merge ─────────────────────────────────────────────
  let contentInsights = null;
  if (contentAudit?.pages?.length) {
    try {
      contentInsights = mergeContentWithPerformance(contentAudit, consolidatedData);
    } catch { /* silent */ }
  }

  // ── Compute data-driven insights (same engine as dashboard) ─────────
  const extras = { intentAnalysis, serpAnalysis, indexingResults, anomalyResults };
  const computedResult = computeDataDrivenInsights(
    scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData, contentInsights, extras
  );

  // ── Build recommendation status lookup ──────────────────────────────
  const recStatusMap = new Map();
  for (const batch of recommendationBatches) {
    for (const rec of (batch.recommendations || [])) {
      if (rec.id) recStatusMap.set(rec.id, rec);
    }
  }

  // ── Executive summary (verdict + findings from insight engine) ──────
  const verdict = computedResult?.verdict || null;
  const findings = computedResult?.findings || [];

  // ── Rank priorities ─────────────────────────────────────────────────
  const allInsights = computedResult?.insights || [];
  const aiRecs = aiResult?.recommendations || [];
  const ranked = rankPriorities(allInsights, aiRecs, recStatusMap, {
    totalImpressions: consolidatedData?.summary?.totalImpressions || 0,
    totalClicks: consolidatedData?.summary?.totalClicks || 0
  });
  const quickWins = extractQuickWins(allInsights, recStatusMap);

  // ── Health score ────────────────────────────────────────────────────
  const health = computeHealthScore(consolidatedData, kpiData, allInsights, contentInsights, pageSpeed);

  // ── Site Health composite score (CWV + technical + server) ─────────
  const siteHealth = computeSiteHealth({
    cwvScore: pageSpeed?.summary?.avgPerformanceScore ?? null,
    criticalIssues: allInsights.filter(i => i.severity === 'critical').length,
    highIssues: allInsights.filter(i => i.severity === 'high').length,
    mediumIssues: allInsights.filter(i => i.severity === 'medium').length,
    cacheHitRate: (consolidatedData?.summary?.cfCacheHitRate) ?? null
  });

  // ── KPI summary ─────────────────────────────────────────────────────
  const kpis = extractKPIs(kpiData);

  // ── Progress tracking ───────────────────────────────────────────────
  const progress = computeProgress(allInsights, aiRecs, recStatusMap);

  // ── Metadata ────────────────────────────────────────────────────────
  const summary = consolidatedData?.summary || {};
  const dimensions = consolidatedData?.metadata?.dimensions || {};

  // Derive site domain from page URLs
  const firstPage = consolidatedData?.gsc?.pages?.[0]?.page || '';
  const siteUrl = firstPage ? new URL(firstPage).origin : '';
  const siteDomain = siteUrl ? new URL(siteUrl).hostname : 'your site';

  const meta = {
    timestamp: consolidatedData?.metadata?.extractedAt
      ? new Date(consolidatedData.metadata.extractedAt).toLocaleString()
      : 'No data yet',
    gscEndDate: consolidatedData?.metadata?.gscEndDate || null,
    dateRange: consolidatedData?.metadata?.dateRange || null,
    sourceCount: consolidatedData?.metadata?.sourceCount || 0,
    totalInsights: allInsights.length + aiRecs.length,
    siteDomain,
    siteUrl,
    dimensions: {
      queries: (dimensions.gscQueries || 0) + (dimensions.bingQueries || 0),
      pages: dimensions.gscPages || 0,
      countries: dimensions.cfCountries || 0
    }
  };

  // ── Summary stats for context ────────────────────────────────────────
  const siteStats = {
    totalPages: dimensions.gscPages || 0,
    totalQueries: (dimensions.gscQueries || 0) + (dimensions.bingQueries || 0),
    trafficTrend: summary.trafficTrend || 'stable',
    topQueries: (summary.topQueries || []).slice(0, 5),
    strikingDistance: (summary.strikingDistance || []).slice(0, 5),
    highImpLowCtr: (summary.highImpLowCtr || []).slice(0, 5),
    devices: consolidatedData?.deviceBreakdown || null,
    cfVisitors: summary.cfVisitors || 0,
    cfPageViews: summary.cfPageViews || 0,
    cfCacheHitRate: summary.cfCacheHitRate || 0
  };

  // ── Keyword trend summary ────────────────────────────────────────────
  const sparklines = sparklineData?.sparklines || [];
  const improving = sparklines.filter(s => s.direction === 'improving').length;
  const declining = sparklines.filter(s => s.direction === 'declining').length;
  const stable = sparklines.length - improving - declining;
  const keywordTrends = { total: sparklines.length, improving, declining, stable };

  // ── AI Engine forecasts (from predictions or trend analysis) ────
  const aiForecasts = predictions?.aiForecasts || trends?.aiForecasts || null;

  // ── Site-wide KPI trend (daily aggregates for chart) ─────────────
  const kpiTrend = computeKPITrend(consolidatedData);

  // ── Week-over-week comparison deltas ────────────────────────────
  const wowDeltas = computeWoWDeltas(kpiTrend);

  // ── Time context (canonical period for all Pulse components) ────
  const timeContext = buildTimeContext(kpiTrend, '7d');

  // ── Period-scoped KPIs (replace cumulative totals for Pulse) ────
  const periodKPIs = computePeriodKPIs(timeContext);

  // ── Diagnostic Engine ───────────────────────────────────────────
  const diagnosticSignals = extractDiagnosticSignals({
    periodKPIs,
    indexingResults,
    scatterData,
    sparklineData,
    insights: allInsights,
    ranked,
    consolidatedData
  });
  const diagnosis = diagnose(diagnosticSignals);

  // ── Action event markers (for sparkline overlays) ───────────────
  const actionEvents = extractActionEvents(recommendationBatches);

  // ── Generate impact check-ins from completed measurements ──────
  let checkIns = [];
  if (impactData?.measurements) {
    try {
      checkIns = generateCheckIns(impactData.measurements);
    } catch (error) {
      console.warn('Failed to generate check-ins:', error);
    }
  }

  // ── Geo opportunity scoring ─────────────────────────────────────
  const geoOpportunities = computeGeoOpportunities(geoData);

  // ── Page-1 zero-click keywords (for Unconverted Rankings card) ──
  const scatterPoints = scatterData?.points || scatterData || [];
  const page1ZeroClicks = Array.isArray(scatterPoints)
    ? scatterPoints.filter(p => p.y <= 10 && (p.clicks === 0 || p.x >= 5))
    : [];
  const page1ZeroClickCount = page1ZeroClicks.length;

  // ── Near-miss keywords (position 4–10 for Untapped Potential) ───
  const nearMissKeywords = Array.isArray(scatterPoints)
    ? scatterPoints.filter(p => p.y >= 4 && p.y <= 10)
    : [];
  const nearMissCount = nearMissKeywords.length;

  // ── Weekly aggregates for KPI sparklines ────────────────────────
  const weeklyAggregates = computeWeeklyAggregates(kpiTrend, 8);

  // ── Site performance tier (for milestone computation) ───────────
  const siteTier = assignTier(periodKPIs?.impressions || kpis.impressions || 0);

  return buildCockpitHTML({
    health, kpis, ranked, quickWins, progress, meta,
    allInsights, aiRecs, recStatusMap,
    scatterData, sparklineData, geoData,
    siteStats, keywordTrends,
    verdict, findings,
    contentAudit: contentAudit || null,
    contentRewrites: contentRewrites || null,
    aiEngineStatus: aiEngineStatus || null,
    aiForecasts: aiForecasts || null,
    aiSummary: aiResult?.analysis?.substring?.(0, 500) || null,
    impactData: { ...impactData, checkIns },
    kpiTrend,
    wowDeltas,
    actionEvents,
    geoOpportunities,
    // ── Newly surfaced data ──────────────────────────────────
    intentAnalysis: intentAnalysis || null,
    serpAnalysis: serpAnalysis || null,
    indexingResults: indexingResults || null,
    pageData: pageData || null,
    contentInsights: contentInsights || null,
    opportunities: opportunities || null,
    consolidatedData: consolidatedData || null,
    // ── New intelligence modules ────────────────────────────
    pageSpeed: pageSpeed || null,
    backlinks: backlinks || null,
    backlinkTrends: backlinkTrends || null,
    contentBriefs: contentBriefs || null,
    // ── Diagnostic engine outputs ───────────────────────────
    timeContext: timeContext || null,
    periodKPIs: periodKPIs || null,
    diagnosis: diagnosis || null,
    // ── Site Health composite ───────────────────────────────────
    siteHealth: siteHealth || null,
    // ── New Pulse card data ─────────────────────────────────────
    page1ZeroClickCount,
    nearMissCount,
    weeklyAggregates,
    siteTier
  });
}


// ═══════════════════════════════════════════════════════════════════
// HELPERS — COCKPIT-SPECIFIC
// ═══════════════════════════════════════════════════════════════════

/**
 * Extract "quick wins" — tasks that take <15 minutes and have clear, specific page-level actions.
 */
function extractQuickWins(insights, recStatusMap) {
  const wins = [];
  const seenTasks = new Set(); // Track unique tasks to avoid duplicates
  
  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    if (status === 'completed' || status === 'dismissed') continue;
    if (!insight.pageDetails?.length) continue;

    for (const pd of insight.pageDetails) {
      const time = pd.effortTime || '';
      const mins = parseInt(time) || 30;
      
      // Only include tasks that can be completed in under 15 minutes
      if (mins <= 15 && pd.url) {
        const task = (pd.whatToDo?.[0] || pd.problem || insight.title).substring(0, 80);
        
        // Filter out the non-qualifying quick wins based on the audit
        // Skip items that mention "1-2 hours" or "2-5 hours" in their description
        if (task.toLowerCase().includes('1-2 hours') || task.toLowerCase().includes('2-5 hours')) {
          continue;
        }
        
        // Skip duplicate tasks
        if (seenTasks.has(task)) {
          continue;
        }
        seenTasks.add(task);
        
        wins.push({
          insightId: insight.id,
          url: pd.url,
          path: pd.path || pd.url.replace(/^https?:\/\/[^/]+/, '') || '/',
          task: task,
          time: pd.effortTime || '5-10 min',
          severity: insight.severity
        });
      }
    }
  }
  // Limit to 3 quick wins instead of 6
  return wins.slice(0, 3);
}


/**
 * Extract action events from recommendation batches for sparkline overlays.
 * Returns array of { date, title, keywords[] } for completed/acted recommendations.
 */
function extractActionEvents(batches) {
  const events = [];
  for (const batch of (batches || [])) {
    for (const rec of (batch.recommendations || [])) {
      const date = rec.completedAt || rec.actionedAt || rec.actedAt;
      if (!date) continue;
      const keywords = rec.affectedKeywords || [];
      const pages = rec.affectedPages || [];
      if (keywords.length > 0 || pages.length > 0) {
        events.push({
          date: date.split('T')[0], // just the date part
          title: rec.title || 'Action taken',
          keywords: keywords.slice(0, 10),
          pages: pages.slice(0, 5),
          status: rec.status || 'acted'
        });
      }
    }
  }
  return events;
}
