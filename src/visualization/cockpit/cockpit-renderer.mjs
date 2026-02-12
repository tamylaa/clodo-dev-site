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
import { buildCockpitHTML } from './cockpit-html.mjs';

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
    contentBriefs = null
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
  const ranked = rankPriorities(allInsights, aiRecs, recStatusMap);
  const quickWins = extractQuickWins(allInsights, recStatusMap);

  // ── Health score ────────────────────────────────────────────────────
  const health = computeHealthScore(consolidatedData, kpiData, allInsights, contentInsights, pageSpeed);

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

  // ── Action event markers (for sparkline overlays) ───────────────
  const actionEvents = extractActionEvents(recommendationBatches);

  // ── Geo opportunity scoring ─────────────────────────────────────
  const geoOpportunities = computeGeoOpportunities(geoData);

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
    impactData: impactData || null,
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
    // ── New intelligence modules ────────────────────────────
    pageSpeed: pageSpeed || null,
    backlinks: backlinks || null,
    contentBriefs: contentBriefs || null
  });
}


// ═══════════════════════════════════════════════════════════════════
// PRIORITY RANKING ENGINE
// ═══════════════════════════════════════════════════════════════════

/**
 * Score and rank all insights + AI recommendations into a unified
 * priority list. Considers impact, effort, severity, and status.
 *
 * Returns: Array of { rank, type, id, title, why, severity, score,
 *   estimatedImpact, effort, pageCount, pageDetails, status, actions }
 */
function rankPriorities(insights, aiRecs, recStatusMap) {
  const scored = [];

  // Score computed insights
  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    if (status === 'completed' || status === 'dismissed') continue;

    const impact = estimateInsightImpact(insight);
    const effort = estimateInsightEffort(insight);
    const severityScore = { critical: 4, high: 3, medium: 2, low: 1 }[insight.severity] || 1;
    const statusBonus = status === 'generated' ? 1.0 : status === 'acted' ? 0.7 : 0.3;

    // Weighted score: impact (40%) + severity (30%) + inverse effort (20%) + freshness (10%)
    const effortInverse = effort === 'low' ? 3 : effort === 'medium' ? 2 : 1;
    const score = (impact * 0.4) + (severityScore * 0.3) + (effortInverse * 0.2) + (statusBonus * 0.1);

    scored.push({
      type: 'insight',
      id: insight.id,
      title: insight.title,
      why: insight.why,
      severity: insight.severity,
      score,
      estimatedImpact: impact,
      effort,
      effortTime: estimateEffortTime(insight),
      pageCount: insight.pageDetails?.length || 0,
      pageDetails: insight.pageDetails || [],
      status,
      actions: insight.actions || [],
      evidence: insight.evidence
    });
  }

  // Score AI recommendations
  for (const rec of aiRecs) {
    const status = recStatusMap.get(rec.id)?.status || 'generated';
    if (status === 'completed' || status === 'dismissed') continue;

    const severityScore = { critical: 4, high: 3, medium: 2, low: 1 }[rec.priority] || 2;
    const impact = rec.projectedImpact?.estimatedClickIncrease || (severityScore * 15);
    const effortScore = { low: 3, medium: 2, high: 1 }[rec.complexity] || 2;
    const statusBonus = status === 'generated' ? 1.0 : 0.7;
    const score = (Math.min(impact / 50, 4) * 0.4) + (severityScore * 0.3) + (effortScore * 0.2) + (statusBonus * 0.1);

    scored.push({
      type: 'ai',
      id: rec.id,
      title: rec.title,
      why: rec.explanation || rec.rationale,
      severity: rec.priority,
      score,
      estimatedImpact: impact,
      effort: rec.complexity || 'medium',
      effortTime: rec.timeToImplement || '30-60 min',
      pageCount: rec.affectedPages?.length || 0,
      pageDetails: (rec.affectedPages || []).map(url => ({
        url,
        path: url.replace(/^https?:\/\/[^/]+/, '') || '/',
        whatToDo: rec.specificChange ? [rec.specificChange] : [],
        problem: rec.title
      })),
      status,
      actions: rec.specificChange ? [rec.specificChange] : [],
      evidence: rec.currentMetrics ? JSON.stringify(rec.currentMetrics) : '',
      // ── User-journey & behavioral enrichment ──
      keywordIntent: rec.keywordIntent || null,
      category: rec.category || null,
      businessValueScore: rec.businessValueScore || null,
      expectedOutcome: rec.expected_outcome || null,
      implementationSteps: rec.implementation_steps || null,
      projectedImpact: rec.projectedImpact || null,
      affectedKeywords: rec.affectedKeywords || []
    });
  }

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  // Assign ranks
  return scored.map((item, i) => ({ ...item, rank: i + 1 }));
}


/**
 * Extract "quick wins" — tasks that take <15 minutes and have clear, specific page-level actions.
 */
function extractQuickWins(insights, recStatusMap) {
  const wins = [];
  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    if (status === 'completed' || status === 'dismissed') continue;
    if (!insight.pageDetails?.length) continue;

    for (const pd of insight.pageDetails) {
      const time = pd.effortTime || '';
      const mins = parseInt(time) || 30;
      if (mins <= 15 && pd.url) {
        wins.push({
          insightId: insight.id,
          url: pd.url,
          path: pd.path || pd.url.replace(/^https?:\/\/[^/]+/, '') || '/',
          task: (pd.whatToDo?.[0] || pd.problem || insight.title).substring(0, 80),
          time: pd.effortTime || '5-10 min',
          severity: insight.severity
        });
      }
    }
  }
  return wins.slice(0, 6);
}


// ═══════════════════════════════════════════════════════════════════
// HEALTH SCORE ENGINE
// ═══════════════════════════════════════════════════════════════════

/**
 * Compute a 0-100 health score from multiple signals.
 *
 * Scoring breakdown:
 *   CTR performance  (20 pts) — vs industry benchmarks
 *   Position quality (20 pts) — % of keywords on page 1
 *   Technical health  (20 pts) — issues found / pages audited
 *   Trend direction   (20 pts) — improving / stable / declining
 *   Core Web Vitals   (20 pts) — page speed & CWV pass rate
 */
function computeHealthScore(consolidatedData, kpiData, insights, contentInsights, pageSpeed) {
  let score = 50; // baseline
  const breakdown = [];

  const kpis = kpiData?.kpis || [];
  const avgCTR = kpis.find(k => k.label === 'Avg CTR')?.value || 0;
  const avgPos = kpis.find(k => k.label === 'Avg Position')?.value || 0;
  const totalClicks = kpis.find(k => k.label === 'Total Clicks')?.value || 0;
  const totalImp = kpis.find(k => k.label === 'Total Impressions')?.value || 0;

  // CTR scoring (20 pts)
  let ctrScore;
  if (avgCTR >= 5) ctrScore = 20;
  else if (avgCTR >= 3) ctrScore = 16;
  else if (avgCTR >= 1) ctrScore = 10;
  else if (totalClicks > 0) ctrScore = 6;
  else ctrScore = 2;
  breakdown.push({ label: 'CTR Performance', score: ctrScore, max: 20 });

  // Position scoring (20 pts)
  let posScore;
  if (avgPos <= 5) posScore = 20;
  else if (avgPos <= 10) posScore = 16;
  else if (avgPos <= 20) posScore = 10;
  else if (avgPos <= 50) posScore = 5;
  else posScore = 2;
  breakdown.push({ label: 'Search Positions', score: posScore, max: 20 });

  // Technical health (20 pts)
  const criticalInsights = insights.filter(i => i.severity === 'critical').length;
  const highInsights = insights.filter(i => i.severity === 'high').length;
  const techDeduction = Math.min(20, criticalInsights * 6 + highInsights * 3);
  const techScore = Math.max(0, 20 - techDeduction);
  breakdown.push({ label: 'Technical Health', score: techScore, max: 20 });

  // Trend direction (20 pts)
  const trendKpi = kpis.find(k => k.delta !== undefined);
  let trendScore;
  if (!trendKpi) trendScore = 10;
  else if (trendKpi.delta > 20) trendScore = 20;
  else if (trendKpi.delta > 0) trendScore = 15;
  else if (trendKpi.delta > -10) trendScore = 8;
  else trendScore = 3;
  breakdown.push({ label: 'Trend Direction', score: trendScore, max: 20 });

  // Core Web Vitals scoring (20 pts)
  let cwvScore;
  if (pageSpeed?.summary) {
    const avgPerf = pageSpeed.summary.avgPerformanceScore;
    if (avgPerf !== undefined) {
      if (avgPerf >= 90) cwvScore = 20;
      else if (avgPerf >= 70) cwvScore = 15;
      else if (avgPerf >= 50) cwvScore = 10;
      else if (avgPerf >= 30) cwvScore = 5;
      else cwvScore = 2;
    } else {
      cwvScore = 10; // no data — neutral
    }
  } else {
    cwvScore = 10; // no CWV data — neutral
  }
  breakdown.push({ label: 'Core Web Vitals', score: cwvScore, max: 20 });

  score = breakdown.reduce((s, b) => s + b.score, 0);

  const grade =
    score >= 80 ? 'A' :
    score >= 65 ? 'B' :
    score >= 50 ? 'C' :
    score >= 35 ? 'D' : 'F';

  const emoji =
    score >= 80 ? '🟢' :
    score >= 65 ? '🟡' :
    score >= 50 ? '🟠' : '🔴';

  const ringColor =
    score >= 80 ? 'var(--ring-good)' :
    score >= 65 ? 'var(--ring-ok)' :
    score >= 50 ? 'var(--ring-ok)' :
    score >= 35 ? 'var(--ring-warn)' : 'var(--ring-bad)';

  return { score, grade, emoji, breakdown, ringColor };
}


// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function extractKPIs(kpiData) {
  const kpis = kpiData?.kpis || [];
  return {
    clicks: kpis.find(k => k.label === 'Total Clicks')?.value || 0,
    impressions: kpis.find(k => k.label === 'Total Impressions')?.value || 0,
    ctr: kpis.find(k => k.label === 'Avg CTR')?.value || 0,
    position: kpis.find(k => k.label === 'Avg Position')?.value || 0,
    potential: kpis.find(k => k.label === 'Potential Clicks')?.value || 0,
    clicksDelta: kpis.find(k => k.label === 'Total Clicks')?.delta,
    ctrDelta: kpis.find(k => k.label === 'Avg CTR')?.delta,
    positionDelta: kpis.find(k => k.label === 'Avg Position')?.delta
  };
}

function computeProgress(insights, aiRecs, recStatusMap) {
  let total = 0, completed = 0, inProgress = 0, dismissed = 0;

  for (const insight of insights) {
    total++;
    const s = recStatusMap.get(insight.id)?.status;
    if (s === 'completed') completed++;
    else if (s === 'acted') inProgress++;
    else if (s === 'dismissed') dismissed++;
  }
  for (const rec of aiRecs) {
    total++;
    const s = recStatusMap.get(rec.id)?.status;
    if (s === 'completed') completed++;
    else if (s === 'acted') inProgress++;
    else if (s === 'dismissed') dismissed++;
  }

  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, inProgress, dismissed, remaining: total - completed - dismissed, pct };
}

function estimateInsightImpact(insight) {
  // Try to extract projected clicks from page details
  const totalProjected = (insight.pageDetails || []).reduce((s, pd) => s + (pd.projectedClicks || 0), 0);
  if (totalProjected > 0) return Math.min(4, totalProjected / 100);

  // Estimate from severity + page count
  const s = { critical: 3.5, high: 3, medium: 2, low: 1 }[insight.severity] || 2;
  const pages = insight.pageDetails?.length || 1;
  return Math.min(4, s + (pages > 5 ? 0.5 : 0));
}

function estimateInsightEffort(insight) {
  const details = insight.pageDetails || [];
  if (details.length === 0) return 'medium';
  const firstEffort = details[0]?.effort;
  if (firstEffort) return firstEffort;
  if (details.length <= 3) return 'low';
  if (details.length <= 8) return 'medium';
  return 'high';
}

function estimateEffortTime(insight) {
  const details = insight.pageDetails || [];
  if (details.length === 0) return '30-60 min';
  const firstTime = details[0]?.effortTime;
  if (!firstTime) return '30-60 min';
  const perPage = parseInt(firstTime) || 15;
  const totalMin = perPage * details.length;
  if (totalMin <= 60) return `${totalMin} min`;
  const hours = Math.round(totalMin / 60 * 10) / 10;
  return `~${hours} hrs`;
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


/**
 * Compute daily KPI aggregates for a trend chart.
 * Aggregates queryDateSeries by date into daily clicks/impressions/CTR.
 */
function computeKPITrend(consolidatedData) {
  const qds = consolidatedData?.gsc?.queryDateSeries || [];
  if (qds.length === 0) return { days: [], hasData: false };

  // Aggregate by date
  const byDate = new Map();
  for (const entry of qds) {
    if (!entry.date) continue;
    const existing = byDate.get(entry.date) || { date: entry.date, clicks: 0, impressions: 0 };
    existing.clicks += entry.clicks || 0;
    existing.impressions += entry.impressions || 0;
    byDate.set(entry.date, existing);
  }

  const days = [...byDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(d => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr: d.impressions > 0 ? ((d.clicks / d.impressions) * 100) : 0
    }));

  return { days, hasData: days.length > 0 };
}


/**
 * Compute geo-specific opportunities from geographic data.
 * Identifies countries with high impressions but low CTR — potential for localization.
 */
function computeGeoOpportunities(geoData) {
  const rows = geoData?.rows || [];
  if (rows.length < 2) return [];

  // Calculate average CTR across all countries
  const totalImpressions = rows.reduce((s, r) => s + (r.impressions || 0), 0);
  const totalClicks = rows.reduce((s, r) => s + (r.clicks || 0), 0);
  const avgCTR = totalImpressions > 0 ? totalClicks / totalImpressions : 0;

  // Find countries with significant impressions but below-average CTR
  return rows
    .filter(r => (r.impressions || 0) > 10 && (r.avgCTR || 0) < avgCTR * 0.7)
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .slice(0, 5)
    .map(r => ({
      country: r.country,
      clicks: r.clicks || 0,
      impressions: r.impressions || 0,
      ctr: r.avgCTR || 0,
      position: r.avgPosition || 0,
      avgCTR,
      gapPercent: avgCTR > 0 ? Math.round(((avgCTR - (r.avgCTR || 0)) / avgCTR) * 100) : 0,
      recommendation: generateGeoRecommendation(r, avgCTR)
    }));
}

function generateGeoRecommendation(row, avgCTR) {
  const ctr = row.avgCTR || 0;
  const pos = row.avgPosition || 0;
  const imp = row.impressions || 0;
  
  if (ctr === 0 && imp > 50) {
    return 'You appear in ' + imp + ' searches but get zero clicks. Your titles/descriptions likely don\'t resonate in this market. Consider localizing content.';
  }
  if (pos > 20) {
    return 'Average position ' + pos.toFixed(0) + ' means most users never see you. Focus on content relevance and authority for this market.';
  }
  if (ctr < avgCTR * 0.5) {
    return 'CTR is less than half your average. Consider translating meta descriptions or adding location-specific content to attract these users.';
  }
  return 'CTR is ' + Math.round(((avgCTR - ctr) / avgCTR) * 100) + '% below your site average. Localized content could capture more of these ' + imp + ' monthly impressions.';
}


/**
 * Compute week-over-week deltas from daily KPI trend data.
 * Compares the most recent 7 days vs the prior 7 days.
 */
function computeWoWDeltas(kpiTrend) {
  if (!kpiTrend?.hasData || !kpiTrend.days || kpiTrend.days.length < 8) {
    return null;
  }

  const days = kpiTrend.days;
  const len = days.length;
  const recentDays = days.slice(Math.max(0, len - 7));
  const priorDays = days.slice(Math.max(0, len - 14), Math.max(0, len - 7));

  if (priorDays.length === 0 || recentDays.length === 0) return null;

  const sum = (arr, key) => arr.reduce((s, d) => s + (d[key] || 0), 0);
  const avg = (arr, key) => arr.length > 0 ? sum(arr, key) / arr.length : 0;

  const recentClicks = sum(recentDays, 'clicks');
  const priorClicks = sum(priorDays, 'clicks');
  const recentImpressions = sum(recentDays, 'impressions');
  const priorImpressions = sum(priorDays, 'impressions');
  const recentCTR = avg(recentDays, 'ctr');
  const priorCTR = avg(priorDays, 'ctr');

  const pctChange = (current, previous) => {
    if (previous === 0) return current > 0 ? null : 0; // null = "new" (no prior baseline)
    return ((current - previous) / previous) * 100;
  };

  return {
    clicks: { current: recentClicks, previous: priorClicks, delta: pctChange(recentClicks, priorClicks) },
    impressions: { current: recentImpressions, previous: priorImpressions, delta: pctChange(recentImpressions, priorImpressions) },
    ctr: { current: recentCTR, previous: priorCTR, delta: pctChange(recentCTR, priorCTR) },
    periodLabel: `${recentDays[0]?.date || ''} — ${recentDays[recentDays.length - 1]?.date || ''}`
  };
}
