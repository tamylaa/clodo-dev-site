/**
 * Data processing, computation helpers, and section visibility gating.
 */

import { COCKPIT_CACHE } from '../../../config/cockpit-cache-constants.mjs';
import {
  getRenderTelemetry,
  SECTION_REASON,
  ISSUE_KIND,
  BOUNDARY_STAGE,
} from './render-telemetry.mjs';
import {
  getMissingClientPayloadFields,
  resolveFieldName,
  logFieldAliasDrift,
} from './payload-contracts.mjs';
import {
  isXrayFlagEnabled,
  COCKPIT_XRAY_FLAG_KEYS,
} from '../../../config/cockpit-xray-flags.mjs';
import { recordRolloutEvent, ROLLOUT_EVENTS } from '../../../config/cockpit-xray-rollout.mjs';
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
export function getDefaultRecommendation() {
  return {
    id: null,
    type: null,
    title: null,
    why: null,
    severity: null,
    rank: null,
    effort: null,
    effortTime: null,
    pageCount: 0,
    pageDetails: null,
    status: null,
    actions: [],
    evidence: null,
    estimatedImpact: null,
    keywordIntent: null,
    category: null,
    businessValueScore: null,
    expectedOutcome: null,
    projectedImpact: null,
    affectedKeywords: [],
    whatDoneLooksLike: null,
    confidence: null,
    confidenceScore: null,
    confidenceLabel: null,
    projectedOutcome: null,
    totalProjectedClicks: 0,
    reversibility: null,
    capabilityScores: null,
    modeWeightedCapabilityScore: null,
    operatingMode: null,
    modeRationale: null,
    modeGate: null,
    legacyScore: null,
    dataSource: null,
    requiresConfirmation: false,
  };
}

export function serializeRecommendation(p) {
  const d = getDefaultRecommendation();
  if (!p || typeof p !== 'object') {
    return d;
  }
  return {
    id: p.id ?? d.id,
    type: p.type ?? d.type,
    title: p.title ?? d.title,
    why: p.why ?? d.why,
    severity: p.severity ?? d.severity,
    rank: p.rank ?? d.rank,
    effort: p.effort ?? d.effort,
    effortTime: p.effortTime ?? d.effortTime,
    pageCount: p.pageCount ?? d.pageCount,
    pageDetails: p.pageDetails ?? d.pageDetails,
    status: p.status ?? d.status,
    actions: p.actions ?? d.actions,
    evidence: p.evidence ?? d.evidence,
    estimatedImpact: p.estimatedImpact ?? d.estimatedImpact,
    keywordIntent: p.keywordIntent || d.keywordIntent,
    category: p.category || d.category,
    businessValueScore: p.businessValueScore || d.businessValueScore,
    expectedOutcome: p.expectedOutcome || d.expectedOutcome,
    projectedImpact: p.projectedImpact || d.projectedImpact,
    affectedKeywords: p.affectedKeywords || d.affectedKeywords,
    whatDoneLooksLike: p.whatDoneLooksLike || d.whatDoneLooksLike,
    confidence: p.confidence || d.confidence,
    confidenceScore: p.confidenceScore ?? d.confidenceScore,
    confidenceLabel: p.confidenceLabel || d.confidenceLabel,
    projectedOutcome: p.projectedOutcome || d.projectedOutcome,
    totalProjectedClicks: p.totalProjectedClicks ?? d.totalProjectedClicks,
    reversibility: p.reversibility || d.reversibility,
    capabilityScores: p.capabilityScores || d.capabilityScores,
    modeWeightedCapabilityScore: p.modeWeightedCapabilityScore ?? d.modeWeightedCapabilityScore,
    operatingMode: p.operatingMode || d.operatingMode,
    modeRationale: p.modeRationale || d.modeRationale,
    modeGate: p.modeGate || d.modeGate,
    legacyScore: p.legacyScore ?? d.legacyScore,
    dataSource: p.dataSource || d.dataSource,
    requiresConfirmation: p.requiresConfirmation ?? d.requiresConfirmation,
  };
}

function toStableEntityId(value, prefix, index) {
  const raw = String(value || '').trim();
  if (raw.length === 0) {
    return `${prefix}-${index + 1}`;
  }
  return raw;
}

function serializeRecommendationEntitySummary(rec) {
  return {
    id: rec.id,
    title: rec.title,
    severity: rec.severity,
    status: rec.status,
    rank: rec.rank,
    effort: rec.effort,
    estimatedImpact: rec.estimatedImpact,
    pageCount: rec.pageCount,
    category: rec.category,
  };
}

function normalizeRecommendationsForEntities(rankedRecommendations = []) {
  const byId = {};
  const order = [];

  rankedRecommendations.forEach((rec, index) => {
    const id = toStableEntityId(rec?.id || rec?.title, 'rec', index);
    if (!byId[id]) {
      byId[id] = serializeRecommendationEntitySummary({ ...rec, id });
      order.push(id);
    }
  });

  return { byId, order };
}

function normalizeOpportunityEntities(opportunities) {
  const input = Array.isArray(opportunities)
    ? opportunities
    : Array.isArray(opportunities?.items)
      ? opportunities.items
      : Array.isArray(opportunities?.pages)
        ? opportunities.pages
        : [];

  const byId = {};
  const order = [];

  input.forEach((item, index) => {
    const id = toStableEntityId(item?.id || item?.url || item?.title || item?.name, 'opp', index);
    if (!byId[id]) {
      byId[id] = {
        id,
        title: item?.title || item?.name || null,
        url: item?.url || item?.page || null,
        type: item?.type || item?.category || null,
        score: item?.score ?? null,
        status: item?.status || null,
      };
      order.push(id);
    }
  });

  return { byId, order, total: input.length };
}

export function buildClientDataJSON(d, options = {}) {
  // By default, only send top N recommendations to reduce initial payload.
  // Full list is lazy-loaded on-demand when user switches to "All Recommendations" tab.
  // Set options.includeAllRecommendations = true to send full ranked array.
  const telemetry = getRenderTelemetry(d);
  const xrayFlags = d?.xrayFlags || {};
  const strictBridge = isXrayFlagEnabled(xrayFlags, COCKPIT_XRAY_FLAG_KEYS.STRICT_BRIDGE);
  const emitRolloutMetrics = isXrayFlagEnabled(xrayFlags, COCKPIT_XRAY_FLAG_KEYS.ROLLOUT_METRICS);
  const aliasDriftLogging = isXrayFlagEnabled(xrayFlags, COCKPIT_XRAY_FLAG_KEYS.ALIAS_DRIFT_LOG);
  telemetry?.recordStage(BOUNDARY_STAGE.SERIALIZE, {
    includeAllRecommendations: options.includeAllRecommendations === true,
  });

  // XRAY-002: resolve canonical names for known aliases and emit drift telemetry.
  // This keeps bridge field references centralized and prevents silent field-name drift.
  const rankedField = resolveFieldName('ranked');
  if (aliasDriftLogging) {
    logFieldAliasDrift('priorities', telemetry, {
      boundary: 'buildClientDataJSON',
      consumer: 'data-helpers',
      resolvedTo: rankedField,
    });
    logFieldAliasDrift('forecast', telemetry, {
      boundary: 'buildClientDataJSON',
      consumer: 'data-helpers',
      resolvedTo: resolveFieldName('forecast'),
    });
    if (emitRolloutMetrics && telemetry) {
      recordRolloutEvent(telemetry, ROLLOUT_EVENTS.ALIAS_DRIFT_DETECTED, {
        boundary: 'buildClientDataJSON',
      });
    }
  }
  const rankedAll = Array.isArray(d[rankedField]) ? d[rankedField] : [];
  if (!Array.isArray(d[rankedField]) && telemetry) {
    telemetry.recordIssue(ISSUE_KIND.PAYLOAD_SCHEMA_DRIFT, {
      boundary: 'buildClientDataJSON',
      field: rankedField,
      expected: 'array',
      actual: typeof d[rankedField],
    });
  }

  const includeAllRecommendations = options.includeAllRecommendations === true;
  const rankedToSend = includeAllRecommendations
    ? rankedAll
    : rankedAll.slice(0, COCKPIT_CACHE.TOP_PRIORITIES_COUNT);
  const rankedSerialized = rankedToSend.map(serializeRecommendation);
  const recommendationEntities = normalizeRecommendationsForEntities(rankedSerialized);
  const opportunityEntities = normalizeOpportunityEntities(d.opportunities || null);

  // P1-3: log when truncation actually occurs so we can quantify lazy-load value.
  if (
    !includeAllRecommendations &&
    rankedAll.length > COCKPIT_CACHE.TOP_PRIORITIES_COUNT &&
    telemetry
  ) {
    telemetry.recordStage?.(BOUNDARY_STAGE.SERIALIZE, {
      rankedTruncated: true,
      total: rankedAll.length,
      sent: rankedToSend.length,
    });
  }

  const payload = {
    ranked: rankedSerialized,
    // Metadata about full recommendation set (for lazy loading)
    rankedTotal: rankedAll.length,
    rankedBySeverity: {
      critical: rankedAll.filter((p) => p.severity === 'critical').length,
      high: rankedAll.filter((p) => p.severity === 'high').length,
      medium: rankedAll.filter((p) => p.severity === 'medium').length,
      low: rankedAll.filter((p) => p.severity === 'low').length,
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
    aeoReadiness: d.aeoReadiness || null, // pulse/explore AEO cards
    discoverySignals: d.discoverySignals || null, // pulse/explore discovery status
    mentionCitationTelemetry: d.mentionCitationTelemetry || null, // pulse/explore ownership split
    amplificationInsights: d.amplificationInsights || null, // amplification lens overlays
    loopProof: d.loopProof || null, // adoption loop proof view
    // ── Fields consumed by export.mjs, ai.mjs, actions.mjs ──
    // P0-2: Slim consolidatedData — keep summary + metadata only (used by
    // actions.mjs, data-health-strip). Bulky `rows`/`pages`/`gsc` are
    // lazy-fetched by export.mjs and ai.mjs from /api/analytics-consolidated.
    consolidatedData: d.consolidatedData
      ? {
        summary: d.consolidatedData.summary || null,
        metadata: d.consolidatedData.metadata || null,
      }
      : null,
    opportunities: d.opportunities || null, // AI chat context (small)
    entities: {
      recommendations: {
        order: recommendationEntities.order,
        byId: recommendationEntities.byId,
        total: rankedAll.length,
      },
      opportunities: opportunityEntities,
      version: '2026-04-entity-v1',
    },
    refs: {
      ranked: recommendationEntities.order,
      opportunities: opportunityEntities.order,
    },
    authContext: d.authContext || null, // share URL auth, share detection
    payloadMeta: d.payloadMeta || null, // payload provenance and schema info
  };

  const missingClientFields = getMissingClientPayloadFields(payload);
  if (missingClientFields.length && telemetry) {
    telemetry.recordIssue(ISSUE_KIND.PAYLOAD_MISSING_FIELD, {
      boundary: 'buildClientDataJSON',
      fields: missingClientFields,
    });
    if (emitRolloutMetrics) {
      recordRolloutEvent(telemetry, ROLLOUT_EVENTS.BRIDGE_MISSING_FIELD, {
        fieldCount: missingClientFields.length,
        fields: missingClientFields,
      });
      if (strictBridge) {
        recordRolloutEvent(telemetry, ROLLOUT_EVENTS.STRICT_BRIDGE_VIOLATION, {
          fieldCount: missingClientFields.length,
        });
      }
    }
  } else if (emitRolloutMetrics && telemetry) {
    recordRolloutEvent(telemetry, ROLLOUT_EVENTS.BRIDGE_FIELD_COMPLETE, {
      fieldCount: 0,
    });
  }

  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
