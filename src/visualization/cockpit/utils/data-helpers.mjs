/**
 * Data processing, computation helpers, and section visibility gating.
 */

import { COCKPIT_CACHE } from '../../../config/cockpit-cache-constants.mjs';
import { getRenderTelemetry, SECTION_REASON } from './render-telemetry.mjs';
import {
  renderEmptyCard,
  renderLockedCard,
  renderHiddenMarker,
  SECTION_TIER_MAP,
} from '../components/section-state-card.mjs';

// Re-export for call sites that used to pull the tier map from here.
export { SECTION_TIER_MAP };

/**
 * Section gate — checks appState.sections for a given section name.
 * Returns the content if 'render', an empty-state card if 'empty',
 * a locked card if 'locked', or '' if 'hidden'.
 * Falls back to rendering content when appState is not wired (backwards compat).
 *
 * If telemetry is attached to `d._renderTelemetry` (Phase A observability),
 * each gate decision is recorded with `{name, state, reason}` so the admin
 * debug overlay and trust strip can explain why the section rendered
 * the way it did. Reason is sourced from `appState.sectionReasons[name]`
 * when available, otherwise inferred from the state.
 *
 * @param {string} sectionName — key in appState.sections (e.g. 'aiForecasts')
 * @param {object} d — the computed cockpit data (must have d.appState)
 * @param {function} contentFn — returns HTML string when section should render
 * @param {object} [opts] — { emptyText, lockedText, emptyHtml }
 * @returns {string} HTML
 */
/** Map section names to the minimum tier that unlocks them and a human label. */
// SECTION_TIER_MAP is now sourced from section-state-card.mjs (re-exported above).

/**
 * Fallback reason inference when `sectionReasons` is not present on
 * appState (e.g. legacy callers, ad-hoc builders). Keeps telemetry
 * meaningful without requiring every call site to pass reasons.
 */
function inferReason(state) {
  switch (state) {
    case 'render':
      return SECTION_REASON.RENDERED;
    case 'empty':
      return SECTION_REASON.DATA_MISSING;
    case 'locked':
      return SECTION_REASON.PLAN_LOCKED;
    case 'hidden':
      return SECTION_REASON.EXPLICITLY_HIDDEN;
    default:
      return SECTION_REASON.UNKNOWN;
  }
}

export function sectionGate(sectionName, d, contentFn, opts = {}) {
  const state = d.appState?.sections?.[sectionName];
  const telemetry = getRenderTelemetry(d);

  // No appState wired → backwards compat: always render (existing ad-hoc checks in content handle empty data)
  if (!state) {
    if (telemetry) {
      telemetry.recordSection(sectionName, 'render', SECTION_REASON.NO_APP_STATE);
    }
    return contentFn();
  }

  const reason = d.appState?.sectionReasons?.[sectionName] || inferReason(state);
  if (telemetry) {
    telemetry.recordSection(sectionName, state, reason);
  }

  switch (state) {
    case 'render':
      return contentFn();
    case 'empty':
      return renderEmptyCard(sectionName, reason, opts);
    case 'locked':
      return renderLockedCard(sectionName, reason, opts);
    case 'hidden':
    default:
      // Phase B: in debug/telemetry mode, emit a zero-width HTML comment
      // marker so devtools can still see what was suppressed. In production
      // (no telemetry attached), return '' to preserve downstream truthiness
      // checks (e.g. section-nav jump-link assembly) that depend on empty
      // sections collapsing out of the DOM entirely.
      return telemetry ? renderHiddenMarker(sectionName, reason) : '';
  }
}

export function getJourneyLensData(intentAnalysis) {
  const intentDist = intentAnalysis?.distribution || {};
  const totalIntentQueries =
    Object.values(intentDist).reduce((s, v) => s + (typeof v === 'number' ? v : v.count || 0), 0) ||
    0;
  const transactionalCount =
    typeof intentDist.transactional === 'number'
      ? intentDist.transactional
      : intentDist.transactional?.count || 0;
  const commercialCount =
    typeof intentDist.commercial === 'number'
      ? intentDist.commercial
      : intentDist.commercial?.count || 0;
  const informationalCount =
    typeof intentDist.informational === 'number'
      ? intentDist.informational
      : intentDist.informational?.count || 0;

  return {
    totalIntentQueries,
    transactionalCount,
    commercialCount,
    informationalCount,
    bottomFunnel: transactionalCount + commercialCount,
    topFunnel: informationalCount,
  };
}

export function getContentAuditSummary(contentAudit) {
  if (!contentAudit) {
    return { contentIssueCount: 0 };
  }
  const contentIssueCount =
    contentAudit.pages?.reduce(
      (n, p) => n + ((p.issues || p.seoIssues || []).length > 0 ? 1 : 0),
      0
    ) || 0;
  return { contentIssueCount };
}

export function getRankedSummary(ranked) {
  const activeCount = ranked.filter(
    (p) => p.status === 'acted' || p.status === 'in-progress'
  ).length;
  const completedCount = ranked.filter(
    (p) => p.status === 'completed' || p.status === 'verified'
  ).length;
  const readyCount = ranked.filter(
    (p) => !p.status || p.status === 'generated' || p.status === 'not-started'
  ).length;

  return {
    activeCount,
    completedCount,
    readyCount,
    total: ranked.length,
  };
}

export function getMissedClicks(kpis) {
  return kpis.impressions > 0 && kpis.ctr < 5
    ? Math.round(kpis.impressions * (0.05 - kpis.ctr / 100))
    : 0;
}

/**
 * Build client-side data payload from computed cockpit data.
 * Filters fields to only include what client JS modules need, reducing payload size.
 *
 * @param {Object} d - Computed cockpit data with ranked recommendations
 * @param {Array} d.ranked - Full array of ranked priority recommendations
 * @param {Object} [options] - Configuration options
 * @param {boolean} [options.includeAllRecommendations=false] - If true, sends full ranked array; if false (default), sends only top N priorities
 * @returns {Object} Client payload with ranked recommendations and metadata
 * @returns {Array} .ranked - Array of recommendations (limited to TOP_PRIORITIES_COUNT by default)
 * @returns {number} .rankedTotal - Total count of all recommendations
 * @returns {Object} .rankedBySeverity - Count of recommendations by severity level (critical/high/medium/low)
 *
 * @example
 * // Default: top 5 only
 * const payload = buildClientDataJSON(cockpitData);
 * // payload.ranked.length === 5
 * // payload.rankedTotal === 47
 *
 * @example
 * // Explicit: all recommendations
 * const fullPayload = buildClientDataJSON(cockpitData, { includeAllRecommendations: true });
 * // fullPayload.ranked.length === 47
 */
/**
 * Serialize a single recommendation for client payload.
 * Shared by buildClientDataJSON and recommendations API to ensure consistency.
 *
 * @param {Object} p - Recommendation/priority object
 * @returns {Object} Client-safe serialized recommendation
 */
export function serializeRecommendation(p) {
  return {
    id: p.id,
    type: p.type,
    title: p.title,
    why: p.why,
    severity: p.severity,
    rank: p.rank,
    effort: p.effort,
    effortTime: p.effortTime,
    pageCount: p.pageCount,
    pageDetails: p.pageDetails,
    status: p.status,
    actions: p.actions,
    evidence: p.evidence,
    estimatedImpact: p.estimatedImpact,
    keywordIntent: p.keywordIntent || null,
    category: p.category || null,
    businessValueScore: p.businessValueScore || null,
    expectedOutcome: p.expectedOutcome || null,
    projectedImpact: p.projectedImpact || null,
    affectedKeywords: p.affectedKeywords || [],
    whatDoneLooksLike: p.whatDoneLooksLike || null,
    confidence: p.confidence || null,
    confidenceScore: p.confidenceScore ?? null,
    confidenceLabel: p.confidenceLabel || null,
    projectedOutcome: p.projectedOutcome || null,
    totalProjectedClicks: p.totalProjectedClicks ?? 0,
    reversibility: p.reversibility || null,
    capabilityScores: p.capabilityScores || null,
    modeWeightedCapabilityScore: p.modeWeightedCapabilityScore ?? null,
    operatingMode: p.operatingMode || null,
    modeRationale: p.modeRationale || null,
    modeGate: p.modeGate || null,
    legacyScore: p.legacyScore ?? null,
    dataSource: p.dataSource || null,
    requiresConfirmation: p.requiresConfirmation ?? false,
  };
}

export function buildClientDataJSON(d, options = {}) {
  // By default, only send top N recommendations to reduce initial payload.
  // Full list is lazy-loaded on-demand when user switches to "All Recommendations" tab.
  // Set options.includeAllRecommendations = true to send full ranked array.
  const includeAllRecommendations = options.includeAllRecommendations === true;
  const rankedToSend = includeAllRecommendations
    ? d.ranked
    : d.ranked.slice(0, COCKPIT_CACHE.TOP_PRIORITIES_COUNT);

  const payload = {
    ranked: rankedToSend.map(serializeRecommendation),
    // Metadata about full recommendation set (for lazy loading)
    rankedTotal: d.ranked.length,
    rankedBySeverity: {
      critical: d.ranked.filter((p) => p.severity === 'critical').length,
      high: d.ranked.filter((p) => p.severity === 'high').length,
      medium: d.ranked.filter((p) => p.severity === 'medium').length,
      low: d.ranked.filter((p) => p.severity === 'low').length,
    },
    // ── Client-consumed fields (used by modules) ────────────
    scatter: d.scatterData, // explore-charts, navigation
    geo: d.geoData, // explore-charts
    sparklines: d.sparklineData, // explore-charts
    health: d.health, // ai
    kpis: d.kpis, // ai
    meta: d.meta, // context (export uses whole D)
    siteStats: d.siteStats || {}, // ai
    keywordTrends: d.keywordTrends || {}, // ai
    contentRewrites: d.contentRewrites || null, // actions
    aiForecasts: d.aiForecasts || null, // ai
    kpiTrend: d.kpiTrend || null, // explore-charts, period-toggle
    actionEvents: d.actionEvents || [], // explore-charts
    diagnosis: d.diagnosis || null, // period-toggle
    // ── Fields consumed by export.mjs, ai.mjs, actions.mjs ──
    consolidatedData: d.consolidatedData || null, // CSV export (query rows)
    opportunities: d.opportunities || null, // CSV export + AI chat context
    authContext: d.authContext || null, // share URL auth, share detection
  };
  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
