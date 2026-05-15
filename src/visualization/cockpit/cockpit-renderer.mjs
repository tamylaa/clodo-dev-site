/**
 * Visibility Engine — Renderer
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
  formatKPICards,
} from '../shared/data-formatter.mjs';

import { mergeContentWithPerformance } from '../../extractors/content-analyzer.mjs';
import { computeDataDrivenInsights } from '../shared/insight-engine.mjs';
import { buildCockpitHTML, streamCockpitHTML } from './cockpit-html-refactored.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../../config/app-brand.mjs';
// i18n: identity fallback — module exists but has <5% adoption; no strings are actually translated yet
const defaultT = (key) => key;

// Domain-specific computation modules
import { rankPriorities } from './utils/ranking-engine.mjs';
import { computeHealthScore } from './utils/health-scorer.mjs';
import { computeSiteHealth } from './utils/site-health-scorer.mjs';
import {
  extractKPIs,
  computeProgress,
  computeKPITrend,
} from './utils/kpi-calculator.mjs';
import { computeGeoOpportunities } from './utils/geo-analyzer.mjs';
import { buildTimeContext, computePeriodKPIs } from './utils/time-context.mjs';
import { diagnose, extractDiagnosticSignals } from '../../analysis/diagnostic-engine.mjs';
import { evaluateAeoReadiness } from '../../analysis/aeo-readiness.mjs';
import { buildMentionCitationTelemetry } from '../../insights/mention-citation-telemetry.mjs';
import { assignTier, computeWeeklyAggregates } from './utils/milestone-tiers.mjs';
import { buildSessionState } from './utils/session-state.mjs';
import { resolveOperatingModeContext } from '../../config/visibility-modes.mjs';
import {
  ensureCanonicalPayload,
  buildPayloadMeta,
} from './utils/payload-contracts.mjs';
import { getRenderTelemetry, BOUNDARY_STAGE } from './utils/render-telemetry.mjs';

function createCspNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function buildCockpitNonceCsp(nonce) {
  return [
    "default-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://oauth2.googleapis.com https://www.googleapis.com https://www.googleapis.com/oauth2/v2/userinfo",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

// Impact tracking: check-ins are pre-generated server-side in user-cockpit.mjs
// where KV bindings are available. No import needed here.

// ═══════════════════════════════════════════════════════════════════
// AI FORECAST NORMALIZATION
// ═══════════════════════════════════════════════════════════════════

const LOWER_IS_BETTER = new Set(['position']);
const RATIO_METRICS = new Set(['ctr']);
const METRIC_LABELS = {
  impressions: 'Impressions',
  clicks: 'Clicks',
  ctr: 'CTR',
  position: 'Avg Position',
  traffic: 'Traffic',
};

/**
 * Normalize AI forecasts into the array format the SSR templates expect.
 *
 * The AI engine stores forecasts as `{ forecast: { forecasts: { impressions: { current, forecastMid, … } } } }`
 * but the templates need `{ predictions: [{ metric, currentValue, predictedValue, … }] }`.
 *
 * Falls back to statistical predictions from the trend analysis module
 * (same format as `normalizePredictions` in api-routes.mjs).
 */
function normalizeAIForecasts(raw, statisticalPredictions) {
  if (!raw) {
    return null;
  }

  // Already has predictions array — return as-is
  if (Array.isArray(raw.predictions) && raw.predictions.length) {
    return raw;
  }

  // Try AI engine format: forecast.forecasts (object keyed by metric)
  const aiForecasts = raw.forecast?.forecasts;
  if (aiForecasts && typeof aiForecasts === 'object') {
    const predictions = [];
    for (const [metric, f] of Object.entries(aiForecasts)) {
      if (!f || typeof f !== 'object') {
        continue;
      }
      const isRatio = RATIO_METRICS.has(metric);
      const invert = LOWER_IS_BETTER.has(metric);

      let currentValue = f.current ?? 0;
      let predictedValue = f.forecastMid ?? currentValue;
      let displaySuffix = '';

      if (isRatio) {
        currentValue = Number((currentValue * 100).toFixed(2));
        predictedValue = Number((predictedValue * 100).toFixed(2));
        displaySuffix = '%';
      } else if (invert) {
        currentValue = Number(currentValue.toFixed(1));
        predictedValue = Number(predictedValue.toFixed(1));
      } else {
        currentValue = Math.round(currentValue);
        predictedValue = Math.round(predictedValue);
      }

      const changePercent =
        currentValue > 0
          ? ((predictedValue - currentValue) / currentValue) * 100
          : predictedValue > 0
            ? 100
            : 0;

      predictions.push({
        metric: METRIC_LABELS[metric] || metric.charAt(0).toUpperCase() + metric.slice(1),
        keyword: metric,
        currentValue,
        predictedValue,
        changePercent,
        displaySuffix,
        invertSentiment: invert,
        confidence: f.confidence ?? 0,
        reasoning: f.reasoning || `${f.trend || 'stable'} trend`,
      });
    }
    if (predictions.length) {
      return { ...raw, predictions };
    }
  }

  // Fallback: statistical predictions (per-metric forecast arrays)
  if (
    statisticalPredictions &&
    typeof statisticalPredictions === 'object' &&
    !Array.isArray(statisticalPredictions)
  ) {
    const predictions = [];
    for (const [metric, data] of Object.entries(statisticalPredictions)) {
      if (!data || typeof data !== 'object') {
        continue;
      }
      const forecast = data.forecast || [];
      if (forecast.length === 0) {
        continue;
      }
      const first = forecast[0];
      const last = forecast[forecast.length - 1];
      const isRatio = RATIO_METRICS.has(metric);
      const invert = LOWER_IS_BETTER.has(metric);

      let currentValue = first.value ?? 0;
      let predictedValue = last.value ?? 0;
      let displaySuffix = '';

      if (isRatio) {
        currentValue = Number((currentValue * 100).toFixed(2));
        predictedValue = Number((predictedValue * 100).toFixed(2));
        displaySuffix = '%';
      } else if (invert) {
        currentValue = Number(currentValue.toFixed(1));
        predictedValue = Number(predictedValue.toFixed(1));
      } else {
        currentValue = Math.round(currentValue);
        predictedValue = Math.round(predictedValue);
      }

      const changePercent =
        currentValue > 0
          ? ((predictedValue - currentValue) / currentValue) * 100
          : predictedValue > 0
            ? 100
            : 0;

      predictions.push({
        metric: METRIC_LABELS[metric] || metric.charAt(0).toUpperCase() + metric.slice(1),
        keyword: metric,
        currentValue,
        predictedValue,
        changePercent,
        displaySuffix,
        invertSentiment: invert,
        confidence: data.confidence || 0,
        reasoning: `${data.trendStrength || 'stable'} trend over analysis period`,
      });
    }
    if (predictions.length) {
      return { ...(raw || {}), predictions };
    }
  }

  return raw;
}

/**
 * Synthesize an AI Briefing from ranked insights + diagnosis when AI narrative fields
 * (situation, theOneThing, etc.) aren't populated by the AI engine.
 * This ensures the AI Briefing section always renders when insights exist.
 */
function _synthesizeBriefingFromInsights(ranked, diagnosis, allInsights, periodKPIs) {
  if ((!ranked || ranked.length === 0) && (!allInsights || allInsights.length === 0)) {
    return null;
  }

  // Build situation from diagnosis or insight summary
  let situation = '';
  if (diagnosis?.headlineText) {
    situation = diagnosis.headlineText;
  } else if (diagnosis?.diagnosisText) {
    situation = diagnosis.diagnosisText;
  } else if (periodKPIs) {
    const clicksTrend =
      periodKPIs.clicksDelta > 0 ? 'up' : periodKPIs.clicksDelta < 0 ? 'down' : 'stable';
    situation = `Your organic traffic is ${clicksTrend}. ${allInsights.length} opportunities identified across ${new Set(allInsights.map((i) => i.type)).size} categories.`;
  }

  // The One Thing = top ranked priority's suggested action
  let theOneThing = '';
  if (ranked.length > 0) {
    const top = ranked[0];
    theOneThing = top.suggestedAction || top.description || top.title || '';
  }

  // Risks = critical/high severity insights
  const risks = allInsights
    .filter((i) => i.severity === 'critical' || i.severity === 'high')
    .slice(0, 3)
    .map((i) => i.title || i.description);

  // Change since last (use diagnosis diff if available)
  let changeSinceLast = diagnosis?.changeSummary || null;
  if (!changeSinceLast && periodKPIs) {
    const imp = periodKPIs.impressionsDelta;
    const clk = periodKPIs.clicksDelta;
    const pos = periodKPIs.positionDelta;
    const bits = [];
    if (typeof imp === 'number' && Math.abs(imp) >= 3) {
      bits.push(`impressions ${imp > 0 ? 'up' : 'down'} ${Math.abs(Math.round(imp))}%`);
    }
    if (typeof clk === 'number' && Math.abs(clk) >= 3) {
      bits.push(`clicks ${clk > 0 ? 'up' : 'down'} ${Math.abs(Math.round(clk))}%`);
    }
    if (typeof pos === 'number' && Math.abs(pos) >= 3) {
      bits.push(`visibility ${pos < 0 ? 'improved' : 'slipped'} ${Math.abs(Math.round(pos))}%`);
    }
    if (bits.length) {
      changeSinceLast = `Since last period: ${bits.join(', ')}.`;
    }
  }

  if (!situation && !theOneThing) {
    return null;
  }

  return {
    situation,
    theOneThing,
    overallOutlook: situation,
    risks: risks.length > 0 ? risks : null,
    changeSinceLast,
    synthesized: true,
  };
}

function _deriveBriefingFromTopRecommendation(ranked) {
  const top = Array.isArray(ranked) && ranked.length > 0 ? ranked[0] : null;
  if (!top) {
    return null;
  }
  const theOneThing = top.suggestedAction || top.description || top.title || '';
  if (!theOneThing) {
    return null;
  }
  return {
    theOneThing,
    taskLink: {
      text: 'Start top priority',
      priorityId: top.id || null,
    },
  };
}

function _rendererHasHealthyGscDiagnostics(consolidatedData) {
  const gscMeta = consolidatedData?.metadata?.gscMeta || {};
  const successCount = Number(gscMeta.successCount || 0);
  const allDimensionsFailed = gscMeta.allDimensionsFailed === true;
  const totalImpressions = Number(consolidatedData?.summary?.totalImpressions || 0);
  const queryCount = Number(consolidatedData?.metadata?.dimensions?.queries || 0);
  return (successCount > 0 && !allDimensionsFailed) || totalImpressions > 0 || queryCount > 0;
}

function _rendererIsContradictoryGscRecommendation(rec) {
  if (!rec || typeof rec !== 'object') {
    return false;
  }
  const text = [rec.title, rec.why, rec.description, rec.suggestedAction]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const setupSignals =
    /(verify|connect|configure|setup|set up|reconnect).{0,40}(google search console|gsc)/.test(text) ||
    /(google search console|gsc).{0,40}(not configured|not connected|setup|set up|verify)/.test(text);
  const zeroSignals =
    /(zero|no)\s+(metrics?|data|queries|impressions|clicks)/.test(text) ||
    /(missing|insufficient)\s+search\s+data/.test(text);
  return setupSignals || zeroSignals;
}

function _sanitizeRendererAiRecommendations(recommendations, consolidatedData) {
  if (!Array.isArray(recommendations) || recommendations.length === 0) {
    return [];
  }
  if (!_rendererHasHealthyGscDiagnostics(consolidatedData)) {
    return recommendations;
  }
  return recommendations.filter((rec) => !_rendererIsContradictoryGscRecommendation(rec));
}

// ═══════════════════════════════════════════════════════════════════
// MAIN RENDER
// ═══════════════════════════════════════════════════════════════════

/**
 * Compute all derived cockpit data (insight engine pipeline).
 * This is the CPU-intensive part — everything except HTML generation.
 * Returns a plain object suitable for JSON serialization and KV caching.
 */
export function computeCockpitData(analyticsData = {}) {
  const boundaryTelemetry = getRenderTelemetry(analyticsData);
  boundaryTelemetry?.recordStage(BOUNDARY_STAGE.COMPUTE, {
    hasPrecomputedInputs: false,
    hasConsolidatedData: Boolean(analyticsData?.consolidatedData),
  });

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
    loopProof = null,
    recommendationOutcomes = null,
    predictions = null,
    pageSpeed = null,
    backlinks = null,
    contentBriefs = null,
    backlinkTrends = null,
    weeklyMissionState = null,
    shareMetadata = null,
    insightsEngine = null,
    linkProspects = null,
    ownershipTrendline = null,
    outboundStats = null,
    governanceSlo = null,
    agentQueue = [],
    agentLedger = [],
    agentCumulativeImpact = null,
    automationPolicy = null,
    cockpitLazyViewsEnabled = false,
    branding: topBranding = {},
    tenantInfo: topTenantInfo = {},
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
    } catch (err) {
      console.warn('[cockpit] Content merge failed, showing empty state:', err?.message || err);
    }
  }

  // ── Compute data-driven insights (same engine as dashboard) ─────────
  const extras = { intentAnalysis, serpAnalysis, indexingResults, anomalyResults };
  const computedResult = computeDataDrivenInsights(
    scatterData,
    pageData,
    sparklineData,
    geoData,
    kpiData,
    consolidatedData,
    contentInsights,
    extras
  );

  // ── Build recommendation status lookup ──────────────────────────────
  const recStatusMap = new Map();
  for (const batch of recommendationBatches) {
    for (const rec of batch.recommendations || []) {
      if (rec.id) {
        recStatusMap.set(rec.id, rec);
      }
    }
  }

  // ── Executive summary (verdict + findings from insight engine) ──────
  const verdict = computedResult?.verdict || null;
  const findings = computedResult?.findings || [];

  // ── Rank priorities ─────────────────────────────────────────────────
  const allInsights = computedResult?.insights || [];
  const aiRecs = _sanitizeRendererAiRecommendations(
    aiResult?.recommendations || [],
    consolidatedData
  );
  const operatingMode = resolveOperatingModeContext({ appState: analyticsData?.appState || null });
  const ranked = rankPriorities(
    allInsights,
    aiRecs,
    recStatusMap,
    {
      totalImpressions: consolidatedData?.summary?.totalImpressions || 0,
      totalClicks: consolidatedData?.summary?.totalClicks || 0,
    },
    analyticsData?.outcomeScores || {},
    operatingMode
  );
  const quickWins = extractQuickWins(allInsights, recStatusMap);

  // ── Health score ────────────────────────────────────────────────────
  const health = computeHealthScore(
    consolidatedData,
    kpiData,
    allInsights,
    contentInsights,
    pageSpeed
  );

  // ── Site Health composite score (CWV + technical + server) ─────────
  const siteHealth = computeSiteHealth({
    cwvScore: pageSpeed?.summary?.avgPerformanceScore ?? null,
    criticalIssues: allInsights.filter((i) => i.severity === 'critical').length,
    highIssues: allInsights.filter((i) => i.severity === 'high').length,
    mediumIssues: allInsights.filter((i) => i.severity === 'medium').length,
    cacheHitRate: consolidatedData?.summary?.cfCacheHitRate ?? null,
  });

  // ── KPI summary ─────────────────────────────────────────────────────
  const kpis = extractKPIs(kpiData);

  // ── Progress tracking ───────────────────────────────────────────────
  const progress = computeProgress(allInsights, aiRecs, recStatusMap);

  // ── Metadata ────────────────────────────────────────────────────────
  const summary = consolidatedData?.summary || {};
  const dimensions = consolidatedData?.metadata?.dimensions || {};

  // Derive site domain from page URLs, or use tenant branding
  // branding & tenantInfo live at the top level of analyticsData (via contract),
  // NOT inside consolidatedData.
  const branding = topBranding || {};
  const tenantInfo = topTenantInfo || {};
  const firstPage = consolidatedData?.gsc?.pages?.[0]?.page || '';
  const siteUrl = firstPage ? new URL(firstPage).origin : '';
  const siteDomain =
    tenantInfo.displayName ||
    tenantInfo.domain ||
    (siteUrl ? new URL(siteUrl).hostname : 'your site');
  const productName = branding.productName || PLATFORM_DEFAULTS.productName;
  const availableProperties = Array.isArray(tenantInfo.availableProperties)
    ? tenantInfo.availableProperties
      .map((property) => {
        if (!property) {
          return null;
        }
        const rawSiteUrl =
          typeof property === 'string'
            ? property
            : typeof property.siteUrl === 'string'
              ? property.siteUrl
              : '';
        if (!rawSiteUrl) {
          return null;
        }
        const domain =
          typeof property === 'object' && typeof property.domain === 'string' && property.domain
            ? property.domain
            : rawSiteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
        return {
          siteUrl: rawSiteUrl,
          domain,
        };
      })
      .filter(Boolean)
    : [];

  const meta = {
    timestamp: (() => {
      const raw = consolidatedData?.metadata?.extractedAt || consolidatedData?.cachedAt;
      if (!raw) {
        return null;
      }
      const d = new Date(raw);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    })(),
    gscEndDate: consolidatedData?.metadata?.gscEndDate || null,
    dataLagDays: consolidatedData?.metadata?.dataLagDays ?? null,
    dateRange: consolidatedData?.metadata?.dateRange || null,
    sourceCount: consolidatedData?.metadata?.sourceCount || 0,
    gscMeta: consolidatedData?.gsc?._meta || consolidatedData?.gscData?._meta || null,
    totalInsights: allInsights.length + aiRecs.length,
    siteDomain,
    siteUrl,
    activePropertyDomain: tenantInfo.selectedPropertyDomain || null,
    activePropertySiteUrl: tenantInfo.selectedPropertySiteUrl || null,
    availableProperties,
    operatingMode: operatingMode.mode,
    operatingModeLabel: operatingMode.label,
    operatingModeRationale: operatingMode.rationale,
    operatingModeSource: operatingMode.source,
    productName,
    branding,
    dimensions: {
      queries: (dimensions.gscQueries || 0) + (dimensions.bingQueries || 0),
      pages: dimensions.gscPages || 0,
      countries: dimensions.cfCountries || 0,
    },
    cockpitLazyViewsEnabled: Boolean(cockpitLazyViewsEnabled),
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
    cfCacheHitRate: summary.cfCacheHitRate || 0,
    // ── Enhanced Cloudflare analytics ──────────────────────────────
    cfBotTraffic: summary.cfBotTraffic || null,
    cfStatusCodes: summary.cfStatusCodes || null,
    cfReferrers: summary.cfReferrers || null,
    cfContentTypes: summary.cfContentTypes || null,
    trafficSources: summary.trafficSources || null,
    // ── Platform adapter analytics ───────────────────────────────
    firebase: summary.firebase || null,
    vercel: summary.vercel || null,
    netlify: summary.netlify || null,
    connectedPlatforms: consolidatedData?.metadata?.connectedPlatforms || [],
    // ── Unified traffic metrics (GSC-optional) ──────────────────
    totalVisitors: summary.totalVisitors || 0,
    totalPageviews: summary.totalPageviews || 0,
    primaryTrafficSource: summary.primaryTrafficSource || 'none',
  };

  // ── Keyword trend summary ────────────────────────────────────────────
  const sparklines = sparklineData?.sparklines || [];
  const improving = sparklines.filter((s) => s.direction === 'improving').length;
  const declining = sparklines.filter((s) => s.direction === 'declining').length;
  const stable = sparklines.length - improving - declining;
  const keywordTrends = { total: sparklines.length, improving, declining, stable };

  // ── AI Engine forecasts (from predictions or trend analysis) ────
  let aiForecasts = normalizeAIForecasts(
    predictions?.aiForecasts || trends?.aiForecasts || null,
    predictions?.predictions
  );

  // ── Site-wide KPI trend (daily aggregates for chart) ─────────────
  const kpiTrend = computeKPITrend(consolidatedData);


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
    consolidatedData,
  });
  const diagnosis = diagnose(diagnosticSignals);

  const mentionCitationTelemetry = buildMentionCitationTelemetry({
    consolidatedData,
    ownershipTrendline,
    siteDomain,
    productName,
  });

  // ── AEO readiness scorecard (10 weighted dimensions) ─────────────
  const aeoReadiness = evaluateAeoReadiness({
    consolidatedData,
    diagnosis,
    intentAnalysis,
    ownershipTrendline,
    siteStats,
    meta,
    kpiTrend,
    contentAudit,
    pageSpeed,
    discoverySignals: analyticsData?.discoverySignals || null,
    mentionCitationTelemetry,
    payloadMeta: analyticsData?.payloadMeta || null,
    aiResultMeta: aiResult
      ? {
        source: aiResult.source || null,
        model: aiResult.model || null,
      }
      : null,
    allInsights,
    ranked,
  });

  // ── Synthesize AI Briefing from insights + diagnosis when AI narrative isn't available ──
  if (!aiForecasts?.situation && !aiForecasts?.theOneThing) {
    const briefing = _synthesizeBriefingFromInsights(ranked, diagnosis, allInsights, periodKPIs);
    if (briefing) {
      aiForecasts = { ...(aiForecasts || {}), ...briefing };
    }
  }

  // Keep AI briefing actions aligned with the same ranked payload that powers Site Health.
  const rankedBriefing = _deriveBriefingFromTopRecommendation(ranked);
  if (rankedBriefing) {
    aiForecasts = {
      ...(aiForecasts || {}),
      ...rankedBriefing,
    };
  }

  // ── Action event markers (for sparkline overlays) ───────────────
  const actionEvents = extractActionEvents(recommendationBatches);

  // ── Use pre-generated check-ins from upstream (server-side) ─────
  // Check-ins are generated via generateCheckIns(env) in user-cockpit.mjs
  // where KV bindings are available. They arrive as impactData.checkIns.
  let checkIns = [];
  if (impactData?.checkIns?.length) {
    checkIns = impactData.checkIns;
  } else if (Array.isArray(impactData?.measurements) && impactData.measurements.length) {
    // Fallback: if upstream didn't attach check-ins but measurements exist,
    // convert measurement records to minimal check-in format for display.
    checkIns = impactData.measurements
      .filter((m) => m.attribution && m.completedAt)
      .slice(0, 5)
      .map((m) => ({
        id: `${m.recommendationId || 'unknown'}-${m.daysAfter || 0}`,
        title: m.title || 'Impact check',
        daysAfter: m.daysAfter || 0,
        verdict: m.attribution?.success ? 'positive' : 'neutral',
        recommendation: m.attribution?.recommendation || null,
      }));
  }

  // ── Geo opportunity scoring ─────────────────────────────────────
  const geoOpportunities = computeGeoOpportunities(geoData);

  // ── Page-1 zero-click keywords (for Unconverted Rankings card) ──
  const scatterPoints = scatterData?.points || scatterData || [];
  const page1ZeroClicks = Array.isArray(scatterPoints)
    ? scatterPoints.filter((p) => p.y <= 10 && p.clicks === 0)
    : [];
  const page1ZeroClickCount = page1ZeroClicks.length;

  // ── Weekly aggregates for KPI sparklines ────────────────────────
  const weeklyAggregates = computeWeeklyAggregates(kpiTrend, 8);

  // ── Previous-period page-1 zero-click count (from weekly aggregates) ──
  // Derive from comparison period: look at the second-most-recent weekly aggregate's CTR
  // Since exact keyword-level comparison data isn't available per-period,
  // estimate previous count from the ratio of CTR change
  const page1ZeroClickCountPrev = _estimatePrevZeroClickCount(
    page1ZeroClickCount,
    weeklyAggregates
  );

  // ── Near-miss keywords (position 4–10 for Untapped Potential) ───
  const nearMissKeywords = Array.isArray(scatterPoints)
    ? scatterPoints.filter((p) => p.y >= 4 && p.y <= 10)
    : [];
  const nearMissCount = nearMissKeywords.length;

  // ── Potential delta (current vs comparison period) ──────────────
  const potentialDelta = _computePotentialDelta(periodKPIs);

  // ── Site performance tier (for milestone computation) ───────────
  const siteTier = assignTier(periodKPIs?.impressions || kpis.impressions || 0);

  // ── Session state (returning-user detection + impact measurement) ──
  const sessionState = buildSessionState({
    weeklyMissionState,
    impactData,
    periodKPIs,
    recommendationBatches,
  });

  // ── Convert recStatusMap to entries for serialization ──────────
  const recStatusEntries = Array.from(recStatusMap.entries());

  const computed = {
    health,
    kpis,
    ranked,
    quickWins,
    progress,
    meta,
    allInsights,
    aiRecs,
    recStatusEntries,
    scatterData,
    sparklineData,
    geoData,
    siteStats,
    keywordTrends,
    verdict,
    findings,
    contentAudit: contentAudit || null,
    contentRewrites: contentRewrites || null,
    aiEngineStatus: aiEngineStatus || null,
    aiForecasts: aiForecasts || null,
    aiSummary:
      aiResult?.summary ||
      aiResult?.normalized?.summary ||
      aiResult?.analysis?.substring?.(0, 500) ||
      aiResult?.response?.substring?.(0, 500) ||
      null,
    aiResultMeta: aiResult
      ? {
        generatedAt: aiResult.timestamp || null,
        source: aiResult.source || 'platform',
        model: aiResult.model || null,
        payloadVersion: aiResult.payloadVersion || null,
        stale: Boolean(aiResult.stale),
        hasRawResponse: Boolean(aiResult.rawResponse),
        hasNormalized: Boolean(aiResult.normalized),
      }
      : null,
    impactData: { ...impactData, checkIns },
    loopProof: loopProof || null,
    recommendationOutcomes: recommendationOutcomes || loopProof?.outcome?.recommendationOutcomes || null,
    kpiTrend,
    actionEvents,
    geoOpportunities,
    intentAnalysis: intentAnalysis || null,
    serpAnalysis: serpAnalysis || null,
    indexingResults: indexingResults || null,
    pageData: pageData || null,
    contentInsights: contentInsights || null,
    opportunities: opportunities || null,
    consolidatedData: consolidatedData || null,
    pageSpeed: pageSpeed || null,
    backlinks: backlinks || null,
    backlinkTrends: backlinkTrends || null,
    contentBriefs: contentBriefs || null,
    timeContext: timeContext || null,
    periodKPIs: periodKPIs || null,
    diagnosis: diagnosis || null,
    aeoReadiness: aeoReadiness || null,
    discoverySignals: analyticsData?.discoverySignals || null,
    mentionCitationTelemetry: mentionCitationTelemetry || null,
    anomalyResults: anomalyResults || null,
    siteHealth: siteHealth || null,
    page1ZeroClickCount,
    page1ZeroClickCountPrev,
    nearMissCount,
    potentialDelta,
    weeklyAggregates,
    siteTier,
    weeklyMissionState,
    shareMetadata: shareMetadata || null,
    sessionState,
    insightsEngine: insightsEngine || null,
    linkProspects: linkProspects || null,
    ownershipTrendline: ownershipTrendline || null,
    outboundStats: outboundStats || null,
    governanceSlo: governanceSlo || null,
    distributionSurfaceRegistry: Array.isArray(analyticsData?.distributionSurfaceRegistry)
      ? analyticsData.distributionSurfaceRegistry
      : [],
    agentQueue: agentQueue || [],
    agentLedger: agentLedger || [],
    agentCumulativeImpact: agentCumulativeImpact || null,
    automationPolicy: automationPolicy || null,
    // Pass through appState if the caller attached it to analyticsData
    appState: analyticsData?.appState || null,
  };

  const { payload, missingByFamily } = ensureCanonicalPayload(computed);
  payload.payloadMeta = buildPayloadMeta(payload, missingByFamily);
  return payload;
}

/**
 * Render cockpit HTML from analytics data.
 * Runs the full pipeline: computeCockpitData → buildCockpitHTML.
 * Optionally accepts precomputed data to skip the insight engine.
 */
export function renderCockpit(analyticsData = {}, precomputed = null) {
  const boundaryTelemetry = getRenderTelemetry(analyticsData);
  boundaryTelemetry?.recordStage(BOUNDARY_STAGE.RENDER, {
    precomputed: Boolean(precomputed),
  });

  const computed = applyRuntimeRenderOverrides(
    precomputed || computeCockpitData(analyticsData),
    analyticsData
  );

  // Reconstruct Map from serialized entries
  const recStatusMap = new Map(computed.recStatusEntries || []);

  return buildCockpitHTML({
    ...computed,
    recStatusMap,
    // Auth & injection context (from original analyticsData, not precomputed)
    authContext: (analyticsData || {}).authContext || null,
    injections: (analyticsData || {}).injections || {},
    // i18n translator (defaults to English; callers can override via analyticsData.t)
    t: (analyticsData || {}).t || defaultT,
  });
}

/**
 * Streaming variant of renderCockpit — returns a streaming Response.
 *
 * Key optimisation: the <head> chunk (with critical CSS + resource hints)
 * flushes to the browser **before** computeCockpitData runs.  This lets the
 * browser start fetching CSS/JS while the server is still number-crunching.
 *
 * @param {object} analyticsData
 * @param {object|null} [precomputed]
 * @param {object} [options]
 * @param {number} [options.status=200]
 * @param {Record<string, string>} [options.headers]
 * @returns {Response} Streaming HTML response
 */
export function streamRenderCockpit(analyticsData = {}, precomputed = null, options = {}) {
  const boundaryTelemetry = getRenderTelemetry(analyticsData);
  boundaryTelemetry?.recordStage(BOUNDARY_STAGE.STREAM, {
    precomputed: Boolean(precomputed),
    hasOptions: Boolean(options && Object.keys(options).length),
  });
  const shouldEnforceNonceCsp = options.enableNonceCsp === true;
  const cspNonce = shouldEnforceNonceCsp ? createCspNonce() : null;
  const mergedHeaders = { ...(options.headers || {}) };

  if (shouldEnforceNonceCsp && !mergedHeaders['Content-Security-Policy']) {
    mergedHeaders['Content-Security-Policy'] = buildCockpitNonceCsp(cspNonce);
  }

  // Lightweight metadata extracted WITHOUT running the heavy compute pipeline.
  // streamCockpitHTML uses these for the <head> chunk that flushes immediately.
  const earlyMeta = {
    meta: analyticsData.meta || precomputed?.meta || {},
    authContext: (analyticsData || {}).authContext || null,
    injections: (analyticsData || {}).injections || {},
    aiEngineStatus: analyticsData.aiEngineStatus || precomputed?.aiEngineStatus || {},
    cspNonce,
  };

  // Deferred compute — only called AFTER <head> is already on the wire
  const computeFn = () => {
    const computed = applyRuntimeRenderOverrides(
      precomputed || computeCockpitData(analyticsData),
      analyticsData
    );
    const recStatusMap = new Map(computed.recStatusEntries || []);
    return {
      ...computed,
      recStatusMap,
      cspNonce,
      authContext: earlyMeta.authContext,
      injections: earlyMeta.injections,
      t: (analyticsData || {}).t || defaultT,
    };
  };

  return streamCockpitHTML(earlyMeta, computeFn, {
    ...options,
    headers: mergedHeaders,
    cspNonce,
  });
}

function applyRuntimeRenderOverrides(computed = {}, analyticsData = {}) {
  if (!computed || typeof computed !== 'object') {
    return computed;
  }

  // Keep request-scoped lazy mode authoritative even when using precomputed payloads.
  if (Object.prototype.hasOwnProperty.call(analyticsData || {}, 'cockpitLazyViewsEnabled')) {
    return {
      ...computed,
      meta: {
        ...(computed.meta || {}),
        cockpitLazyViewsEnabled: Boolean(analyticsData.cockpitLazyViewsEnabled),
      },
    };
  }

  return computed;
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
    if (
      status === 'completed' ||
      status === 'verified' ||
      status === 'dismissed' ||
      status === 'expired'
    ) {
      continue;
    }
    if (!insight.pageDetails?.length) {
      continue;
    }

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
          time: pd.effortTime || insight.effortTime || '5-10 min',
          severity: insight.severity,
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
  for (const batch of batches || []) {
    for (const rec of batch.recommendations || []) {
      const date = rec.completedAt || rec.actionedAt || rec.actedAt;
      if (!date) {
        continue;
      }
      const keywords = rec.affectedKeywords || [];
      const pages = rec.affectedPages || [];
      if (keywords.length > 0 || pages.length > 0) {
        events.push({
          date: date.split('T')[0], // just the date part
          title: rec.title || 'Action taken',
          keywords: keywords.slice(0, 10),
          pages: pages.slice(0, 5),
          status: rec.status || 'acted',
        });
      }
    }
  }
  return events;
}

/**
 * Estimate the previous period's zero-click keyword count.
 * Uses weekly aggregates to approximate: if CTR changed between weeks,
 * scale the count proportionally. Falls back to null if insufficient data.
 */
function _estimatePrevZeroClickCount(currentCount, weeklyAggregates) {
  if (!weeklyAggregates || weeklyAggregates.length < 2) {
    return null;
  }
  const recent = weeklyAggregates[weeklyAggregates.length - 1];
  const prev = weeklyAggregates[weeklyAggregates.length - 2];
  // Use impression ratio to scale — more impressions with same CTR ≈ more zero-click opportunity
  if (!recent || !prev || !recent.impressions) {
    return null;
  }
  const ratio = prev.impressions > 0 ? recent.impressions / prev.impressions : 1;
  const ctrChange = (recent.ctr || 0) - (prev.ctr || 0);
  // If CTR improved, estimate fewer zero-click keywords in previous period (more)
  // If CTR worsened, estimate more zero-click keywords in previous period (fewer)
  const adjustment = ctrChange > 0 ? 0.9 : ctrChange < 0 ? 1.1 : 1;
  return Math.round(currentCount * ratio * adjustment);
}

/**
 * Compute the delta in untapped potential between current and comparison periods.
 * Returns the absolute difference (not percentage).
 */
function _computePotentialDelta(periodKPIs) {
  if (!periodKPIs || !periodKPIs.previous) {
    return null;
  }
  const prev = periodKPIs.previous;
  const prevPotential =
    prev.ctr < 5 && prev.impressions > 0
      ? Math.round(prev.impressions * (0.05 - prev.ctr / 100))
      : 0;
  const curPotential = periodKPIs.potential || 0;
  if (prevPotential === 0 && curPotential === 0) {
    return null;
  }
  return curPotential - prevPotential;
}
