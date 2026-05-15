/**
 * User Cockpit — OAuth-authenticated user's own data view
 *
 * GET /my — Full user cockpit with GSC data, AI enrichment, billing UI
 *
 * Flow:
 *   1. Check OAuth status → if not connected, serve auth-gate page
 *   2. Get user's verified GSC sites → let them pick (or auto-select single site)
 *   3. Fetch GSC search analytics using their OAuth token
 *   4. Shape into consolidatedData format
 *   5. Feed into the exact same renderCockpit() pipeline
 *   5b. Cache consolidated data + load/trigger background AI enrichment (platform key, free)
 */

import { getSessionUser, userSiteId, getRememberedEmail } from '../workers/session.mjs';
import { serveAuthGatePage } from '../render/shared/auth-gate-entry.mjs';
import { serveLoadingPage } from '../render/shared/loading-entry.mjs';
import { checkSubscriptionStatus } from '../api/payment-handler.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from '../feedback/journey-tracker.mjs';
import {
  buildSetupStatusBanner,
  buildCreditBadge,
  buildSupportFooter,
  buildUpgradeNudge,
  buildFirstRunBanner,
} from '../assets/cockpit-ui-components.mjs';
import { serveSitePickerPage } from '../render/shared/user-pages.mjs';
import {
  precomputeAndCache,
  loadPrecomputed,
  isPrecomputedCompatible,
} from '../materialization/cockpit-precompute.mjs';
import {
  buildCockpitVariantKey,
  buildConsolidatedCacheKey,
  acquireExtractionLock,
  releaseExtractionLock,
} from '../materialization/cockpit-extraction-state.mjs';
import { CockpitQueryParamsSchema } from '../validation/schemas.mjs';
import { buildContracts } from '../contracts/index.mjs';
import { renderUserCockpit } from '../render/cockpit/entry.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { resolveXrayFlags } from '../config/cockpit-xray-flags.mjs';
import { SafeKvWrite } from '../config/kv-write-wrapper.mjs';
import { KV_FAMILIES } from '../config/my-kv-keys.mjs';
import {
  CONSOLIDATED_SCHEMA_VERSION,
  classifyConsolidatedPayload,
  CONSOLIDATED_CLASSIFICATION,
} from '../config/consolidated-cache.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { resolveCommunications } from '../config/communications.mjs';
import { GSC_API } from '../config/api-constants.mjs';
import { listShares } from '../sharing/share-token-manager.mjs';
import { buildShareMetadataMap } from '../sharing/share-metadata.mjs';
import { checkRateLimit } from '../workers/middleware.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { repairUserScopedTokenFromLegacy } from '../oauth/user-token-repair.mjs';
import {
  mirrorConsolidatedDataToTenant,
  resolveTenantContextForSiteUrl,
  scheduleTenantAnalysisSync,
} from '../tenancy/site-tenant-resolution.mjs';
import { normalizeContentAuditForRead } from '../analysis/content-audit-compat.mjs';
import { extractRecommendations, hasListLikeRecommendations } from '../materialization/cockpit-ai-normalization.mjs';
import { COCKPIT_AI_COPY } from '../config/cockpit-ai-copy.mjs';
import { interpolate } from '../i18n/i18n.mjs';
import { PAYLOAD_SCHEMA_VERSION } from '../visualization/cockpit/utils/payload-contracts.mjs';
import {
  isBillingBypassEnabledForUser,
  buildBypassSubscriptionStatus,
} from '../config/testing-flags.mjs';
import { probeDiscoveryArtifacts } from '../insights/discovery-artifact-probe.mjs';
import { AEO_DISCOVERY } from '../config/aeo-constants.mjs';
import { loadUserDistributionSurfaceRegistry } from './distribution-surfaces-api.mjs';
import { fetchTenantMarketingMetrics } from './user-cockpit-marketing-metrics.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-cockpit' });

const AI_RESULT_STALE_POLICY = Object.freeze({
  family: 'ai-result',
  route: '/my',
  maxAgeMs: TTL_MS.SIX_HOURS,
});

const CONSOLIDATED_PERSIST_MODE = 'cache-materialization';
const LOOP_PROOF_SCHEMA_VERSION = 'loop-proof-summary.v1';
const LOOP_PROOF_HUMAN_CONTROLS = Object.freeze([
  'approve',
  'pause',
  'edit',
  'override',
  'add_context',
  'mark_irrelevant',
  'escalate',
]);

function _buildConsolidatedCacheEnvelope({ data, siteUrl, days, source }) {
  return {
    data,
    cachedAt: Date.now(),
    siteUrl,
    days,
    payloadVersion: PAYLOAD_SCHEMA_VERSION,
    provenance: {
      source,
      mode: CONSOLIDATED_PERSIST_MODE,
      freshness: 'fresh',
      family: KV_FAMILIES.CONSOLIDATED,
    },
  };
}

function _hasRenderableSeriesData(payload) {
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  const hasGscDailyTotals =
    Array.isArray(payload.gsc?.dailyTotals) && payload.gsc.dailyTotals.length > 0;
  const hasGscQuerySeries =
    Array.isArray(payload.gsc?.queryDateSeries) && payload.gsc.queryDateSeries.length > 0;
  const hasMultiSourceTrends =
    Array.isArray(payload.dailyTrends) && payload.dailyTrends.length > 0;
  const summarySnapshot = payload.summary || payload.gscSummary || null;
  const hasSummarySnapshot =
    summarySnapshot &&
    typeof summarySnapshot === 'object' &&
    Object.keys(summarySnapshot).length > 0;
  return hasGscDailyTotals || hasGscQuerySeries || hasMultiSourceTrends || hasSummarySnapshot;
}

function _positiveNumber(value) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function _buildLoopProofSummary({
  siteDomain,
  userEmail,
  outboundStats,
  pendingApprovalItems,
  agentQueue,
  agentLedger,
  agentCumulativeImpact,
  recommendationOutcomes,
  impactData,
  governanceSlo,
  telemetryHealth,
}) {
  const funnel = outboundStats?.funnel || {};
  const sent = _positiveNumber(funnel.sent);
  const engaged = _positiveNumber(funnel.engaged);
  const converted = _positiveNumber(funnel.converted);
  const pendingApprovals = _positiveNumber(outboundStats?.pending_approvals);
  const primaryPendingQueueId = Number.isInteger(pendingApprovalItems?.[0]?.id)
    ? pendingApprovalItems[0].id
    : null;
  const activeAgentActions = Array.isArray(agentQueue) ? agentQueue.length : 0;
  const completedAgentActions = Array.isArray(agentLedger) ? agentLedger.length : 0;
  const checkIns = Array.isArray(impactData?.checkIns) ? impactData.checkIns.length : 0;
  const governanceDecisions = _positiveNumber(governanceSlo?.total);
  const verifiedOutcomes = _positiveNumber(
    recommendationOutcomes?.verified ||
    recommendationOutcomes?.verifiedCount ||
    recommendationOutcomes?.completed ||
    recommendationOutcomes?.completedCount
  );
  const improvedOutcomes = _positiveNumber(
    recommendationOutcomes?.improved ||
    recommendationOutcomes?.improvedCount
  );
  const outcomeTotal = _positiveNumber(recommendationOutcomes?.total);
  const smallWins = [];

  if (converted > 0) {
    smallWins.push({ type: 'converted', label: 'Converted touches', value: converted });
  }
  if (engaged > 0) {
    smallWins.push({ type: 'engaged', label: 'Engaged touches', value: engaged });
  }
  if (verifiedOutcomes > 0) {
    smallWins.push({ type: 'verified_outcome', label: 'Verified recommendation outcomes', value: verifiedOutcomes });
  }
  if (checkIns > 0) {
    smallWins.push({ type: 'impact_check_in', label: 'Impact check-ins ready', value: checkIns });
  }

  const loopStatus = converted > 0
    ? 'learned'
    : engaged > 0
      ? 'outcome_seen'
      : sent > 0
        ? 'sent'
        : activeAgentActions > 0 || pendingApprovals > 0
          ? 'planned'
          : 'observing';

  const correlationSeed = [
    siteDomain || userEmail || 'user-oauth',
    primaryPendingQueueId || 'none',
    sent,
    engaged,
    converted,
  ].join(':');
  let correlationHash = 2166136261;
  for (let i = 0; i < correlationSeed.length; i += 1) {
    correlationHash ^= correlationSeed.charCodeAt(i);
    correlationHash = Math.imul(correlationHash, 16777619);
  }
  const correlationId = `loop-${(correlationHash >>> 0).toString(16).padStart(8, '0')}`;

  const channelHealth = converted > 0 || engaged > 0
    ? 'responsive'
    : sent > 0
      ? 'active'
      : pendingApprovals > 0
        ? 'awaiting_human_approval'
        : outboundStats?.status === 'active'
          ? 'ready'
          : 'inactive';

  const priorUpdated = Boolean(verifiedOutcomes > 0 || governanceDecisions > 0 || completedAgentActions > 0);
  const calibrationDelta = outcomeTotal > 0
    ? Number((improvedOutcomes / Math.max(1, outcomeTotal)).toFixed(3))
    : priorUpdated
      ? 0.1
      : 0;
  const evidenceState = priorUpdated
    ? 'ready'
    : (engaged > 0 || sent > 0 || pendingApprovals > 0)
      ? 'collecting'
      : 'pending';
  const telemetryConfidence = Number(telemetryHealth?.confidenceScore || 0);
  const telemetryMeasurementState = telemetryHealth?.measurementState || 'pending_staging_proof';
  const telemetryAutonomyTier = telemetryHealth?.autonomy?.recommendedTier || 'observe_only';
  const telemetryCaveats = Array.isArray(telemetryHealth?.caveats) ? telemetryHealth.caveats : [];
  const telemetryGateOpen = telemetryConfidence >= 75 && telemetryAutonomyTier !== 'observe_only';
  const nextMoveOwner = pendingApprovals > 0 || !telemetryGateOpen ? 'human' : 'agent';
  const nextMoveAction = pendingApprovals > 0
    ? 'review_pending_approvals'
    : telemetryGateOpen
      ? 'continue_observing'
      : 'collect_more_telemetry';

  return {
    schemaVersion: LOOP_PROOF_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    tenantId: siteDomain || userEmail || 'user-oauth',
    subjectId: siteDomain || userEmail || 'user-oauth',
    correlationId,
    loopStatus,
    signal: {
      source: 'visibility-analytics',
      detectedAt: null,
      evidence: {
        hasRecommendationOutcomes: Boolean(recommendationOutcomes),
        hasImpactData: Boolean(impactData),
        hasOutboundStats: Boolean(outboundStats),
      },
    },
    decision: {
      source: 'matrikz',
      activeActions: activeAgentActions,
      completedActions: completedAgentActions,
      cumulativeImpact: agentCumulativeImpact || null,
    },
    dispatch: {
      source: 'visibility-marketing',
      status: outboundStats?.status || 'not_configured',
      cadence: outboundStats?.cadence ?? null,
      pendingApprovals,
      primaryPendingQueueId,
    },
    execution: {
      source: 'skrip',
      channelHealth,
      funnel: {
        discovered: _positiveNumber(funnel.discovered),
        qualified: _positiveNumber(funnel.qualified),
        sent,
        engaged,
        converted,
      },
    },
    outcome: {
      recommendationOutcomes: recommendationOutcomes || null,
      impactCheckIns: checkIns,
      smallWinCount: smallWins.length,
    },
    learning: {
      priorUpdated,
      calibrationDelta,
      governanceDecisions,
      evidenceState,
    },
    metadata: {
      telemetry_health: telemetryHealth || null,
      measurement_state: telemetryMeasurementState,
      autonomy_tier: telemetryAutonomyTier,
      caveats: telemetryCaveats,
    },
    humanControls: LOOP_PROOF_HUMAN_CONTROLS,
    smallWins,
    nextMove: {
      owner: nextMoveOwner,
      action: nextMoveAction,
    },
  };
}

// ─── AI Enrichment Helpers ───────────────────────────────────────────────────

/** Check if cached AI result is stale (>6 hours old). */
function _isCacheStale(cachedResult, consolidatedData = null) {
  if (!cachedResult?.timestamp) {
    return true;
  }

  // Recovery path: if cached AI text includes list-like recommendations but
  // structured recommendations are empty, trigger re-enrichment immediately.
  const recCount = Array.isArray(cachedResult?.recommendations)
    ? cachedResult.recommendations.length
    : 0;
  const responseText = String(cachedResult?.response || '');
  if (recCount === 0 && hasListLikeRecommendations(responseText)) {
    return true;
  }

  // Semantic staleness: reject setup/zero-data guidance when live diagnostics
  // confirm GSC is connected and returning non-empty dimensions.
  if (
    _hasHealthyGscDiagnostics(consolidatedData) &&
    Array.isArray(cachedResult?.recommendations) &&
    cachedResult.recommendations.some(_isContradictoryGscRecommendation)
  ) {
    return true;
  }

  const age = Date.now() - new Date(cachedResult.timestamp).getTime();
  return age > AI_RESULT_STALE_POLICY.maxAgeMs;
}

function _hasHealthyGscDiagnostics(consolidatedData) {
  const gscMeta = consolidatedData?.metadata?.gscMeta || {};
  const successCount = Number(gscMeta.successCount || 0);
  const allDimensionsFailed = gscMeta.allDimensionsFailed === true;
  const totalImpressions = Number(consolidatedData?.summary?.totalImpressions || 0);
  const queryCount = Number(consolidatedData?.metadata?.dimensions?.queries || 0);
  return (successCount > 0 && !allDimensionsFailed) || totalImpressions > 0 || queryCount > 0;
}

function _isContradictoryGscRecommendation(rec) {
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

function _sanitizeAiRecommendations(recommendations, consolidatedData) {
  if (!Array.isArray(recommendations) || recommendations.length === 0) {
    return [];
  }
  if (!_hasHealthyGscDiagnostics(consolidatedData)) {
    return recommendations;
  }
  return recommendations.filter((rec) => !_isContradictoryGscRecommendation(rec));
}

/** Build a compact analytics context for the AI prompt. */
function _buildAnalysisContext(consolidatedData) {
  if (!consolidatedData) {
    return {};
  }
  const c = consolidatedData;
  const summary = c.summary || c.gscSummary || {};
  const queries = (c.queries || c.topQueries || []).slice(0, 20);
  const pages = (c.pages || c.topPages || []).slice(0, 10);
  const dailyTotals = (c.dailyTotals || []).slice(-14);

  // Unified traffic metrics — works with or without GSC
  const totalVisitors = summary.totalVisitors || summary.cfVisitors || 0;
  const totalPageviews = summary.totalPageviews || summary.cfPageViews || 0;
  const primarySource = summary.primaryTrafficSource || 'gsc';

  return {
    summary: {
      totalClicks: summary.totalClicks || summary.clicks || 0,
      totalImpressions: summary.totalImpressions || summary.impressions || 0,
      avgCtr: summary.avgCTR || summary.avgCtr || summary.ctr || 0,
      avgPosition: summary.avgPosition || summary.position || 0,
      totalVisitors,
      totalPageviews,
      primarySource,
    },
    topKeywords: queries.map((q) => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: Math.round((q.ctr || 0) * 10000) / 100,
      position: Math.round((q.position || 0) * 10) / 10,
    })),
    topPages: pages.map((p) => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: Math.round((p.ctr || 0) * 10000) / 100,
      position: Math.round((p.position || 0) * 10) / 10,
    })),
    trend:
      dailyTotals.length > 1
        ? {
          first7d: dailyTotals
            .slice(0, 7)
            .reduce((s, d) => s + (d.clicks || d.sessions || d.visitors || 0), 0),
          last7d: dailyTotals
            .slice(-7)
            .reduce((s, d) => s + (d.clicks || d.sessions || d.visitors || 0), 0),
        }
        : null,
  };
}

/** Extract the first sentence/headline from AI response text. */
function _extractHeadline(text) {
  if (!text) {
    return null;
  }
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length > 0) {
    return lines[0]
      .replace(/^[#*\-\s]+/, '')
      .trim()
      .slice(0, 200);
  }
  return null;
}

function _buildDeterministicAiFallback(analysisContext = {}, reason = 'ai-unavailable') {
  const summary = analysisContext?.summary || {};
  const clicks = Number(summary.totalClicks || 0);
  const impressions = Number(summary.totalImpressions || 0);
  const ctr = Number(summary.avgCtr || 0);
  const position = Number(summary.avgPosition || 0);

  const headline =
    impressions > 0
      ? interpolate(COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_HEADLINE_WITH_IMPRESSIONS, {
        impressions: impressions.toLocaleString(),
      })
      : COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_HEADLINE_NO_IMPRESSIONS;

  const recommendations = [
    {
      id: `fallback-title-ctr-${Date.now()}`,
      title: COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_TITLE_SNIPPETS,
      why:
        clicks > 0
          ? interpolate(COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_WHY_SNIPPETS_WITH_CTR, {
            ctr: Math.max(0, ctr).toFixed(2),
          })
          : COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_WHY_SNIPPETS_NO_CTR,
      severity: 'high',
      effort: 'low',
      effortTime: '20 minutes',
      source: 'deterministic-fallback',
    },
    {
      id: `fallback-page1-${Date.now() + 1}`,
      title: COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_TITLE_PAGE_ONE,
      why:
        Number.isFinite(position) && position > 0
          ? interpolate(COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_WHY_PAGE_ONE_WITH_POSITION, {
            position: position.toFixed(1),
          })
          : COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_WHY_PAGE_ONE_NO_POSITION,
      severity: 'medium',
      effort: 'medium',
      effortTime: '45 minutes',
      source: 'deterministic-fallback',
    },
    {
      id: `fallback-tech-${Date.now() + 2}`,
      title: COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_TITLE_TECH_HYGIENE,
      why: COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_REC_WHY_TECH_HYGIENE,
      severity: 'medium',
      effort: 'medium',
      effortTime: '60 minutes',
      source: 'deterministic-fallback',
    },
  ];

  return {
    timestamp: new Date().toISOString(),
    response: headline,
    rawResponse: headline,
    source: 'deterministic-fallback',
    model: 'rules-v1',
    payloadVersion: PAYLOAD_SCHEMA_VERSION,
    provenance: {
      source: 'deterministic-fallback',
      freshness: 'fresh',
      reason,
      mode: 'background-enrichment',
    },
    normalized: {
      summary: headline,
      recommendations,
    },
    summary: headline,
    recommendations,
  };
}

/** Normalize persisted AI enrichment into a stable read shape. */
function _normalizeAiResultRecord(record, consolidatedData = null) {
  if (!record || typeof record !== 'object') {
    return null;
  }
  const responseText = String(record.response || record.rawResponse || record.analysis || '');
  const ts = record.timestamp || record.generatedAt || null;
  const ageMs = ts ? Date.now() - new Date(ts).getTime() : Number.POSITIVE_INFINITY;
  const stale = !Number.isFinite(ageMs) || ageMs > AI_RESULT_STALE_POLICY.maxAgeMs;
  const normalizedProvenance =
    record.provenance && typeof record.provenance === 'object'
      ? {
        ...record.provenance,
        freshness:
          record.provenance.freshness === 'fresh' && stale
            ? 'stale'
            : record.provenance.freshness || (stale ? 'stale' : 'cached'),
      }
      : {
        source: record.source || 'platform',
        freshness: stale ? 'stale' : 'cached',
      };
  const rawRecommendations = Array.isArray(record.recommendations)
    ? record.recommendations
    : extractRecommendations(responseText);
  const recommendations = _sanitizeAiRecommendations(rawRecommendations, consolidatedData);
  return {
    ...record,
    timestamp: ts,
    response: responseText,
    rawResponse: String(record.rawResponse || responseText || ''),
    normalized:
      record.normalized && typeof record.normalized === 'object'
        ? {
          ...record.normalized,
          recommendations,
        }
        : {
          summary: record.summary || _extractHeadline(responseText),
          recommendations,
        },
    summary:
      record.summary ||
      record.normalized?.summary ||
      _extractHeadline(responseText) ||
      null,
    recommendations,
    payloadVersion: record.payloadVersion || PAYLOAD_SCHEMA_VERSION,
    stale,
    stalePolicy: record.stalePolicy || AI_RESULT_STALE_POLICY,
    provenance: normalizedProvenance,
  };
}

// ─── Main Handler ────────────────────────────────────────────────────────────

/**
 * Handle the /my user cockpit page.
 *
 * Flow: session check → token read → Google API → render cockpit.
 *
 * IMPORTANT: `tenant` is a {@link TenantContext} instance whose prototype
 * methods (getOAuthConfig, getAppUrl, kvGet, etc.) MUST be preserved.
 * When creating the user-scoped tenant, use `Object.assign(Object.create(...))`
 * — never plain spread (`{ ...tenant }`) which strips the prototype chain.
 *
 * @param {Request} request                - Incoming HTTP request
 * @param {Object} env                     - Cloudflare Worker env bindings
 * @param {KVNamespace} env.KV_ANALYTICS   - Main KV namespace
 * @param {string} env.GOOGLE_CLIENT_ID    - Fallback OAuth client ID
 * @param {string} env.GOOGLE_CLIENT_SECRET - Fallback OAuth client secret
 * @param {import('../tenancy/tenant-context.mjs').TenantContext} tenant
 *   Site-scoped tenant context — prototype methods are used for OAuth config lookup
 * @param {import('hono').Context|null} [ctx=null] - Hono context (for waitUntil)
 * @returns {Promise<Response>} HTML cockpit page, auth gate, or error page
 */
export async function handleUserCockpit(request, env, tenant, ctx = null) {
  const url = new URL(request.url);
  const workerUrl = url.origin;

  try {
    // ── 0. Validate query parameters ──────────────────────────────────
    try {
      const params = Object.fromEntries(url.searchParams);
      CockpitQueryParamsSchema.parse(params);
    } catch (err) {
      return serveAuthGatePage(request, {
        errorMessage: `Invalid parameters: ${err.message}`,
      });
    }

    // ── 1. Check session cookie → per-user auth ───────────────────────
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      // Check for remember-me cookie → show lightweight welcome-back page
      const rememberedEmail = await getRememberedEmail(request, env);
      if (rememberedEmail) {
        logJourneyEvent(env, rememberedEmail, JOURNEY_EVENTS.WELCOME_BACK_VIEWED, {
          page: '/my',
        }).catch(() => { }); /* silent: telemetry */
      } else {
        logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.AUTH_GATE_VIEWED, { page: '/my' }).catch(
          () => { }
        ); /* silent: telemetry */
      }
      return serveAuthGatePage(request, { rememberedEmail });
    }

    // Create a per-user TenantContext with user-scoped siteId.
    // Bug #2 fix: spread `{ ...tenant }` loses prototype methods.
    // Bug #3 fix: `Object.create(proto) + Object.assign` loses private fields (#brandCache),
    //   causing "Cannot read private member" crash on getBrand(). Use withSiteId() instead.
    /** @type {import('../tenancy/tenant-context.mjs').TenantContext} */
    const userTenant = tenant.withSiteId(userSiteId(sessionUser.email));
    let brand = userTenant.getBrand();
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, userTenant);

    // ── Batch Phase 1: fetch access token + user settings + cache in parallel ──
    const userKvPrefix = `user:${sessionUser.email}`;
    const consolidatedCacheKey = buildConsolidatedCacheKey(userKvPrefix);
    const selectedSiteKey = `${userKvPrefix}:selected-site`;
    const availableSitesKey = `${userKvPrefix}:available-sites`;
    const requestedSiteUrl = url.searchParams.get('site');
    const hasExplicitSiteSelection = Boolean(requestedSiteUrl);
    let siteUrl = requestedSiteUrl;
    let availableSites = [];
    const days = parseInt(url.searchParams.get('days') || '90', 10);
    const lazyViewsParam = url.searchParams.get('lazy_views');
    const envLazyViewsEnabled = String(env.COCKPIT_LAZY_VIEWS_ENABLED || '').toLowerCase() === 'true';
    const lazyViewsEnabled =
      lazyViewsParam === '1' ? true : lazyViewsParam === '0' ? false : envLazyViewsEnabled;
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const postOAuthFlow = url.searchParams.get('_just_oauth') === '1';

    const reconnectPathCurrent = (() => {
      const nextUrl = new URL(url.href);
      nextUrl.searchParams.set('_just_oauth', '1');
      return `${nextUrl.pathname}${nextUrl.search}`;
    })();
    const reconnectPathNoQuery = `${url.pathname}?_just_oauth=1`;
    const reconnectPathBase = '/my?_just_oauth=1';
    const reconnectUrlCurrent =
      `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=` +
      encodeURIComponent(reconnectPathCurrent);
    const reconnectUrlNoQuery =
      `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=` +
      encodeURIComponent(reconnectPathNoQuery);
    const reconnectUrlBase =
      `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=` +
      encodeURIComponent(reconnectPathBase);

    // Rate-limit force-refresh to prevent GSC API quota exhaustion (5/hour per user)
    if (forceRefresh) {
      const rl = await checkRateLimit(env, `cockpit-refresh:${sessionUser.email}`, 5, 3600);
      if (!rl.allowed) {
        return new Response(
          `<html><body><h2>Rate Limited</h2><p>Too many refresh requests. Try again in ${rl.retryAfter} seconds.</p></body></html>`,
          {
            status: 429,
            headers: { 'Content-Type': 'text/html', 'Retry-After': String(rl.retryAfter) },
          }
        );
      }
    }

    const [
      tokenResult,
      settingsResult,
      cacheResult,
      selectedSiteResult,
      firstRunSeenResult,
      availableSitesResult,
    ] = await Promise.allSettled([
      oauth.getAccessToken('gsc'),
      env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${sessionUser.email}`, 'json'),
      forceRefresh ? Promise.resolve(null) : env.KV_ANALYTICS.get(consolidatedCacheKey, 'json'),
      hasExplicitSiteSelection ? Promise.resolve(null) : env.KV_ANALYTICS.get(selectedSiteKey),
      env.KV_ANALYTICS.get(`${userKvPrefix}:first-run-seen`),
      env.KV_ANALYTICS.get(availableSitesKey, 'json'),
    ]);

    let accessToken = tokenResult.status === 'fulfilled' ? tokenResult.value : null;
    const initialTokenError =
      tokenResult.status === 'rejected' ? tokenResult.reason?.message || 'unknown' : null;
    if (!accessToken) {
      const repair = await repairUserScopedTokenFromLegacy(env, {
        tenantSiteId: tenant?.siteId,
        email: sessionUser.email,
        provider: 'gsc',
      }).catch(() => ({ repaired: false, reason: 'repair_failed' }));
      if (repair.repaired) {
        try {
          accessToken = await oauth.getAccessToken('gsc');
          logger.info(
            `[UserCockpit] Repaired user-scoped OAuth token from legacy key for ${sessionUser.email}`
          );
        } catch (repairReadErr) {
          logger.warn(
            `[UserCockpit] Token repair copy succeeded but read still failed for ${sessionUser.email}: ${repairReadErr?.message || 'unknown'}`
          );
        }
      } else if (initialTokenError) {
        logger.warn(
          `[UserCockpit] Access token unavailable for ${sessionUser.email}: ${initialTokenError} (${repair.reason})`
        );
      }
    }
    let userSettings = {};
    if (settingsResult.status === 'fulfilled' && settingsResult.value) {
      userSettings = settingsResult.value;
    }
    brand = resolveBrand(
      env,
      userTenant,
      userSettings.personalization?.branding || userSettings.branding || {}
    );
    const cachedEntryRaw = cacheResult.status === 'fulfilled' ? cacheResult.value : null;
    // Phase C3/C4: validate consolidated cache schema. Legacy (v1/unversioned)
    // payloads are rejected and evicted in the background so the next render
    // fetches fresh, correctly-shaped data. Telemetry issues are seeded on
    // the render collector once it exists (below).
    const cacheClassification = classifyConsolidatedPayload(cachedEntryRaw);
    const cachedEntry =
      cacheClassification.classification === CONSOLIDATED_CLASSIFICATION.CURRENT
        ? cachedEntryRaw
        : null;
    if (
      cachedEntryRaw &&
      cacheClassification.classification !== CONSOLIDATED_CLASSIFICATION.CURRENT &&
      cacheClassification.classification !== CONSOLIDATED_CLASSIFICATION.MISSING
    ) {
      // Fire-and-forget eviction so a flaky delete never blocks render.
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(
          env.KV_ANALYTICS.delete(consolidatedCacheKey).catch(() => {
            /* silent: best-effort eviction */
          })
        );
      }
    }
    let firstRunSeen = firstRunSeenResult.status === 'fulfilled' ? firstRunSeenResult.value : null;
    let persistedSelectedSite =
      selectedSiteResult.status === 'fulfilled' ? selectedSiteResult.value : null;
    const cachedAvailableSites =
      availableSitesResult.status === 'fulfilled' ? availableSitesResult.value : null;
    if (Array.isArray(cachedAvailableSites)) {
      availableSites = cachedAvailableSites
        .filter((site) => site && typeof site === 'object' && typeof site.siteUrl === 'string')
        .map((site) => ({
          siteUrl: site.siteUrl,
          domain:
            site.domain || site.siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, ''),
          permissionLevel: site.permissionLevel || null,
        }));
    }
    if (!siteUrl && persistedSelectedSite) {
      siteUrl = persistedSelectedSite;
    }

    // ── Post-OAuth KV propagation retry ───────────────────────────────────
    // Cloudflare KV is eventually consistent across PoPs. When the user is
    // redirected here ~2–3 s after OAuth completes, the newly-written token
    // may not yet be visible at this edge node. The auth-gate page appends
    // `?_just_oauth=1` after a popup-based OAuth to trigger this retry path.
    // We try up to 3 times with 300 ms gaps (max ~900 ms extra latency).
    if (!accessToken && postOAuthFlow) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 300));
        try {
          const retried = await oauth.getAccessToken('gsc').catch(() => null);
          if (retried) {
            accessToken = retried;
            break;
          }
        } catch {
          /* non-critical */
        }
      }
      if (accessToken) {
        logger.info(`[UserCockpit] ✓ Token found on post-OAuth KV retry for ${sessionUser.email}`);
        // Use waitUntil so the event write completes even though we redirect immediately.
        if (ctx?.waitUntil) {
          ctx.waitUntil(
            logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.KV_RETRY_SUCCESS, {
              page: '/my',
              detail: 'gsc',
            })
          );
        }
        // Redirect to clean URL so ?_just_oauth=1 doesn't stay in the address bar.
        // Preserve any other query params (site, days, refresh) but drop the flag.
        const cleanUrl = new URL(url.href);
        cleanUrl.searchParams.delete('_just_oauth');
        return Response.redirect(cleanUrl.toString(), 302);
      } else {
        logger.warn(
          `[UserCockpit] Token still null after post-OAuth retries for ${sessionUser.email}`
        );
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.KV_RETRY_FAILED, {
          page: '/my',
          detail: 'gsc',
        }).catch(() => { }); /* silent: telemetry */
      }
    }

    const hasGsc = Boolean(accessToken);
    const hasCloudflare = Boolean(userSettings.cloudflareToken && userSettings.cloudflareZoneId);
    const hasFirebase = Boolean(userSettings.ga4PropertyId);
    const hasVercel = Boolean(userSettings.vercelToken && userSettings.vercelProjectId);
    const hasNetlify = Boolean(userSettings.netlifyToken && userSettings.netlifySiteId);
    const hasShopify = Boolean(userSettings.shopifyDomain && userSettings.shopifyAccessToken);
    const hasAnySource =
      hasGsc || hasCloudflare || hasFirebase || hasVercel || hasNetlify || hasShopify;

    // ── Cache-first fast-path: skip Google API validation if fresh data exists ─
    let consolidatedData = null;
    let usedCacheFastPath = false;

    if (cachedEntry?.cachedAt && cachedEntry?.data) {
      const ageMs = Date.now() - cachedEntry.cachedAt;
      const cacheMatchesRequestedSite = !siteUrl || cachedEntry.siteUrl === siteUrl;
      const cacheHasRenderableData = _hasRenderableSeriesData(cachedEntry.data);
      if (ageMs < TTL_MS.FOUR_HOURS && cacheMatchesRequestedSite && cacheHasRenderableData) {
        // 4 hours
        consolidatedData = cachedEntry.data;
        if (!consolidatedData.metadata) {
          consolidatedData.metadata = { extractedAt: new Date(cachedEntry.cachedAt).toISOString() };
        }
        consolidatedData.cachedAt = cachedEntry.cachedAt;
        if (!siteUrl) {
          siteUrl = cachedEntry.siteUrl || siteUrl;
        }
        usedCacheFastPath = true;
        logger.info(
          `[UserCockpit] ✓ Cache fast-path (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`
        );
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_CACHE_HIT, {
          page: '/my',
          detail: 'fast-path',
        }).catch(() => { }); /* silent: telemetry */
      } else if (ageMs < TTL_MS.FOUR_HOURS && cacheMatchesRequestedSite && !cacheHasRenderableData) {
        logger.info(
          `[UserCockpit] Skipping structurally-empty consolidated cache for ${sessionUser.email}; triggering fresh fetch`
        );
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(
            env.KV_ANALYTICS.delete(consolidatedCacheKey).catch(() => {
              /* silent: best-effort eviction */
            })
          );
        }
      }
    }

    // Gate: require at least one data source or cached data.
    // NOTE: This path can be hit immediately after OAuth when Cloudflare KV
    // hasn't propagated the newly-written token to this edge PoP yet
    // (eventual consistency). The user has a valid session cookie but
    // getAccessToken() returned null → hasGsc=false. Log an event so the
    // admin dashboard shows WHY loading_page was never reached.
    if (!hasAnySource && !usedCacheFastPath) {
      logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.AUTH_GATE_VIEWED, {
        page: '/my',
        detail: 'no_data_source',
      }).catch(() => { }); /* silent: telemetry */
      return serveAuthGatePage(request);
    }

    const _extractGoogleErrorReason = (rawError) => {
      if (!rawError || typeof rawError !== 'string') {
        return '';
      }
      try {
        const parsed = JSON.parse(rawError);
        return parsed?.error?.message || '';
      } catch {
        return '';
      }
    };

    const _isLikelyPermissionIssue = (statusCode, reason) => {
      if (statusCode !== 403) {
        return false;
      }
      const normalized = String(reason || '').toLowerCase();
      return (
        normalized.includes('permission') ||
        normalized.includes('forbidden') ||
        normalized.includes('insufficient') ||
        normalized.includes('scope') ||
        normalized.includes('not authorized') ||
        normalized.includes('access denied')
      );
    };

    const _normalizeSiteEntries = (entries) => {
      if (!Array.isArray(entries)) {
        return [];
      }
      return entries
        .filter((site) => site?.siteUrl && site.permissionLevel !== 'siteUnverifiedUser')
        .map((site) => ({
          siteUrl: site.siteUrl,
          domain: site.siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, ''),
          permissionLevel: site.permissionLevel || null,
        }));
    };

    const _normalizeDomain = (value) =>
      String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^(sc-domain:|https?:\/\/)/, '')
        .replace(/\/$/, '')
        .replace(/^www\./, '');

    const _findEquivalentSite = (sites, requested) => {
      const requestedDomain = _normalizeDomain(requested);
      if (!requestedDomain) {
        return null;
      }
      return (
        sites.find((site) => _normalizeDomain(site.siteUrl) === requestedDomain) ||
        sites.find((site) => _normalizeDomain(site.domain) === requestedDomain) ||
        null
      );
    };

    /**
     * Call a Google API endpoint, retrying once with a refreshed token on 401/403.
     *
     * Uses `let accessToken` (not const) so the outer scope variable can be
     * reassigned after a successful refresh — this was Bug #1 (const prevented retry).
     *
     * @param {string} apiUrl   - Full Google API URL
     * @param {RequestInit} [fetchOpts={}] - Additional fetch options (merged with Auth header)
     * @returns {Promise<Response>} Google API response (may still be non-ok after retry)
     */
    const _fetchGoogleWithRetry = async (apiUrl, fetchOpts = {}) => {
      const doFetch = (token) =>
        fetch(apiUrl, {
          ...fetchOpts,
          headers: { ...fetchOpts.headers, Authorization: `Bearer ${token}` },
        });

      let resp = await doFetch(accessToken);

      if ((resp.status === 401 || resp.status === 403) && postOAuthFlow) {
        for (let attempt = 0; attempt < 3; attempt++) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          let propagatedToken = null;
          try {
            propagatedToken = await oauth.getAccessToken('gsc').catch(() => null);
          } catch {
            propagatedToken = null;
          }

          if (!propagatedToken || propagatedToken === accessToken) {
            continue;
          }

          accessToken = propagatedToken;
          resp = await doFetch(accessToken);
          if (resp.ok) {
            logger.info('[UserCockpit] ✓ Post-OAuth token propagation retry resolved auth');
            break;
          }
        }
      }

      if (resp.status === 401 || resp.status === 403) {
        logger.warn(`[UserCockpit] Google API returned ${resp.status}, attempting token refresh…`);
        try {
          const { TokenManager } = await import('../oauth/token-manager.mjs');
          const manager = new TokenManager(env, userTenant.siteId, 'gsc');
          const oauthConfig = userTenant.getOAuthConfig?.('gsc') || userTenant.oauth?.google?.gsc;
          await manager.forceRefresh({
            clientId: oauthConfig?.clientId || env.GOOGLE_CLIENT_ID,
            clientSecret: oauthConfig?.clientSecret || env.GOOGLE_CLIENT_SECRET,
          });
          const fresh = await oauth.getAccessToken('gsc');
          if (fresh) {
            accessToken = fresh;
            resp = await doFetch(accessToken);
            if (resp.ok) {
              logger.info('[UserCockpit] ✓ Token refresh resolved the issue');
            }
          }
        } catch (refreshErr) {
          logger.error('[UserCockpit] Token refresh failed:', refreshErr.message);
        }
      }

      return resp;
    };

    // ── 2. Resolve target site ────────────────────────────────────────
    // Skip Google API validation if we already have fresh cached data or no GSC
    if (!usedCacheFastPath && hasGsc) {
      if (!siteUrl) {
        const sitesResp = await _fetchGoogleWithRetry(GSC_API.BASE_URL);

        if (!sitesResp.ok) {
          const statusCode = sitesResp.status;
          let googleError = '';
          try {
            googleError = await sitesResp.text();
          } catch (e) {
            logger.warn('[UserCockpit] Non-critical error:', e.message || e);
          }
          logger.error(`[UserCockpit] Sites API error ${statusCode}:`, googleError);

          if (statusCode === 401 || statusCode === 403) {
            const reason = _extractGoogleErrorReason(googleError);
            let userMessage;
            if (_isLikelyPermissionIssue(statusCode, reason)) {
              userMessage =
                'Google Search Console denied access for your account. Make sure your Google account has at least one verified site in Search Console, and that you granted the required permissions during sign-in.';
            } else {
              userMessage =
                'Your Google session has expired or permissions have changed. Please reconnect your account to continue.';
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.TOKEN_EXPIRED, {
                page: '/my',
                detail: reason || `HTTP ${statusCode}`,
              }).catch(() => { }); /* silent: telemetry */
            }
            return serveAuthGatePage(request, {
              errorMessage: userMessage,
              reconnectUrl: reconnectUrlCurrent,
            });
          }
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
            page: '/my',
            error: `Sites API HTTP ${statusCode}`,
          }).catch(() => { }); /* silent: telemetry */
          return serveAuthGatePage(request, {
            errorMessage:
              'Unable to reach Google Search Console right now. Please try again in a moment or reconnect.',
            reconnectUrl: reconnectUrlNoQuery,
          });
        }

        const sitesData = await sitesResp.json();
        const sites = _normalizeSiteEntries(sitesData.siteEntry || []);
        if (sites.length > 0) {
          availableSites = sites;
          new SafeKvWrite(env, { source: 'user-cockpit' }).write(
            availableSitesKey, sites, KV_FAMILIES.AVAILABLE_SITES, { ttl: TTL.OAUTH_TOKEN },
          ).catch(() => { }); /* silent: cache write is non-critical */
        }

        if (sites.length === 0) {
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_NO_SITES, {
            page: '/my',
          }).catch(() => { }); /* silent: telemetry */
          return serveAuthGatePage(request, {
            errorMessage:
              'No verified sites found in your Google Search Console. You need to add and verify at least one site at search.google.com/search-console before connecting.',
            reconnectUrl: reconnectUrlNoQuery,
          });
        }

        if (sites.length > 1) {
          const selectedStillValid =
            persistedSelectedSite && sites.some((s) => s.siteUrl === persistedSelectedSite);
          if (selectedStillValid) {
            siteUrl = persistedSelectedSite;
          } else {
            logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.SITE_PICKER_SHOWN, {
              page: '/my',
              detail: `${sites.length}_sites`,
            }).catch(() => { }); /* silent: telemetry */
            return serveSitePickerPage(request, env, sites, brand, persistedSelectedSite || '');
          }
        } else {
          siteUrl = sites[0].siteUrl;
        }
      } else {
        const validateResp = await _fetchGoogleWithRetry(
          `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}`
        );
        if (!validateResp.ok) {
          const statusCode = validateResp.status;
          logger.warn(`[UserCockpit] Site validation failed for ${siteUrl}: ${statusCode}`);
          if (statusCode === 401 || statusCode === 403) {
            let googleError = '';
            try {
              googleError = await validateResp.text();
            } catch {
              googleError = '';
            }

            const reason = _extractGoogleErrorReason(googleError);
            const isPermissionIssue = _isLikelyPermissionIssue(statusCode, reason);

            if (isPermissionIssue) {
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
                page: '/my',
                error: `validate_permission:${reason || statusCode}`,
              }).catch(() => { }); /* silent: telemetry */
            } else {
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.TOKEN_EXPIRED, {
                page: '/my',
                detail: reason || `validate_${statusCode}`,
              }).catch(() => { }); /* silent: telemetry */
            }

            return serveAuthGatePage(request, {
              errorMessage: isPermissionIssue
                ? 'Google Search Console denied access for your account. Make sure your Google account has at least one verified site in Search Console, and that you granted the required permissions during sign-in.'
                : 'Your Google session has expired or permissions have changed. Please reconnect to continue viewing your data.',
              reconnectUrl: reconnectUrlCurrent,
            });
          }
          if (statusCode === 404) {
            let recoveredFromFallback = false;
            const sitesResp = await _fetchGoogleWithRetry(GSC_API.BASE_URL);
            if (sitesResp.ok) {
              const sitesData = await sitesResp.json();
              const sites = _normalizeSiteEntries(sitesData.siteEntry || []);
              if (sites.length > 0) {
                availableSites = sites;
                new SafeKvWrite(env, { source: 'user-cockpit' }).write(
                  availableSitesKey, sites, KV_FAMILIES.AVAILABLE_SITES, { ttl: TTL.OAUTH_TOKEN },
                ).catch(() => { }); /* silent: cache write is non-critical */
              }

              if (hasExplicitSiteSelection) {
                const equivalentSite = _findEquivalentSite(sites, siteUrl);
                if (equivalentSite?.siteUrl) {
                  siteUrl = equivalentSite.siteUrl;
                  recoveredFromFallback = true;
                }
              } else if (sites.length === 1) {
                siteUrl = sites[0].siteUrl;
                recoveredFromFallback = true;
              } else if (sites.length > 1) {
                return serveSitePickerPage(request, env, sites, brand, persistedSelectedSite || '');
              }
            }
            if (recoveredFromFallback) {
              // Continue with recovered site selection.
            } else {
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
                page: '/my',
                error: `site_not_found:${siteUrl}`,
              }).catch(() => { }); /* silent: telemetry */
              return serveAuthGatePage(request, {
                errorMessage: `The site "${siteUrl}" was not found in your Google Search Console. It may have been removed. Please reconnect to select a different site.`,
                reconnectUrl: reconnectUrlBase,
              });
            }
          }
        }
      }
    } // end !usedCacheFastPath && hasGsc

    if (hasGsc && siteUrl && siteUrl !== persistedSelectedSite) {
      try {
        await env.KV_ANALYTICS.put(selectedSiteKey, siteUrl, { expirationTtl: TTL.OAUTH_TOKEN });
        persistedSelectedSite = siteUrl;
      } catch (selectedSiteErr) {
        logger.warn('[UserCockpit] Failed to persist selected site:', selectedSiteErr.message);
      }
    }

    const analyticsTenant = await resolveTenantContextForSiteUrl(env, siteUrl, tenant);

    // ── 3. Check cache before fetching fresh data ─────────────────
    if (!consolidatedData && !forceRefresh) {
      const applyCacheEntry = (cached, detail = 'step3') => {
        if (
          !cached?.cachedAt ||
          !cached?.data ||
          (hasGsc ? cached?.siteUrl !== siteUrl : false) ||
          cached?.days !== days
        ) {
          return false;
        }
        if (!_hasRenderableSeriesData(cached.data)) {
          return false;
        }
        const ageMs = Date.now() - cached.cachedAt;
        if (ageMs >= TTL_MS.FOUR_HOURS) {
          return false;
        }

        consolidatedData = cached.data;
        if (!consolidatedData.metadata) {
          consolidatedData.metadata = { extractedAt: new Date(cached.cachedAt).toISOString() };
        }
        consolidatedData.cachedAt = cached.cachedAt;
        if (cached.siteUrl) {
          siteUrl = cached.siteUrl;
        }
        logger.info(
          `[UserCockpit] ✓ Cache hit (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`
        );
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_CACHE_HIT, {
          page: '/my',
          detail,
        }).catch(() => { }); /* silent: telemetry */
        return true;
      };

      // Reuse phase-1 cache payload to avoid duplicate KV reads on hot paths.
      let usedStep3Cache = applyCacheEntry(cachedEntry, 'step3-phase1');
      try {
        if (!usedStep3Cache && !cachedEntry) {
          const cached = await env.KV_ANALYTICS.get(consolidatedCacheKey, 'json');
          usedStep3Cache = applyCacheEntry(cached, 'step3');
        }
      } catch (cacheErr) {
        logger.warn('[UserCockpit] Cache read failed:', cacheErr.message);
      }
    }

    if (!consolidatedData) {
      logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_CACHE_MISS, {
        page: '/my',
      }).catch(() => { }); /* silent: telemetry */

      // ── 3b. Determine data-fetch strategy (GSC vs multi-source) ───
      if (hasGsc && siteUrl) {
        const extractionVariantKey = buildCockpitVariantKey(siteUrl, days);
        const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');

        // Show loading interstitial on first visit (no cache) — async fetch in background
        const isFirstLoad = url.searchParams.get('_loading') !== '1';
        if (isFirstLoad && ctx && ctx.waitUntil) {
          // Kick off background GSC fetch so cockpit-data API can serve it
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.LOADING_PAGE_SHOWN, {
            page: '/my',
            detail: siteDomain,
          }).catch(() => { }); /* silent: telemetry */
          const lock = await acquireExtractionLock(env, userKvPrefix, extractionVariantKey, {
            source: 'user-cockpit-bg',
            siteUrl,
            days,
          });
          if (lock.acquired) {
            ctx.waitUntil(
              (async () => {
                try {
                  const { fetchGSCData } = await import('../extractors/gsc-fetcher.mjs');
                  const data = await fetchGSCData(siteUrl, accessToken, days, env);
                  const kvWriter = new SafeKvWrite(env, { source: 'user-cockpit-bg' });
                  await kvWriter.write(
                    consolidatedCacheKey,
                    _buildConsolidatedCacheEnvelope({
                      data,
                      siteUrl,
                      days,
                      source: 'user-cockpit-bg',
                    }),
                    KV_FAMILIES.CONSOLIDATED,
                    {
                      ttl: TTL.CONSOLIDATED_DATA,
                      // Phase C2: stamp current consolidated schema version so the
                      // reader can evict legacy v1 payloads on the next load.
                      schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
                    },
                  );
                  logger.info(
                    `[UserCockpit] ✓ Background GSC fetch complete for ${sessionUser.email}`
                  );
                  // Log data-ready event from inside waitUntil — this fires after the loading
                  // page is already shown, giving admin visibility into when data first arrived.
                  logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_DATA_READY, {
                    page: '/my',
                    detail: siteUrl,
                  }).catch(() => { }); /* silent: telemetry */
                } catch (bgErr) {
                  logger.warn('[UserCockpit] Background GSC fetch failed:', bgErr.message);
                  const isTimeout =
                    bgErr.message?.includes('timeout') ||
                    bgErr.message?.includes('abort') ||
                    bgErr.name === 'AbortError';
                  if (isTimeout) {
                    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_TIMEOUT, {
                      page: '/my',
                      error: bgErr.message,
                    }).catch(() => { }); /* silent: telemetry */
                  } else {
                    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
                      page: '/my',
                      error: bgErr.message,
                    }).catch(() => { }); /* silent: telemetry */
                  }
                } finally {
                  await releaseExtractionLock(env, userKvPrefix, extractionVariantKey, lock.token);
                }
              })()
            );
          } else {
            logger.info(
              `[UserCockpit] Extraction already in-flight for ${sessionUser.email} (${siteDomain})`
            );
          }
          return serveLoadingPage(workerUrl, siteDomain, siteUrl, {
            userEmail: sessionUser.email,
            brand,
          });
        }

        // Fallback: synchronous fetch (loading page redirect or direct hit)
        const lock = await acquireExtractionLock(env, userKvPrefix, extractionVariantKey, {
          source: 'user-cockpit-sync',
          siteUrl,
          days,
        });
        if (!lock.acquired) {
          logger.info(
            `[UserCockpit] Sync fetch deferred; extraction in-flight for ${sessionUser.email} (${siteDomain})`
          );
          return serveLoadingPage(workerUrl, siteDomain, siteUrl, {
            userEmail: sessionUser.email,
            brand,
          });
        }

        try {
          const { fetchGSCData } = await import('../extractors/gsc-fetcher.mjs');
          consolidatedData = await fetchGSCData(siteUrl, accessToken, days, env);
        } finally {
          await releaseExtractionLock(env, userKvPrefix, extractionVariantKey, lock.token);
        }
        // Log background fetch completion (also fired by the background path inside ctx.waitUntil)
        if (consolidatedData) {
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_DATA_READY, {
            page: '/my',
            detail: siteDomain,
          }).catch(() => { }); /* silent: telemetry */
        }
      } else {
        // ── Non-GSC multi-source fetch ─────────────────────────────
        // User connected via Cloudflare/GA4/Vercel/Netlify but has no GSC.
        // Use the registry to lazy-load proper adapter instances (not static catalog metadata).
        const { createPlatformRegistry } = await import('../platforms/registry.mjs');
        const registry = createPlatformRegistry();
        const fetches = [];

        if (hasCloudflare) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('cloudflare');
                const result = await adapter.extract(
                  {
                    apiToken: userSettings.cloudflareToken,
                    zoneId: userSettings.cloudflareZoneId,
                  },
                  { days }
                );
                return { platform: 'cloudflare', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] CF extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasFirebase && accessToken) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('firebase');
                const result = await adapter.extract(
                  {
                    propertyId: userSettings.ga4PropertyId,
                    accessToken: accessToken,
                  },
                  { days }
                );
                return { platform: 'firebase', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] GA4 extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasVercel) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('vercel');
                const result = await adapter.extract(
                  {
                    apiToken: userSettings.vercelToken,
                    projectId: userSettings.vercelProjectId,
                  },
                  { days }
                );
                return { platform: 'vercel', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] Vercel extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasNetlify) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('netlify');
                const result = await adapter.extract(
                  {
                    apiToken: userSettings.netlifyToken,
                    siteId: userSettings.netlifySiteId,
                  },
                  { days }
                );
                return { platform: 'netlify', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] Netlify extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasShopify) {
          fetches.push(
            (async () => {
              try {
                const { extractShopifyData } = await import('../extractors/shopify.mjs');
                const result = await extractShopifyData(env, {
                  shopDomain: userSettings.shopifyDomain,
                  accessToken: userSettings.shopifyAccessToken,
                });
                return result ? { platform: 'shopify', data: result } : null;
              } catch (e) {
                logger.warn('[UserCockpit] Shopify extract failed:', e.message);
                return null;
              }
            })()
          );
        }

        const results = (await Promise.allSettled(fetches))
          .map((r) => (r.status === 'fulfilled' ? r.value : null))
          .filter(Boolean);

        // Build a minimal consolidatedData structure from multi-source results
        const { consolidateData } = await import('../consolidation/consolidator.mjs');
        const sourceMap = {};
        for (const r of results) {
          sourceMap[r.platform] = r.data;
        }

        consolidatedData = await consolidateData({
          gsc: null,
          cloudflare: sourceMap.cloudflare || null,
          bing: null,
          firebase: sourceMap.firebase || null,
          vercel: sourceMap.vercel || null,
          netlify: sourceMap.netlify || null,
          shopify: sourceMap.shopify || null,
        });

        // Set siteUrl from env or infer from connected platform domain
        if (!siteUrl) {
          siteUrl = env.SITE_URL || userSettings.siteDomain || 'unknown';
        }

        logger.info(
          `[UserCockpit] ✓ Multi-source fetch (${results.map((r) => r.platform).join(', ')}) for ${sessionUser.email}`
        );
      }

      // Cache fresh data for subsequent requests
      try {
        const kvWriter = new SafeKvWrite(env, { source: 'user-cockpit' });
        await kvWriter.write(
          consolidatedCacheKey,
          _buildConsolidatedCacheEnvelope({
            data: consolidatedData,
            siteUrl,
            days,
            source: 'user-cockpit',
          }),
          KV_FAMILIES.CONSOLIDATED,
          {
            ttl: TTL.AI_RECOMMENDATIONS,
            // Phase C2: stamp current consolidated schema version for reader-side eviction.
            schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
          },
        );
      } catch (cacheErr) {
        logger.warn('[UserCockpit] Failed to cache consolidated data:', cacheErr.message);
      }
    } // end cache-miss block (steps 3b–5)

    if (consolidatedData && siteUrl && analyticsTenant) {
      try {
        await mirrorConsolidatedDataToTenant(env, analyticsTenant, consolidatedData, {
          siteUrl,
          days,
          source: 'user-cockpit',
        });
      } catch (tenantMirrorErr) {
        logger.warn('[UserCockpit] Tenant mirror failed (non-fatal):', tenantMirrorErr.message);
      }

      if (ctx?.waitUntil) {
        try {
          await scheduleTenantAnalysisSync(ctx, env, analyticsTenant, {
            siteUrl,
            days,
            source: 'user-cockpit-analysis-sync',
          });
        } catch (tenantAnalysisErr) {
          logger.warn(
            '[UserCockpit] Tenant analysis sync failed (non-fatal):',
            tenantAnalysisErr.message
          );
        }
      }
    }

    const status = hasGsc ? await oauth.getStatus('gsc') : null;
    const userEmail = status?.userId || sessionUser.email || 'User';
    siteUrl = siteUrl || env.SITE_URL || 'unknown';
    const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
    if (!availableSites.length && siteUrl) {
      availableSites = [{ siteUrl, domain: siteDomain, permissionLevel: null }];
    }

    // ── 5b. Load user-scoped AI enrichment from KV ─────────────────
    // Only read keys that are ACTUALLY WRITTEN for users:
    //   - user:{email}:latest-ai-result   — written by admin-enrichment + background enrichment below
    //   - user:{email}:latest-pagespeed   — written by admin-enrichment
    // Anomalies, trends, intent, predictions are produced by the admin cron
    // pipeline and stored in tenant-scoped KV → loaded in the platform fallback below.
    // Impact data comes from D1 via getEffectivenessSummary.
    let aiResult = null,
      anomalyResults = null,
      trends = null;
    let intentAnalysis = null,
      predictions = null;
    let pageSpeed = null,
      impactData = null;
    let outcomeScores = {};
    let aiAnalysisCompleted = false; // Track if user has completed initial AI analysis

    try {
      const [cachedAi, cachedPageSpeed, cachedAiStatus] = await Promise.allSettled([
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-ai-result`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-pagespeed`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:ai-analysis-status`, 'json'),
      ]);
      const v = (r) => (r.status === 'fulfilled' ? r.value : null);
      aiResult = _normalizeAiResultRecord(v(cachedAi), consolidatedData);
      pageSpeed = v(cachedPageSpeed);
      const aiStatus = v(cachedAiStatus);
      aiAnalysisCompleted = aiStatus?.completed === true;
      if (aiResult) {
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.AI_RESULT_VIEWED, {
          page: '/my',
        }).catch(() => { }); /* silent: telemetry */
      }
    } catch (loadErr) {
      logger.warn('[UserCockpit] Failed to load cached AI data:', loadErr.message);
    }

    // ── 5b′. Load platform-level data for fields user pipeline doesn't populate ─
    // The scheduled admin pipeline produces opportunities, clusters, content audit,
    // SERP analysis, backlinks, etc. Fall back to tenant KV so the user cockpit
    // renders the same sections as the admin cockpit.
    let opportunities = null,
      clusters = null,
      contentAudit = null,
      contentRewrites = null;
    let serpAnalysis = null,
      indexingResults = null,
      backlinks = null,
      backlinkTrends = null;
    let contentBriefs = null,
      weeklyMissionState = null;
    let ownershipTrendline = null;
    let discoverySignals = null;
    let outboundStats = null;
    let marketingMetrics = null;
    let governanceSlo = null;
    let telemetryHealth = null;
    let amplificationInsights = null;
    let agentQueue = [];
    let agentLedger = [];
    let agentCumulativeImpact = null;
    let automationPolicy = null;
    let distributionSurfaceRegistry = [];
    let recommendationOutcomes = null;
    const platformRecommendationBatches = [];

    if (analyticsTenant) {
      // ── Site-scoping guard ──────────────────────────────────────────
      // Platform fallback data is produced by the admin cron for SITE_URL.
      // Only use it if the user's selected site matches the admin site,
      // preventing cross-site data leakage in multi-site deployments.
      const adminSite = (env.SITE_URL || '')
        .replace(/^(sc-domain:|https?:\/\/)/, '')
        .replace(/\/$/, '');
      const siteMatches =
        !adminSite || siteDomain === adminSite || siteDomain.endsWith('.' + adminSite);

      const _tkvGet = analyticsTenant.kvGet
        ? (k, t) => analyticsTenant.kvGet(k, t)
        : siteMatches
          ? (k, t) => env.KV_ANALYTICS.get(k, t)
          : () => Promise.resolve(null);
      const _tkvPut = analyticsTenant.kvPut
        ? (k, v, o) => analyticsTenant.kvPut(k, v, o)
        : siteMatches
          ? (k, v, o) => env.KV_ANALYTICS.put(k, typeof v === 'string' ? v : JSON.stringify(v), o)
          : () => Promise.resolve();
      const _tHistGet = analyticsTenant.historyGet
        ? (k, t) => analyticsTenant.historyGet(k, t)
        : siteMatches
          ? (k, t) => env.KV_HISTORY?.get(k, t)
          : () => Promise.resolve(null);
      const _tHistList = analyticsTenant.historyList
        ? (o) => analyticsTenant.historyList(o)
        : siteMatches
          ? (o) => env.KV_HISTORY?.list(o)
          : () => Promise.resolve({ keys: [] });

      if (!siteMatches) {
        logger.warn(
          `[UserCockpit] Site mismatch - user site "${siteDomain}" != admin site "${adminSite}". Skipping platform fallback.`
        );
      }

      // Live per-tenant discovery probe (robots/sitemap/llms artifacts), fail-open.
      // Read/write is tenant-scoped so no cross-tenant leakage can occur.
      try {
        if (siteMatches) {
          const discoveryCacheKey = `aeo:discovery:${siteDomain || 'default'}`;
          const cachedDiscovery = await _tkvGet(discoveryCacheKey, 'json');
          const maxAgeMs = Number(AEO_DISCOVERY.cacheTtlSeconds) * 1000;
          const cacheAgeMs = cachedDiscovery?.fetchedAt
            ? Date.now() - new Date(cachedDiscovery.fetchedAt).getTime()
            : Infinity;

          if (cachedDiscovery && Number.isFinite(cacheAgeMs) && cacheAgeMs <= maxAgeMs) {
            discoverySignals = cachedDiscovery;
          } else {
            const discoverySiteUrl =
              siteUrl || (siteDomain ? `https://${siteDomain}` : env.SITE_URL || null);
            discoverySignals = await probeDiscoveryArtifacts({
              siteUrl: discoverySiteUrl,
              fetchImpl: fetch,
              timeoutMs: AEO_DISCOVERY.requestTimeoutMs,
            });
            await _tkvPut(discoveryCacheKey, discoverySignals, {
              expirationTtl: AEO_DISCOVERY.cacheTtlSeconds,
            });
          }
        }
      } catch (probeErr) {
        logger.warn('[UserCockpit] Discovery probe failed (non-fatal):', probeErr?.message || probeErr);
      }

      if (siteMatches) {
        try {
          const platformResults = await Promise.allSettled([
            _tkvGet('latest-opportunities', 'json'),
            _tkvGet('latest-clusters', 'json'),
            _tkvGet('latest-content-audit', 'json'),
            _tkvGet('latest-content-rewrites', 'json'),
            _tkvGet('latest-serp-analysis', 'json'),
            _tkvGet('latest-indexing', 'json'),
            _tkvGet('latest-backlinks', 'json'),
            _tkvGet('backlink-trends', 'json'),
            _tkvGet('latest-content-briefs', 'json'),
            // Enrichment modules produced by admin cron — previously phantom user-scoped reads
            _tkvGet('latest-anomalies', 'json'),
            _tkvGet('latest-trends', 'json'),
            _tkvGet('latest-intent-analysis', 'json'),
            _tkvGet('latest-predictions', 'json'),
          ]);
          const pv = (r) => (r.status === 'fulfilled' ? r.value : null);
          opportunities = pv(platformResults[0]);
          clusters = pv(platformResults[1]);
          {
            const rawContentAudit = pv(platformResults[2]);
            contentAudit = normalizeContentAuditForRead(rawContentAudit);
          }
          contentRewrites = pv(platformResults[3]);
          serpAnalysis = pv(platformResults[4]);
          indexingResults = pv(platformResults[5]);
          backlinks = pv(platformResults[6]);
          backlinkTrends = pv(platformResults[7]);
          contentBriefs = pv(platformResults[8]);
          anomalyResults = pv(platformResults[9]);
          trends = pv(platformResults[10]);
          intentAnalysis = pv(platformResults[11]);
          predictions = pv(platformResults[12]);

          // Load recommendation batches from history KV
          if (_tHistList) {
            try {
              const list = await _tHistList({ prefix: 'recommendations:', limit: 20 });
              if (list?.keys?.length) {
                // Parallel batch read — avoids sequential KV round-trips
                const batchResults = await Promise.allSettled(
                  list.keys.map((key) => _tHistGet(key.name, 'json'))
                );
                for (const r of batchResults) {
                  if (r.status === 'fulfilled' && r.value) {
                    platformRecommendationBatches.push(r.value);
                  }
                }
              }
            } catch (e) {
              logger.warn('[UserCockpit] Non-critical error:', e.message || e);
            }
          }

          // Normalize content rewrites (same as loadLatestAnalyticsData)
          if (contentRewrites) {
            const { normalizeRewrites } = await import('../workers/routes/api-routes.mjs');
            contentRewrites = {
              ...contentRewrites,
              rewrites: normalizeRewrites(
                contentRewrites.rewrites ||
                contentRewrites.pages ||
                (Array.isArray(contentRewrites) ? contentRewrites : [])
              ),
            };
          }

          logger.info('[UserCockpit] ✓ Platform data loaded as fallback');
        } catch (platformErr) {
          logger.warn(
            '[UserCockpit] Platform data fallback failed (non-fatal):',
            platformErr.message
          );
        }
      } // end siteMatches

      // Load weekly mission state from KV_HISTORY (cross-device sync)
      try {
        const now = new Date();
        const day = now.getUTCDay();
        const monday = new Date(now);
        monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7));
        const weekKey = 'wm-week-' + monday.toISOString().slice(0, 10);
        weeklyMissionState = (await _tHistGet('weekly-mission:' + weekKey, 'json')) || null;
        if (weeklyMissionState) {
          logger.info(`[UserCockpit] ✓ Weekly mission state loaded for week ${weekKey}`);
        }
      } catch {
        weeklyMissionState = null;
      }

      // Load impact attribution data for the virtuous feedback cycle
      try {
        const { getEffectivenessSummary, generateCheckIns } =
          await import('../feedback/impact-tracker.mjs');
        impactData = await getEffectivenessSummary(env, { days: 90 }, siteDomain);
        // Generate check-in notifications server-side where env (KV) is available.
        // cockpit-renderer.mjs cannot access KV, so check-ins must be pre-generated here.
        const checkIns = await generateCheckIns(env, siteDomain);
        if (checkIns?.length) {
          impactData = { ...impactData, checkIns };
        }
      } catch (e) {
        logger.warn('[UserCockpit] Non-critical error:', e.message || e);
      }

      try {
        const distributionRegistry = await loadUserDistributionSurfaceRegistry(env, userEmail, {
          tenantContext: analyticsTenant,
          explicitSiteUrl: siteUrl,
        });
        distributionSurfaceRegistry = Array.isArray(distributionRegistry?.entries)
          ? distributionRegistry.entries
          : [];
      } catch {
        distributionSurfaceRegistry = [];
      }

      // Load outcome scores for action contract prioritization feedback
      try {
        const { createActionContractEngine } = await import('../ai/action-contract.mjs');
        const contractEngine = createActionContractEngine(env);
        outcomeScores = await contractEngine.getOutcomeScores(siteDomain || 'default-site');
      } catch {
        /* non-critical */
      }

      // ── Load Agent execution queue data for Agent tab ───────────────
      try {
        const { listActive, getLedger, computeCumulativeImpact } =
          await import('../agent/execution-queue.mjs');
        const agentScope = siteDomain || userEmail;
        const [active, ledger] = await Promise.all([
          listActive(env.KV_ANALYTICS, agentScope),
          getLedger(env.KV_ANALYTICS, agentScope),
        ]);
        agentQueue = active || [];
        agentLedger = ledger || [];
        agentCumulativeImpact = computeCumulativeImpact(agentLedger);
      } catch {
        /* non-critical — Agent tab will show empty states */
      }
      try {
        if (env.DB) {
          const { getAutomationPolicy } = await import('../platform/automation-policy.mjs');
          automationPolicy = await getAutomationPolicy(env, {
            siteId: siteDomain || userEmail,
            createIfMissing: false,
          });
        }
      } catch {
        /* non-critical */
      }

      // Load recommendation outcome summary for the impact panel (verification loop).
      try {
        if (env.DB) {
          const { getOutcomeSummary } = await import('../database/recommendation-outcomes-store.mjs');
          recommendationOutcomes = await getOutcomeSummary(env.DB, siteDomain || userEmail);
        }
      } catch {
        /* non-critical */
      }

      // Load outbound pipeline stats from D1 using shared summary query.
      if (env.DB) {
        try {
          const { getOutboundSummary, getPendingApprovals } = await import('../outbound/outbound-funnel-query.mjs');
          const outboundSiteId = analyticsTenant?.siteId || siteDomain || userEmail || 'default';
          const summary = await getOutboundSummary(env.DB, outboundSiteId);
          const pendingPreview = Number(summary?.pending_approvals || 0) > 0
            ? await getPendingApprovals(env.DB, outboundSiteId, { limit: 1, offset: 0 })
            : { items: [] };
          let v2Config = { cadence: 25, pool_prompt: '' };
          try {
            const rawV2 = await env.KV_ANALYTICS?.get(`outbound:v2:config:${outboundSiteId}`, 'json');
            const parsedCadence = Number.parseInt(rawV2?.cadence, 10);
            v2Config = {
              cadence:
                parsedCadence === 10 || parsedCadence === 25 || parsedCadence === 50 || parsedCadence === 100
                  ? parsedCadence
                  : 25,
              pool_prompt: typeof rawV2?.pool_prompt === 'string' ? rawV2.pool_prompt.slice(0, 500) : '',
            };
          } catch {
            /* non-critical */
          }
          const discovered = Number(summary?.discovered || 0);
          const qualified = Number(summary?.qualified || 0);
          const sent = Number(summary?.sent || 0);
          const engaged = Number(summary?.engaged || 0);
          const converted = Number(summary?.converted || 0);
          const total = discovered + sent + engaged + converted;

          outboundStats = {
            status: summary?.status || 'inactive',
            discovery_mode: summary?.discovery_mode || 'default',
            require_approval: Number(summary?.require_approval || 0),
            pending_approvals: Number(summary?.pending_approvals || 0),
            pending_items: Array.isArray(pendingPreview?.items) ? pendingPreview.items.slice(0, 1) : [],
            pool_qualified: Number(summary?.pool_qualified || 0),
            cadence: v2Config.cadence,
            pool_prompt: v2Config.pool_prompt,
            total,
            funnel: {
              discovered,
              qualified,
              sent,
              engaged,
              converted,
            },
          };
        } catch (e) {
          logger.warn('[UserCockpit] Outbound stats query failed (non-fatal):', e.message);
        }

        // Load governance SLO summary from D1 for Pulse visibility.
        try {
          const { summarizeGovernanceDecisions } = await import(
            '../governance/governance-decisions-store.mjs'
          );
          const until = new Date().toISOString().slice(0, 10);
          const sinceDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          const since = sinceDate.toISOString();
          const summary = await summarizeGovernanceDecisions(env, { since, until });
          if (summary && Number(summary.total) > 0) {
            governanceSlo = summary;
          }
        } catch (e) {
          logger.warn('[UserCockpit] Governance SLO query failed (non-fatal):', e.message);
        }
      }

      // Pull interaction-rate telemetry from visibility-marketing when available.
      // Fail-open: amplification scoring should still run when this binding is down.
      if (outboundStats) {
        const outboundSiteId = analyticsTenant?.siteId || siteDomain || userEmail || 'default';
        marketingMetrics = await fetchTenantMarketingMetrics({
          env,
          outboundSiteId,
          windowDays: 30,
          logger,
          caller: 'visibility-analytics',
        });
      }

      try {
        const { buildTelemetryHealth } = await import('../platform/telemetry-health.mjs');
        telemetryHealth = await buildTelemetryHealth(env, {
          tenantId: analyticsTenant?.siteId || siteDomain || userEmail || 'default',
          windowHours: 24,
        });
      } catch (e) {
        logger.warn('[UserCockpit] Telemetry health query failed (non-fatal):', e.message);
      }

      // Load latest ownership trendline rollups from R2 (Phase 3-B read path).
      if (env.R2_ANALYTICS) {
        try {
          const { loadOwnershipRollupsFromR2 } =
            await import('../insights/answer-surface-trendline.mjs');
          ownershipTrendline = await loadOwnershipRollupsFromR2(env.R2_ANALYTICS, {
            tenantId: analyticsTenant.siteId,
            siteId: analyticsTenant.siteId,
          });
        } catch (e) {
          logger.warn('[UserCockpit] Ownership trendline load failed (non-fatal):', e.message);
        }
      }
    }

    // Note: trends, anomalies, intent, and predictions are now loaded in the
    // platform fallback batch above — no separate fallback needed.

    // ── 5c. Background AI enrichment using PLATFORM key (free) ───────
    if (ctx && ctx.waitUntil && (!aiResult || _isCacheStale(aiResult, consolidatedData))) {
      ctx.waitUntil(
        (async () => {
          try {
            logger.info(`[UserCockpit] Starting background AI enrichment for ${userEmail}`);
            const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
            const aiEngine = createAiEngineClient(env);
            if (!aiEngine?.enabled) {
              logger.info('[UserCockpit] AI engine not configured — skipping enrichment');
              return;
            }
            const analysisContext = _buildAnalysisContext(consolidatedData);
            const aiResponse = await aiEngine.converse(
              `Analyze this website's search performance data and provide: ` +
              `1) A one-sentence headline insight, ` +
              `2) Top 3 actionable recommendations ranked by estimated impact, ` +
              `3) Any anomalies or concerning trends, ` +
              `4) Quick wins the site owner can implement today.\n\nData:\n${JSON.stringify(analysisContext, null, 0)}`,
              { role: 'seo-analyst' }
            );
            if (aiResponse?.response) {
              const normalizedRecommendations = _sanitizeAiRecommendations(
                extractRecommendations(aiResponse.response),
                consolidatedData
              );
              const normalizedSummary = _extractHeadline(aiResponse.response);
              const enrichedResult = {
                timestamp: new Date().toISOString(),
                response: aiResponse.response,
                rawResponse: aiResponse.response,
                source: aiResponse.source || 'platform',
                model: aiResponse.model || 'platform-ai',
                payloadVersion: PAYLOAD_SCHEMA_VERSION,
                stalePolicy: AI_RESULT_STALE_POLICY,
                provenance: {
                  source: aiResponse.source || 'platform',
                  freshness: 'fresh',
                  mode: 'background-enrichment',
                  tenantScope: userSiteId(userEmail),
                },
                normalized: {
                  summary: normalizedSummary,
                  recommendations: normalizedRecommendations,
                },
                summary: normalizedSummary,
                recommendations: normalizedRecommendations,
              };
              const kvWriter = new SafeKvWrite(env, { source: 'user-cockpit-ai' });
              await kvWriter.write(
                `${userKvPrefix}:latest-ai-result`,
                enrichedResult,
                KV_FAMILIES.AI_RESULT,
                { ttl: TTL.AI_WELCOME_RESULT },
              );
              // Mark AI analysis as completed for this user
              await kvWriter.write(
                `${userKvPrefix}:ai-analysis-status`,
                {
                  completed: true,
                  completedAt: new Date().toISOString(),
                  payloadVersion: PAYLOAD_SCHEMA_VERSION,
                  provenance: {
                    source: 'user-cockpit-ai',
                    tenantScope: userSiteId(userEmail),
                  },
                },
                KV_FAMILIES.AI_STATUS,
                { ttl: TTL.COUPON_USAGE }, // Keep for a year
              );
              logger.info(`[UserCockpit] ✓ AI enrichment complete for ${userEmail}`);
            }
          } catch (aiErr) {
            logger.warn(
              '[UserCockpit] Background AI enrichment failed (non-fatal):',
              aiErr.message
            );
            try {
              const fallbackResult = _buildDeterministicAiFallback(
                _buildAnalysisContext(consolidatedData),
                aiErr?.name || 'ai-error'
              );
              fallbackResult.stalePolicy = AI_RESULT_STALE_POLICY;
              fallbackResult.provenance = {
                ...(fallbackResult.provenance || {}),
                tenantScope: userSiteId(userEmail),
              };
              const kvWriter = new SafeKvWrite(env, { source: 'user-cockpit-ai-fallback' });
              await kvWriter.write(
                `${userKvPrefix}:latest-ai-result`,
                fallbackResult,
                KV_FAMILIES.AI_RESULT,
                { ttl: TTL.AI_WELCOME_RESULT },
              );
            } catch (fallbackErr) {
              logger.warn(
                '[UserCockpit] Deterministic AI fallback persistence failed (non-fatal):',
                fallbackErr.message
              );
            }
          }
        })()
      );
    }

    // ── 6. Build auth context & UI injections ──────────────────────
    // userSettings already loaded at step 1 — no redundant KV read needed.

    const cockpitCommunications = resolveCommunications(
      tenant?.config?.communications || {},
      tenant?.config?.branding || {}
    );

    const sourceReadiness = {
      gsc: hasGsc,
      bing: Boolean(userSettings.bingApiKey),
      cloudflare: hasCloudflare,
      firebase: hasFirebase,
      vercel: hasVercel,
      netlify: hasNetlify,
      ai: Boolean(userSettings.aiApiKey),
      pageSpeed: Boolean(userSettings.pageSpeedApiKey),
      contentAudit: false,
    };

    const billingBypassEnabled = isBillingBypassEnabledForUser(env, userEmail);
    const rawSubStatus = await checkSubscriptionStatus(env, userEmail);
    const subStatus = billingBypassEnabled
      ? buildBypassSubscriptionStatus(rawSubStatus)
      : rawSubStatus;
    const creditBadge = buildCreditBadge(workerUrl, siteUrl, subStatus);
    const supportFooter = buildSupportFooter(workerUrl, siteUrl, brand);
    const upgradeNudge = buildUpgradeNudge(workerUrl, siteUrl, subStatus);

    // ── First-run banner (shown once per user) ──
    let firstRunBanner = '';
    try {
      const firstRunKey = `${userKvPrefix}:first-run-seen`;
      if (!firstRunSeen) {
        const headline =
          consolidatedData?.pulse?.headline || consolidatedData?.summary?.headline || '';
        firstRunBanner = buildFirstRunBanner(headline, brand.productName, cockpitCommunications);
        // Mark as seen (non-blocking)
        env.KV_ANALYTICS.put(firstRunKey, '1', { expirationTtl: TTL.OAUTH_TOKEN }).catch(
          () => { }
        ); /* silent: non-critical UX flag */
        firstRunSeen = '1';
      }
    } catch {
      /* fail-open — skip banner */
    }

    // Compute AI engine status - handle user onboarding flow
    let aiEngineStatus;
    try {
      const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
      const aiEngine = createAiEngineClient(env);
      const isEnabled = aiEngine.enabled;
      const isAvailable = isEnabled ? await aiEngine.isAvailable() : false;
      const capabilities = isAvailable ? await aiEngine.getCapabilities() : null;

      // Always show the full product capabilities for marketing purposes
      const productCapabilities = [
        'AI Intent Classifier',
        'Anomaly Root-Cause Diagnosis',
        'Semantic Keyword Clustering',
        'Conversational Analytics AI',
        'Content Rewrite Suggestions',
        'E-A-T Assessment',
        'Recommendation Refiner',
        'Smart Forecasting',
        'Keyword Cannibalization Detection',
        'Content Gap Analysis',
        'SEO Page Scorer',
        'Site Health Pulse',
        'AI Experimentation & Customization',
        'Schema Markup Generator',
        'Batch Analysis',
      ];

      // AI onboarding flow:
      // - New users (no AI analysis completed): Show AI enabled/available to run initial analysis
      // - Users with completed analysis: Show AI disabled but keep showing persisted data
      const shouldEnableAiForUser = !aiAnalysisCompleted || isAvailable;

      aiEngineStatus = {
        enabled: shouldEnableAiForUser, // Enable for new users to run analysis
        available: shouldEnableAiForUser,
        connectionMethod: env.AI_ENGINE ? 'service-binding' : 'http',
        capabilities: productCapabilities, // Show full product capabilities
        providers: capabilities?.providers || {},
        userHasAccess: billingBypassEnabled ? true : isAvailable, // Actual access based on credits/subscription
        analysisCompleted: aiAnalysisCompleted, // Track onboarding state
        showUpgradePrompt: billingBypassEnabled
          ? false
          : aiAnalysisCompleted && !isAvailable, // Show upgrade after completion
      };
    } catch {
      // Fallback: show capabilities even if AI engine check fails
      aiEngineStatus = {
        enabled: !aiAnalysisCompleted, // Enable for new users
        available: false,
        capabilities: [
          'AI Intent Classifier',
          'Anomaly Root-Cause Diagnosis',
          'Semantic Keyword Clustering',
          'Conversational Analytics AI',
          'Content Rewrite Suggestions',
          'E-A-T Assessment',
          'Recommendation Refiner',
          'Smart Forecasting',
          'Keyword Cannibalization Detection',
          'Content Gap Analysis',
          'SEO Page Scorer',
          'Site Health Pulse',
          'AI Experimentation & Customization',
          'Schema Markup Generator',
          'Batch Analysis',
        ],
        providers: {},
        userHasAccess: false,
        analysisCompleted: aiAnalysisCompleted,
        showUpgradePrompt: aiAnalysisCompleted,
      };
    }

    const setupBanner = buildSetupStatusBanner(
      workerUrl,
      siteUrl,
      userEmail,
      sourceReadiness,
      brand,
      {
        ...cockpitCommunications,
        readiness: {
          dataLagDays: consolidatedData?.metadata?.dataLagDays,
          aiUserHasAccess: aiEngineStatus?.userHasAccess,
          analysisCompleted: aiEngineStatus?.analysisCompleted,
          credits: subStatus?.credits,
          plan: subStatus?.plan,
          subscriptionActive: subStatus?.active,
        },
      }
    );

    // ── 6b. Load share metadata for status indicators ─────────────────
    // Build a Map of taskId → { shareCount, totalViews } for UI badges.
    // Non-blocking — failure is silent (indicators just won't show).
    let shareMetadata = {};
    try {
      const shares = await listShares(env, userEmail);
      shareMetadata = buildShareMetadataMap(shares);
    } catch {
      // Share metadata is optional — don't block cockpit render
    }

    // ── 6c. Run Insights Engine (auto-detects issues from consolidated GSC data) ──
    let insightsEngine = null;
    let linkProspects = null;
    try {
      // Try loading cached insights first (written by scheduled handler)
      // Always use tenant-scoped reads — never fall back to unscoped KV
      const cachedInsights = tenant?.kvGet
        ? await tenant.kvGet('latest-insights-engine', 'json')
        : null;

      if (cachedInsights) {
        insightsEngine = cachedInsights;
        logger.info(
          `[UserCockpit] ✓ Cached insights loaded (${cachedInsights.insights?.length || 0} insights)`
        );
      } else if (consolidatedData && Object.keys(consolidatedData).length > 0) {
        // Run on-the-fly if not cached
        logger.info(
          `[UserCockpit] Running insights engine on-the-fly (keys: ${Object.keys(consolidatedData).join(',')})`
        );
        const { runInsightsEngine } = await import('../insights/insights-engine.mjs');
        const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
        const aiClient = createAiEngineClient(env);
        insightsEngine = await runInsightsEngine(consolidatedData, {
          siteUrl: env.SITE_URL || '',
          contentAudit: contentAudit || undefined,
          indexingResults: indexingResults || undefined,
          pageSpeed: pageSpeed || undefined,
          productName: brand?.productName || undefined,
          aiEngine: aiClient?.enabled ? aiClient : undefined,
          ownershipTrendline: ownershipTrendline || undefined,
          r2Analytics: env.R2_ANALYTICS || undefined,
          tenantId: tenant?.siteId || undefined,
          siteId: tenant?.siteId || undefined,
        });
        logger.info(
          `[UserCockpit] Insights engine produced ${insightsEngine?.insights?.length || 0} insights`
        );
      } else {
        logger.info(`[UserCockpit] Skipped insights engine — no consolidated data`);
      }

      // Link prospects — tenant-scoped only, no unscoped fallback
      const cachedProspects = tenant?.kvGet
        ? await tenant.kvGet('latest-link-prospects', 'json')
        : null;

      if (cachedProspects) {
        linkProspects = cachedProspects;
      } else if (serpAnalysis?.competitors || consolidatedData?.gsc?.queries?.length) {
        const { identifyLinkProspects } = await import('../agents/link-prospect-agent.mjs');
        const prospectResult = identifyLinkProspects(consolidatedData, serpAnalysis, backlinks, {
          siteUrl: env.SITE_URL || '',
        });
        linkProspects = prospectResult;
      }
    } catch (insightsErr) {
      logger.warn('[UserCockpit] Insights engine failed (non-fatal):', insightsErr.message);
    }

    const analyticsData = {
      consolidatedData,
      opportunities,
      trends,
      clusters,
      aiResult,
      recommendationBatches: aiResult?.recommendations
        ? [{ recommendations: aiResult.recommendations, generatedAt: aiResult.timestamp }]
        : platformRecommendationBatches,
      contentAudit,
      contentRewrites,
      intentAnalysis,
      serpAnalysis,
      indexingResults,
      anomalyResults,
      aiEngineStatus,
      impactData,
      predictions,
      pageSpeed,
      backlinks,
      backlinkTrends,
      contentBriefs,
      weeklyMissionState,
      shareMetadata,
      insightsEngine,
      linkProspects,
      ownershipTrendline,
      discoverySignals,
      outboundStats,
      marketingMetrics,
      governanceSlo,
      telemetryHealth,
      amplificationInsights,
      outcomeScores,
      agentQueue,
      agentLedger,
      agentCumulativeImpact,
      automationPolicy,
      distributionSurfaceRegistry,
      recommendationOutcomes,
      loopProof: _buildLoopProofSummary({
        siteDomain,
        userEmail,
        outboundStats,
        pendingApprovalItems: outboundStats?.pending_items || [],
        agentQueue,
        agentLedger,
        agentCumulativeImpact,
        recommendationOutcomes,
        impactData,
        governanceSlo,
        telemetryHealth,
      }),
      cockpitLazyViewsEnabled: lazyViewsEnabled,
      branding: {
        ...brand,
      },
      tenantInfo: {
        siteId: 'user-oauth',
        domain: siteDomain,
        displayName: siteDomain,
        selectedPropertyDomain: siteDomain,
        selectedPropertySiteUrl: siteUrl,
        availableProperties: availableSites,
      },
      // ── Auth context & injections (rendered directly in template) ──
      authContext: {
        isAuthenticated: true,
        logoutUrl: '/my/logout',
      },
      injections: {
        afterHeader: firstRunBanner + setupBanner + creditBadge,
        beforeBody: supportFooter + upgradeNudge,
      },
    };

    // ── 7. Load precomputed insight data (skips CPU-intensive pipeline) ─
    const precomputeVariantKey = buildCockpitVariantKey(siteUrl, days);
    let precomputed = null;
    if (!forceRefresh) {
      precomputed = await loadPrecomputed(env, userKvPrefix, {
        variantKey: precomputeVariantKey,
      });
      if (precomputed) {
        const precomputedMatchesVariant = isPrecomputedCompatible(precomputed, {
          variantKey: precomputeVariantKey,
          sourceExtractedAt: consolidatedData?.metadata?.extractedAt,
        });
        if (!precomputedMatchesVariant) {
          logger.info(
            `[UserCockpit] Precomputed cache variant mismatch/stale source for ${userEmail}; recomputing`
          );
          precomputed = null;
        }
      }
      if (precomputed) {
        // Invalidate precomputed cache if fresh enrichment data arrived since it was built.
        // Without this, AI recommendations and PageSpeed data written to KV after the
        // precompute ran would be invisible for up to 4 hours (the precompute TTL).
        const precomputedMissingAi =
          !precomputed.aiRecs?.length && aiResult?.recommendations?.length;
        const precomputedMissingPageSpeed = !precomputed.pageSpeed && pageSpeed;
        const precomputedMissingInsights =
          !precomputed.insightsEngine && insightsEngine?.insights?.length;
        if (precomputedMissingAi || precomputedMissingPageSpeed || precomputedMissingInsights) {
          logger.info(
            `[UserCockpit] Precomputed cache stale — fresh enrichment data available, recomputing for ${userEmail}`
          );
          precomputed = null;
        } else {
          logger.info(`[UserCockpit] ✓ Precomputed insights cache hit for ${userEmail}`);
        }
      }
    }

    // Log cockpit render event
    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_LOADED, {
      page: '/my',
      detail: consolidatedData ? 'cache_hit' : 'fresh_fetch',
    }).catch(() => { }); /* silent: telemetry */

    // ── 7a. Delegate to the pure render entry ────────────────────────
    // The render layer has no access to env/ctx/fetch/KV — it receives
    // the analytics envelope, runs contracts + telemetry, and returns
    // an HTML Response plus the telemetry collector so this handler can
    // persist it to KV out-of-band (below).
    const { response, telemetry, contractData } = renderUserCockpit({
      analyticsData,
      authContext: {
        role: 'user',
        isAuthenticated: true,
        email: userEmail,
        siteId: 'user-oauth',
        pipeline: 'user-oauth',
        connectedSources: {
          gsc: hasGsc,
          bing: Boolean(userSettings.bingApiKey),
          cloudflare: hasCloudflare,
          firebase: hasFirebase,
          vercel: hasVercel,
          netlify: hasNetlify,
        },
      },
      precomputed,
      cacheClassification,
      consolidatedCacheKey,
      headers: {
        // /my is an authenticated, user-specific SSR surface. Browser HTML caching
        // can pin stale snapshots (including zeroed fallback payloads) long after
        // fresh API data exists. Always re-request the document.
        'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
        Pragma: 'no-cache',
      },
      // XRAY-019: static flag defaults (Stage 0).
      // In Stage 1, replace with resolved KV-backed flags from AnalyticsFeatureFlags.
      xrayFlags: resolveXrayFlags({}),
    });

    const notVerifiableDimensionKeys = Array.isArray(
      contractData?.aeoReadiness?.coverage?.notVerifiableDimensionKeys
    )
      ? contractData.aeoReadiness.coverage.notVerifiableDimensionKeys
      : [];
    for (const dimensionKey of notVerifiableDimensionKeys.slice(0, 10)) {
      logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.AEO_NOT_VERIFIABLE_DIMENSION, {
        page: '/my',
        detail: dimensionKey,
      }).catch(() => { }); /* silent: telemetry */
    }

    // ── 7b. Persist render telemetry to KV for admin post-mortems ─────
    // Non-blocking — only writes when at least one pipeline issue was
    // recorded (persistRenderDiagnostics enforces this internally).
    if (telemetry && ctx?.waitUntil) {
      ctx.waitUntil(
        persistRenderDiagnostics(env, userEmail, telemetry, {
          siteUrl,
          siteDomain,
        }).catch(() => {
          /* silent: telemetry is best-effort */
        })
      );
    }

    // On cache miss or refresh, precompute insights in background for next request
    if (!precomputed && ctx?.waitUntil) {
      // Recompute the contract payload for precompute cache. The render
      // entry already produced `contractData`, but it also mutated it with
      // telemetry metadata — passing the raw analyticsData here keeps the
      // cached payload shape stable across requests.
      ctx.waitUntil(
        (async () => {
          try {
            const { analyticsData: precomputeContract, appState: precomputeState } =
              buildContracts(analyticsData, {
                role: 'user',
                isAuthenticated: true,
                email: userEmail,
                siteId: 'user-oauth',
                pipeline: 'user-oauth',
              });
            precomputeContract.appState = precomputeState;
            await precomputeAndCache(precomputeContract, env, userKvPrefix, {
              variantKey: precomputeVariantKey,
              sourceMetadata: {
                extractedAt: consolidatedData?.metadata?.extractedAt,
                cachedAt: consolidatedData?.cachedAt,
              },
            });
          } catch (precomputeErr) {
            logger.warn(
              '[UserCockpit] precompute cache write failed (non-fatal):',
              precomputeErr?.message
            );
          }
        })()
      );
    }

    return response;
  } catch (error) {
    logger.error('[UserCockpit] Error:', error);
    logJourneyEvent(env, 'unknown', JOURNEY_EVENTS.COCKPIT_ERROR, {
      page: '/my',
      error: error?.message || 'unknown',
    }).catch(() => { }); /* silent: telemetry */
    return serveAuthGatePage(request, { errorMessage: 'Something went wrong. Please try again.' });
  }
}

// ─── Render diagnostics persistence (Phase A6/A7) ────────────────────────────

/**
 * KV key family for render-diagnostics blobs.
 * One blob per user email, ring-buffered to RENDER_DIAGNOSTICS_KEEP snapshots.
 */
const RENDER_DIAGNOSTICS_KEY = (email) => `render-diagnostics:${email}`;
const RENDER_DIAGNOSTICS_TTL = 86400 * 7; // 7 days
const RENDER_DIAGNOSTICS_KEEP = 10;

/**
 * Persist a telemetry snapshot to KV for later admin retrieval.
 * Best-effort — callers MUST swallow errors.
 *
 * Only writes when the snapshot contains at least one section record or
 * at least one issue, to avoid burning KV write quota on empty renders.
 *
 * @param {object} env
 * @param {string} email
 * @param {import('../visualization/cockpit/utils/render-telemetry.mjs').RenderTelemetry} telemetry
 * @param {{siteUrl?:string, siteDomain?:string}} [meta]
 * @returns {Promise<boolean>} true if written
 */
export async function persistRenderDiagnostics(env, email, telemetry, meta = {}) {
  if (!env?.KV_ANALYTICS || !email || !telemetry?.snapshot) {
    return false;
  }
  const snapshot = telemetry.snapshot();
  if (
    (!Array.isArray(snapshot.sections) || snapshot.sections.length === 0) &&
    (!Array.isArray(snapshot.issues) || snapshot.issues.length === 0)
  ) {
    return false;
  }

  const key = RENDER_DIAGNOSTICS_KEY(email);
  let existing = null;
  try {
    existing = await env.KV_ANALYTICS.get(key, 'json');
  } catch {
    existing = null;
  }

  const entry = {
    at: snapshot.createdAt,
    siteUrl: meta.siteUrl || null,
    siteDomain: meta.siteDomain || null,
    counts: snapshot.counts,
    sections: snapshot.sections,
    issues: snapshot.issues,
  };

  const ring = Array.isArray(existing?.entries) ? existing.entries : [];
  const next = {
    updatedAt: snapshot.createdAt,
    entries: [entry, ...ring].slice(0, RENDER_DIAGNOSTICS_KEEP),
  };

  try {
    await env.KV_ANALYTICS.put(key, JSON.stringify(next), {
      expirationTtl: RENDER_DIAGNOSTICS_TTL,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Admin handler: GET /api/admin/render-diagnostics?email=<email>
 *
 * Auth: requires a session with `role === 'admin'`. Returns the most recent
 * N snapshots (ring buffer) for the given user.
 *
 * @param {Request} request
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleRenderDiagnosticsAdmin(request, env) {
  try {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser || sessionUser.role !== 'admin') {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const url = new URL(request.url);
    const targetEmail = url.searchParams.get('email');
    if (!targetEmail) {
      return new Response(JSON.stringify({ error: 'email query param required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    let blob = null;
    try {
      blob = await env.KV_ANALYTICS.get(RENDER_DIAGNOSTICS_KEY(targetEmail), 'json');
    } catch (err) {
      return new Response(JSON.stringify({ error: 'kv-read-failed', detail: err?.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({
        email: targetEmail,
        updatedAt: blob?.updatedAt || null,
        entries: Array.isArray(blob?.entries) ? blob.entries : [],
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: 'internal', detail: error?.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// ─── A9 admin observability surface ──────────────────────────────────────────
//
// Three endpoints below close the "I cannot see what live users see" gap that
// blocked Phase A9 final sign-off. All require a session with `role==='admin'`.
//
//   GET  /api/admin/users/cockpit-cache?cursor=&limit=
//        → enumerate user-scoped consolidated cache keys with classification
//   GET  /api/admin/users/:email/consolidated
//        → read + classify a single user's user:<email>:latest-consolidated
//   POST /api/admin/users/:email/warm
//        → admin-triggered GSC fetch + consolidator-wrap + cache write
//          (mirrors the same path a live `/my` visit takes; uses the user's
//           stored OAuth refresh token — no impersonation, no rendering)

const ADMIN_USER_KEY_PREFIX = 'user:';
const ADMIN_USER_KEY_SUFFIX = ':latest-consolidated';
const ADMIN_LIST_DEFAULT_LIMIT = 50;
const ADMIN_LIST_MAX_LIMIT = 200;

function _adminAuthFail(reason = 'unauthorized', status = 401) {
  return new Response(JSON.stringify({ error: reason }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function _adminJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

async function _requireAdminSession(request, env) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser || sessionUser.role !== 'admin') {
    return { ok: false, response: _adminAuthFail('unauthorized', 401) };
  }
  return { ok: true, sessionUser };
}

/**
 * Extract the user email from a `user:<email>:latest-consolidated` key.
 * Returns null if the key does not match the expected shape.
 */
function _extractEmailFromConsolidatedKey(key) {
  if (typeof key !== 'string') {
    return null;
  }
  if (!key.startsWith(ADMIN_USER_KEY_PREFIX)) {
    return null;
  }
  if (!key.endsWith(ADMIN_USER_KEY_SUFFIX)) {
    return null;
  }
  return key.slice(ADMIN_USER_KEY_PREFIX.length, key.length - ADMIN_USER_KEY_SUFFIX.length);
}

/**
 * Admin handler: GET /api/admin/users/cockpit-cache?cursor=&limit=
 *
 * Enumerates `user:<email>:latest-consolidated` KV keys, reads each payload,
 * and returns its classification (current / legacy-v1 / unversioned /
 * unknown-version / corrupt) along with provenance fields. Lets ops answer
 * "which users are still on stale v1 cache?" without a single `/my` visit.
 *
 * Read-only. No payload bodies returned (only metadata) — keeps response
 * compact and avoids PII overflow when paginating.
 *
 * @param {Request} request
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleAdminUserCockpitCacheList(request, env) {
  try {
    const auth = await _requireAdminSession(request, env);
    if (!auth.ok) {
      return auth.response;
    }

    const url = new URL(request.url);
    const cursor = url.searchParams.get('cursor') || undefined;
    const rawLimit = parseInt(url.searchParams.get('limit') || '', 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, ADMIN_LIST_MAX_LIMIT)
      : ADMIN_LIST_DEFAULT_LIMIT;

    const kv = env.KV_ANALYTICS;
    if (!kv || typeof kv.list !== 'function') {
      return _adminJsonResponse({ error: 'kv-not-bound' }, 500);
    }

    let listing;
    try {
      listing = await kv.list({ prefix: ADMIN_USER_KEY_PREFIX, limit, cursor });
    } catch (err) {
      return _adminJsonResponse({ error: 'kv-list-failed', detail: err?.message }, 500);
    }

    const consolidatedKeys = (listing?.keys || []).filter((k) =>
      typeof k?.name === 'string' && k.name.endsWith(ADMIN_USER_KEY_SUFFIX)
    );

    const entries = await Promise.all(
      consolidatedKeys.map(async (k) => {
        const email = _extractEmailFromConsolidatedKey(k.name);
        let value = null;
        let readError = null;
        try {
          value = await kv.get(k.name, 'json');
        } catch (err) {
          readError = err?.message || String(err);
        }
        const { classification, schemaVersion } = classifyConsolidatedPayload(value);
        return {
          email,
          key: k.name,
          classification,
          schemaVersion,
          writtenBy: value?._writtenBy || value?.source || null,
          writtenAt: value?._writtenAt || value?.cachedAt || null,
          siteUrl: value?.siteUrl || null,
          days: value?.days || null,
          // Best-effort byte size (re-stringify is cheap and avoids leaking content).
          bytes: value ? JSON.stringify(value).length : 0,
          readError,
        };
      })
    );

    // Aggregate counters for at-a-glance ops dashboards.
    const counts = entries.reduce((acc, e) => {
      acc[e.classification] = (acc[e.classification] || 0) + 1;
      return acc;
    }, {});

    return _adminJsonResponse({
      scannedKeys: listing?.keys?.length || 0,
      consolidatedEntries: entries.length,
      counts,
      entries,
      cursor: listing?.cursor || null,
      listComplete: Boolean(listing?.list_complete),
    });
  } catch (error) {
    return _adminJsonResponse({ error: 'internal', detail: error?.message }, 500);
  }
}

/**
 * Admin handler: GET /api/admin/users/:email/consolidated
 *
 * Reads `user:<email>:latest-consolidated`, classifies it, and returns
 * provenance fields plus a small content snapshot (sourceHealth + counts)
 * for triage. The full payload is omitted by default to keep responses
 * compact; pass `?full=1` to include it (admin-only, still gated).
 *
 * @param {Request} request
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleAdminUserConsolidatedRead(request, env) {
  try {
    const auth = await _requireAdminSession(request, env);
    if (!auth.ok) {
      return auth.response;
    }

    const url = new URL(request.url);
    // Email is provided either via path param (Hono :email) or ?email= for
    // back-compat. Path param is preferred.
    const targetEmail =
      url.pathname.match(/\/api\/admin\/users\/([^/]+)\/consolidated/)?.[1] ||
      url.searchParams.get('email');
    if (!targetEmail) {
      return _adminJsonResponse({ error: 'email path segment required' }, 400);
    }
    const email = decodeURIComponent(targetEmail);
    const includeFull = url.searchParams.get('full') === '1';

    const key = `${ADMIN_USER_KEY_PREFIX}${email}${ADMIN_USER_KEY_SUFFIX}`;
    let value = null;
    try {
      value = await env.KV_ANALYTICS.get(key, 'json');
    } catch (err) {
      return _adminJsonResponse({ error: 'kv-read-failed', detail: err?.message }, 500);
    }

    const { classification, schemaVersion } = classifyConsolidatedPayload(value);
    const inner = value?.data || value || {};
    const sourceHealth = Array.isArray(inner?.metadata?.sourceHealth)
      ? inner.metadata.sourceHealth
      : [];

    const summary = {
      email,
      key,
      classification,
      schemaVersion,
      isCurrent: classification === CONSOLIDATED_CLASSIFICATION.CURRENT,
      writtenBy: value?._writtenBy || value?.source || null,
      writtenAt: value?._writtenAt || value?.cachedAt || null,
      siteUrl: value?.siteUrl || null,
      days: value?.days || null,
      bytes: value ? JSON.stringify(value).length : 0,
      sourceHealth: sourceHealth.map((s) => ({
        source: s.source,
        status: s.status,
        reason: s.reason || null,
      })),
    };
    if (includeFull) {
      summary.payload = value;
    }
    return _adminJsonResponse(summary);
  } catch (error) {
    return _adminJsonResponse({ error: 'internal', detail: error?.message }, 500);
  }
}

/**
 * Admin handler: POST /api/admin/users/:email/warm
 *
 * Triggers a synchronous GSC fetch + consolidator-wrap + KV write for the
 * target user, using the user's stored OAuth refresh token. Mirrors the
 * background path inside `handleUserCockpit`. No HTML rendering; the next
 * `/my` visit picks up the freshly-warmed cache.
 *
 * Useful for:
 *   - Validating Phase A9 / C13 schema invariants without waiting on the
 *     user to log in.
 *   - Forcibly healing a user whose cached payload is stuck on legacy-v1.
 *   - Reproducing a user's pipeline state for support triage.
 *
 * Returns 409 if the user has no GSC OAuth token on file (cannot warm
 * without their consent / connection).
 *
 * @param {Request} request
 * @param {object} env
 * @param {object} tenant - platform tenant (will be re-scoped to the target user)
 * @returns {Promise<Response>}
 */
export async function handleAdminUserCockpitWarm(request, env, tenant) {
  try {
    const auth = await _requireAdminSession(request, env);
    if (!auth.ok) {
      return auth.response;
    }

    const url = new URL(request.url);
    const targetEmail =
      url.pathname.match(/\/api\/admin\/users\/([^/]+)\/warm/)?.[1] ||
      url.searchParams.get('email');
    if (!targetEmail) {
      return _adminJsonResponse({ error: 'email path segment required' }, 400);
    }
    const email = decodeURIComponent(targetEmail);

    const requestedSiteUrl = url.searchParams.get('site') || null;
    const days = parseInt(url.searchParams.get('days') || '90', 10);

    // Build a user-scoped tenant context so per-user OAuth tokens resolve
    // correctly. Mirrors the pattern in `admin-enrichment.mjs` and
    // `handleUserCockpit`.
    const userTenant =
      tenant?.withSiteId ? tenant.withSiteId(userSiteId(email)) : tenant;
    if (!userTenant) {
      return _adminJsonResponse({ error: 'tenant-context-missing' }, 500);
    }

    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, userTenant);

    let accessToken = null;
    let accessTokenError = null;
    try {
      accessToken = await oauth.getAccessToken('gsc');
    } catch (err) {
      accessTokenError = err?.message || 'unknown_error';
    }

    if (!accessToken) {
      // Try the legacy-token repair path used by handleUserCockpit.
      const repair = await repairUserScopedTokenFromLegacy(env, {
        tenantSiteId: tenant?.siteId,
        email,
        provider: 'gsc',
      }).catch(() => ({ repaired: false, reason: 'repair_failed' }));
      if (repair.repaired) {
        try {
          accessToken = await oauth.getAccessToken('gsc');
        } catch (retryErr) {
          accessTokenError = retryErr?.message || accessTokenError;
        }
      }
      if (!accessToken) {
        return _adminJsonResponse(
          {
            error: 'gsc-not-connected',
            detail: accessTokenError || 'no OAuth token on file',
          },
          409
        );
      }
    }

    // Resolve site URL: explicit override → user's selected-site KV → first
    // available site from live GSC sites list.
    const userKvPrefix = `user:${email}`;
    const selectedSiteKey = `${userKvPrefix}:selected-site`;
    let siteUrl = requestedSiteUrl;
    if (!siteUrl) {
      try {
        siteUrl = await env.KV_ANALYTICS.get(selectedSiteKey);
      } catch {
        siteUrl = null;
      }
    }
    if (!siteUrl) {
      try {
        const resp = await fetch(GSC_API.BASE_URL, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (resp.ok) {
          const data = await resp.json();
          const first = (data?.siteEntry || []).find(
            (s) => s.permissionLevel && s.permissionLevel !== 'siteUnverifiedUser'
          );
          siteUrl = first?.siteUrl || null;
        }
      } catch {
        siteUrl = null;
      }
    }
    if (!siteUrl) {
      return _adminJsonResponse(
        { error: 'no-site-resolved', detail: 'pass ?site=<url> or set selected-site' },
        409
      );
    }

    // Run the same fetch + write path as handleUserCockpit's
    // background branch (~L838-L870). Synchronous here because admin warmup
    // is request-scoped and we want to return the result inline.
    const { fetchGSCData } = await import('../extractors/gsc-fetcher.mjs');

    const startedAt = Date.now();
    let gscData = null;
    try {
      gscData = await fetchGSCData(siteUrl, accessToken, days, env);
    } catch (err) {
      return _adminJsonResponse(
        { error: 'gsc-fetch-failed', detail: err?.message || String(err) },
        502
      );
    }

    const consolidated = gscData;

    const consolidatedCacheKey = buildConsolidatedCacheKey(userKvPrefix);
    const writer = new SafeKvWrite(env, { source: 'admin-warm' });
    const writeResult = await writer.write(
      consolidatedCacheKey,
      _buildConsolidatedCacheEnvelope({
        data: consolidated,
        siteUrl,
        days,
        source: 'admin-warm',
      }),
      KV_FAMILIES.CONSOLIDATED,
      {
        ttl: TTL.CONSOLIDATED_DATA,
        schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
      }
    );

    const elapsedMs = Date.now() - startedAt;
    const sourceHealth = Array.isArray(consolidated?.metadata?.sourceHealth)
      ? consolidated.metadata.sourceHealth
      : [];

    return _adminJsonResponse({
      ok: true,
      email,
      siteUrl,
      days,
      elapsedMs,
      cacheKey: consolidatedCacheKey,
      writeOk: writeResult?.ok !== false,
      writeError: writeResult?.error || null,
      sourceHealth: sourceHealth.map((s) => ({
        source: s.source,
        status: s.status,
        reason: s.reason || null,
      })),
    });
  } catch (error) {
    return _adminJsonResponse({ error: 'internal', detail: error?.message }, 500);
  }
}

// ── GET /api/my/agent-context ────────────────────────────────────────────────

/**
 * Lightweight distilled site health summary for agent/AI workflows.
 *
 * Auth: session cookie (OAuth) or Bearer API key.
 * Response: ≤3 KB JSON distilled from KV — never calls computeCockpitData().
 * Partial data is graceful: returns 200 with health.signals noting gaps.
 *
 * Query params:
 *   siteId   — optional site identifier override (defaults to session email)
 *   refresh  — if '1', triggers a background GSC re-extraction (best-effort)
 */
export async function handleAgentContext(request, env) {
  const url = new URL(request.url);
  const kv = env?.KV_ANALYTICS;

  // ── Auth: session OR Bearer API key ──────────────────────────────────
  let userEmail = null;
  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const { resolveAgentKey } = await import('./agent-auth.mjs');
    const resolution = await resolveAgentKey(authHeader.slice(7).trim(), env);
    if (!resolution.valid) {
      return new Response(JSON.stringify({ error: 'Unauthorized', code: resolution.reason }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    userEmail = resolution.email;
  } else {
    const { getSessionUser } = await import('../workers/session.mjs');
    const session = await getSessionUser(request, env);
    if (!session?.email) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    userEmail = session.email;
  }

  const siteId = url.searchParams.get('siteId') || userEmail;
  const userKvPrefix = `user:${userEmail}`;

  // ── KV reads — best-effort, all non-fatal ─────────────────────────────
  const [consolidated, aiResult, insights, growthPaths] = await Promise.all([
    kv
      ?.get(`${userKvPrefix}:latest-consolidated`, { type: 'json' })
      .catch(() => null),
    kv
      ?.get(`${userKvPrefix}:latest-ai-result`, { type: 'json' })
      .catch(() => null),
    kv
      ?.get(`insights:${siteId}`, { type: 'json' })
      .catch(() => null),
    kv
      ?.get(`growth-paths:${siteId}`, { type: 'json' })
      .catch(() => null),
  ]);

  const { distillAgentContext } = await import('./agent-context-distiller.mjs');
  const context = distillAgentContext({
    siteId,
    siteUrl: env?.SITE_URL || '',
    consolidated,
    aiResult,
    insights,
    growthPaths,
    agentActionsUrl: `${url.origin}/api/my/agent-context?siteId=${encodeURIComponent(siteId)}`,
  });

  return new Response(JSON.stringify(context), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, max-age=300',
    },
  });
}

export async function handleSiteHistory(request, env) {
  const url = new URL(request.url);

  // ── Auth: session OR Bearer API key ──────────────────────────────────
  let userEmail = null;
  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const { resolveAgentKey } = await import('./agent-auth.mjs');
    const resolution = await resolveAgentKey(authHeader.slice(7).trim(), env);
    if (!resolution.valid) {
      return new Response(JSON.stringify({ error: 'Unauthorized', code: resolution.reason }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    userEmail = resolution.email;
  } else {
    const { getSessionUser } = await import('../workers/session.mjs');
    const session = await getSessionUser(request, env);
    if (!session?.email) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    userEmail = session.email;
  }

  if (!env?.DB) {
    return new Response(JSON.stringify({ error: 'History storage not available' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const siteId = url.searchParams.get('siteId') || userEmail;
  const days = Math.min(365, Math.max(1, parseInt(url.searchParams.get('days') || '90', 10)));

  const { getSiteHistory } = await import('../database/site-snapshot-store.mjs');
  const snapshots = await getSiteHistory(env.DB, siteId, { days });

  return new Response(
    JSON.stringify({
      site: siteId,
      generated_at: new Date().toISOString(),
      window_days: days,
      snapshots,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, max-age=3600',
      },
    }
  );
}
