/**
 * Canonical cockpit materialization for refresh/API responses.
 *
 * Produces a stable envelope that includes both legacy raw fields and
 * materialized state (ranked + appState) so clients and SSR stay consistent.
 */

import { buildContracts } from '../contracts/index.mjs';
import { computeCockpitData } from '../visualization/cockpit/cockpit-renderer.mjs';
import { computeKPITrend } from '../visualization/cockpit/utils/kpi-calculator.mjs';
import {
  buildTimeContext,
  computePeriodKPIs,
} from '../visualization/cockpit/utils/time-context.mjs';

const MATERIALIZATION_SCHEMA_VERSION = 'cockpit-materialized-v1';

function buildFallbackPulseFields(consolidatedData = {}) {
  const summary = consolidatedData?.summary || {};
  const kpiTrend = computeKPITrend(consolidatedData);
  const timeContext = buildTimeContext(kpiTrend, '7d');

  return {
    kpis: {
      clicks: Number(summary.totalClicks || 0),
      impressions: Number(summary.totalImpressions || 0),
      ctr:
        summary.avgCTR != null
          ? Number(summary.avgCTR) <= 1
            ? Number(summary.avgCTR) * 100
            : Number(summary.avgCTR)
          : 0,
      position: Number(summary.avgPosition || 0),
      potential: 0,
      clicksDelta: null,
      ctrDelta: null,
      positionDelta: null,
    },
    siteStats: {
      totalPages: 0,
      totalQueries: 0,
      trafficTrend: summary.trafficTrend || 'stable',
      topQueries: Array.isArray(summary.topQueries) ? summary.topQueries.slice(0, 5) : [],
      strikingDistance: Array.isArray(summary.strikingDistance)
        ? summary.strikingDistance.slice(0, 5)
        : [],
      highImpLowCtr: Array.isArray(summary.highImpLowCtr) ? summary.highImpLowCtr.slice(0, 5) : [],
      devices: consolidatedData?.deviceBreakdown || null,
      cfVisitors: Number(summary.cfVisitors || 0),
      cfPageViews: Number(summary.cfPageViews || 0),
      cfCacheHitRate: Number(summary.cfCacheHitRate || 0),
      cfBotTraffic: summary.cfBotTraffic || null,
      cfStatusCodes: summary.cfStatusCodes || null,
      cfReferrers: summary.cfReferrers || null,
      cfContentTypes: summary.cfContentTypes || null,
      trafficSources: summary.trafficSources || null,
      firebase: summary.firebase || null,
      vercel: summary.vercel || null,
      netlify: summary.netlify || null,
      connectedPlatforms: consolidatedData?.metadata?.connectedPlatforms || [],
      totalVisitors: Number(summary.totalVisitors || 0),
      totalPageviews: Number(summary.totalPageviews || 0),
      primaryTrafficSource: summary.primaryTrafficSource || 'none',
    },
    kpiTrend,
    timeContext,
    periodKPIs: computePeriodKPIs(timeContext),
  };
}

/**
 * Build a canonical user cockpit payload for API consumers.
 *
 * @param {object} input
 * @param {object} input.consolidatedData
 * @param {object|null} input.aiResult
 * @param {object|null} input.trends
 * @param {object|null} [input.amplificationInsights]
 * @param {string} input.siteUrl
 * @param {string} input.siteDomain
 * @param {number} input.days
 * @param {boolean} input.cached
 * @param {string} input.email
 * @returns {object}
 */
export function buildUserCockpitApiPayload(input) {
  const {
    consolidatedData,
    aiResult,
    trends,
    amplificationInsights = null,
    distributionSurfaceRegistry = [],
    siteUrl,
    siteDomain,
    days,
    cached,
    email,
    refreshing = false,
    cacheAgeMs = null,
  } = input;

  const analyticsData = {
    consolidatedData,
    aiResult,
    trends,
    amplificationInsights,
    distributionSurfaceRegistry,
    recommendationBatches: aiResult?.recommendations?.length
      ? [{ recommendations: aiResult.recommendations, generatedAt: aiResult.timestamp || null }]
      : [],
    tenantInfo: {
      siteId: 'user-oauth',
      domain: siteDomain,
      displayName: siteDomain,
      selectedPropertyDomain: siteDomain,
      selectedPropertySiteUrl: siteUrl,
    },
    authContext: {
      isAuthenticated: true,
    },
  };

  const { analyticsData: contractData, appState } = buildContracts(analyticsData, {
    role: 'user',
    isAuthenticated: true,
    email,
    siteId: 'user-oauth',
    pipeline: 'user-oauth',
  });

  let computed = {};
  try {
    computed = computeCockpitData(contractData) || {};
  } catch {
    // Materialized derived fields are optional for API compatibility.
    // Never fail the endpoint when secondary compute paths error.
    computed = {};
  }
  const timestamp = new Date().toISOString();
  const computedMeta = computed?.meta && typeof computed.meta === 'object' ? computed.meta : {};
  const fallback = buildFallbackPulseFields(consolidatedData);

  return {
    ...contractData,
    ...fallback,
    ...computed,
    consolidatedData,
    aiResult,
    trends,
    ranked: Array.isArray(computed?.ranked) ? computed.ranked : [],
    appState,
    kpis: computed?.kpis || fallback.kpis,
    siteStats: computed?.siteStats || fallback.siteStats,
    kpiTrend: computed?.kpiTrend || fallback.kpiTrend,
    timeContext: computed?.timeContext || fallback.timeContext,
    periodKPIs: computed?.periodKPIs || fallback.periodKPIs,
    materialization: {
      schemaVersion: MATERIALIZATION_SCHEMA_VERSION,
      generatedAt: timestamp,
      source: {
        siteUrl,
        days,
        cached,
      },
      refreshing,
      cacheAgeMs,
    },
    meta: {
      ...computedMeta,
      siteDomain,
      siteUrl,
      timestamp,
      cached,
      refreshing,
      cacheAgeMs,
    },
  };
}
