/**
 * Contract Factory — Produces guaranteed-shape AnalyticsData & AppState
 *
 * Both pipelines (admin cron, user OAuth) call this factory ONCE before
 * handing data to `renderCockpit()`. The factory:
 *   1. Deep-merges raw inputs onto the default shape
 *   2. Back-fills missing metadata (extractedAt, etc.)
 *   3. Derives AppState.sections from data availability
 *   4. Returns { analyticsData, appState } — both fully populated
 *
 * @module contracts/factory
 */

import {
  defaultAnalyticsData,
  defaultConsolidatedData,
  defaultSummary,
  defaultMetadata,
  defaultAIEngineStatus,
  defaultBranding,
  defaultTenantInfo,
  defaultInjections,
} from './analytics-data.mjs';

import {
  defaultAppState,
  defaultDataSources,
  defaultEnrichment,
  defaultSections,
} from './app-state.mjs';

// ═══════════════════════════════════════════════════════════════════
// ANALYTICS DATA FACTORY
// ═══════════════════════════════════════════════════════════════════

/**
 * Create a fully-populated AnalyticsData object from raw pipeline outputs.
 * Guarantees every field is present with sensible defaults.
 *
 * @param {Partial<import('./analytics-data.mjs').AnalyticsData>} raw
 * @returns {import('./analytics-data.mjs').AnalyticsData}
 */
export function createAnalyticsData(raw = {}) {
  const r = raw || {};
  const base = defaultAnalyticsData();

  // ── Consolidated data (deep merge) ────────────────────────────────
  const rawConsolidated = r.consolidatedData || {};
  const consolidated = {
    ...defaultConsolidatedData(),
    ...rawConsolidated,
    summary: {
      ...defaultSummary(),
      ...(rawConsolidated.summary || rawConsolidated.gscSummary || {}),
    },
    metadata: {
      ...defaultMetadata(),
      ...(rawConsolidated.metadata || {}),
      dimensions: {
        ...defaultMetadata().dimensions,
        ...(rawConsolidated.metadata?.dimensions || {}),
      },
    },
  };

  // ── Back-fill extractedAt from cachedAt if missing ────────────────
  if (!consolidated.metadata.extractedAt && consolidated.cachedAt) {
    consolidated.metadata.extractedAt = consolidated.cachedAt;
  }
  if (!consolidated.metadata.extractedAt && rawConsolidated.timestamp) {
    consolidated.metadata.extractedAt = rawConsolidated.timestamp;
  }

  // ── Merge analysis & enrichment modules ───────────────────────────
  return {
    ...base,
    consolidatedData: consolidated,

    // Analysis modules (null = not produced)
    opportunities: r.opportunities ?? null,
    trends: r.trends ?? null,
    clusters: r.clusters ?? null,
    intentAnalysis: r.intentAnalysis ?? null,
    serpAnalysis: r.serpAnalysis ?? null,
    indexingResults: r.indexingResults ?? null,
    anomalyResults: r.anomalyResults ?? null,
    predictions: r.predictions ?? null,

    // AI layer
    aiResult: r.aiResult ?? null,
    recommendationBatches: Array.isArray(r.recommendationBatches) ? r.recommendationBatches : [],
    aiEngineStatus: {
      ...defaultAIEngineStatus(),
      ...(r.aiEngineStatus || {}),
    },

    // Content intelligence
    contentAudit: r.contentAudit ?? null,
    contentRewrites: r.contentRewrites ?? null,
    contentBriefs: r.contentBriefs ?? null,

    // Technical / performance
    pageSpeed: r.pageSpeed ?? null,
    backlinks: r.backlinks ?? null,
    backlinkTrends: r.backlinkTrends ?? null,

    // User state
    weeklyMissionState: r.weeklyMissionState ?? null,
    impactData: r.impactData ?? null,

    // Insights & link analysis
    insightsEngine: r.insightsEngine ?? null,
    linkProspects: r.linkProspects ?? null,
    ownershipTrendline: r.ownershipTrendline ?? null,
    outboundStats: r.outboundStats ?? null,
    shareMetadata: r.shareMetadata ?? null,

    // UI context
    branding: { ...defaultBranding(), ...(r.branding || {}) },
    tenantInfo: { ...defaultTenantInfo(), ...(r.tenantInfo || {}) },
    authContext: r.authContext ?? null,
    injections: { ...defaultInjections(), ...(r.injections || {}) },
  };
}

// ═══════════════════════════════════════════════════════════════════
// APP STATE FACTORY
// ═══════════════════════════════════════════════════════════════════

/**
 * Derive AppState from user context + the AnalyticsData that was just built.
 *
 * @param {Object} userContext
 * @param {import('./app-state.mjs').UserRole} userContext.role - 'admin' | 'user' | 'viewer'
 * @param {boolean} userContext.isAuthenticated
 * @param {string|null} userContext.email
 * @param {string|null} userContext.siteId
 * @param {string} [userContext.subscriptionTier='free']
 * @param {string} [userContext.pipeline='user-oauth']
 * @param {Object} [userContext.connectedSources={}] - Override data source status
 * @param {import('./analytics-data.mjs').AnalyticsData} analyticsData
 * @returns {import('./app-state.mjs').AppState}
 */
export function createAppState(userContext = {}, analyticsData = {}) {
  const base = defaultAppState();

  // ── User identity ─────────────────────────────────────────────────
  const role = userContext.role || (userContext.isAuthenticated ? 'user' : 'viewer');
  const isAdmin = role === 'admin';

  // ── Data source detection ─────────────────────────────────────────
  const dataSources = deriveDataSources(analyticsData, userContext.connectedSources || {});

  // ── Enrichment status detection ───────────────────────────────────
  const enrichment = deriveEnrichmentStatus(analyticsData);

  // ── Session state ─────────────────────────────────────────────────
  const wmState = analyticsData.weeklyMissionState;
  const hasCompletedTasks =
    wmState?.completed?.length > 0 || wmState?.completionRecords?.length > 0;
  const hasRankedTasks = Array.isArray(analyticsData?.ranked)
    && analyticsData.ranked.some((task) => {
      const status = String(task?.status || '').toLowerCase();
      return status === 'active' || status === 'in_progress' || status === 'completed';
    });
  const isFirstVisit = !(hasCompletedTasks || hasRankedTasks);

  // ── Section visibility derivation ─────────────────────────────────
  const subscriptionTier = userContext.subscriptionTier || 'free';
  const sections = deriveSections(
    dataSources,
    enrichment,
    analyticsData,
    isAdmin,
    subscriptionTier,
    isFirstVisit
  );

  return {
    ...base,
    userRole: role,
    isAuthenticated: userContext.isAuthenticated ?? false,
    userEmail: userContext.email ?? null,
    siteId: userContext.siteId ?? null,
    dataSources,
    enrichment,
    sections,
    subscriptionTier: userContext.subscriptionTier || 'free',
    isFirstVisit,
    isReturning: hasCompletedTasks || hasRankedTasks,
    pipeline: userContext.pipeline || (isAdmin ? 'admin' : 'user-oauth'),
  };
}

// ═══════════════════════════════════════════════════════════════════
// DERIVATION HELPERS
// ═══════════════════════════════════════════════════════════════════

/**
 * Detect which data sources are connected based on actual data presence.
 *
 * @param {import('./analytics-data.mjs').AnalyticsData} data
 * @param {Partial<import('./app-state.mjs').DataSourceStatus>} overrides
 * @returns {import('./app-state.mjs').DataSourceStatus}
 */
function deriveDataSources(data, overrides = {}) {
  const c = data.consolidatedData || {};
  return {
    ...defaultDataSources(),
    gsc: Boolean(c.gsc || c.summary?.totalClicks > 0 || c.summary?.totalImpressions > 0),
    bing: Boolean(c.bing),
    cloudflare: Boolean(c.cloudflare),
    shopify: Boolean(c.shopify),
    ai: Boolean(data.aiEngineStatus?.available || data.aiResult),
    pageSpeed: Boolean(data.pageSpeed),
    backlinks: Boolean(data.backlinks),
    contentAudit: Boolean(data.contentAudit?.pages?.length > 0),
    ...overrides,
  };
}

/**
 * Detect which enrichment modules have produced data.
 *
 * @param {import('./analytics-data.mjs').AnalyticsData} data
 * @returns {import('./app-state.mjs').EnrichmentStatus}
 */
function deriveEnrichmentStatus(data) {
  const base = defaultEnrichment();
  const status = (v) => (v != null ? 'complete' : 'idle');
  return {
    ...base,
    opportunities: status(data.opportunities),
    trends: status(data.trends),
    clusters: status(data.clusters),
    intentAnalysis: status(data.intentAnalysis),
    serpAnalysis: status(data.serpAnalysis),
    indexing: status(data.indexingResults),
    anomalies: status(data.anomalyResults),
    predictions: status(data.predictions),
    aiRecommendations: data.aiResult?.recommendations?.length > 0 ? 'complete' : 'idle',
    contentAudit: data.contentAudit?.pages?.length > 0 ? 'complete' : 'idle',
    contentRewrites: data.contentRewrites?.rewrites?.length > 0 ? 'complete' : 'idle',
    contentBriefs: data.contentBriefs?.briefs?.length > 0 ? 'complete' : 'idle',
    pageSpeed: status(data.pageSpeed),
    backlinks: status(data.backlinks),
  };
}

/**
 * Derive per-section visibility from data source + enrichment status.
 *
 * Logic: GSC is the baseline. If GSC is connected, most Pulse/Explore
 * sections show 'render' or 'empty'. Sections that require specific
 * enrichment modules show 'empty' if the module hasn't run.
 *
 * Plan-gating: Premium AI features (forecasts, content rewrites, schema,
 * content depth) show 'locked' for free-tier users — 'render'/'empty'
 * only for 'pro' or 'enterprise' tiers. `isAdmin` bypasses gating.
 *
 * @param {import('./app-state.mjs').DataSourceStatus} sources
 * @param {import('./app-state.mjs').EnrichmentStatus} enrichment
 * @param {import('./analytics-data.mjs').AnalyticsData} data
 * @param {boolean} isAdmin
 * @param {string} subscriptionTier — 'free' | 'pro' | 'enterprise'
 * @param {boolean} isFirstVisit
 * @returns {import('./app-state.mjs').SectionStates}
 */
function deriveSections(
  sources,
  enrichment,
  data,
  isAdmin,
  subscriptionTier = 'free',
  isFirstVisit = false
) {
  const hasGSC = sources.gsc;
  const c = data.consolidatedData || {};
  const isPaid = isAdmin || subscriptionTier === 'pro' || subscriptionTier === 'enterprise';

  // Helper: 'render' if condition, 'empty' if source available but no data, 'hidden' otherwise
  const gscSection = (hasData) => (hasGSC ? (hasData ? 'render' : 'empty') : 'hidden');
  const enrichedSection = (moduleStatus, hasData) => {
    if (moduleStatus === 'complete' && hasData) {
      return 'render';
    }
    if (hasGSC) {
      return 'empty';
    } // source available, enrichment hasn't run
    return 'hidden';
  };
  // On a true first visit, show setup guidance before showing paywalls on premium sections.
  const premiumSection = (normalState) => {
    if (isPaid) {
      return normalState;
    }
    if (normalState === 'hidden') {
      return 'hidden';
    }
    return isFirstVisit ? 'empty' : 'locked';
  };

  return {
    // ── Pulse tab ─────────────────────────────────────────────────
    pulseKPIs: gscSection(c.summary?.totalClicks > 0 || c.summary?.totalImpressions > 0),
    pulseHealthScore: gscSection(true), // health score can always compute from GSC
    pulseTrafficTrend: gscSection(Boolean(c.gsc?.dailyTotals?.length)),
    pulseWoW: gscSection(Boolean(c.gsc?.dailyTotals?.length >= 14)),
    pulseAlertBanner: enrichedSection(
      enrichment.anomalies,
      Boolean(data.anomalyResults?.anomalies?.length)
    ),
    pulsePriorities: gscSection(true), // priorities derive from insights
    pulseQuickWins: gscSection(true),
    pulseWeeklyMission: gscSection(true), // always show (empty state = first-week welcome)
    pulseImpactCheckIns: enrichedSection(
      data.impactData ? 'complete' : 'idle',
      Boolean(data.impactData?.measurements?.length || data.impactData?.checkIns?.length)
    ),
    pulseSiteHealth: hasGSC || sources.pageSpeed ? 'render' : 'hidden',

    // ── Explore tab ───────────────────────────────────────────────
    exploreStatsBar: gscSection(true),
    exploreTrafficTrend: gscSection(Boolean(c.gsc?.dailyTotals?.length)),
    exploreWoW: gscSection(Boolean(c.gsc?.dailyTotals?.length >= 14)),
    exploreKeywordTable: gscSection(Boolean(c.gsc?.queries?.length)),
    exploreKeywordOpportunityMap: enrichedSection(
      enrichment.opportunities,
      Boolean(data.opportunities)
    ),
    exploreKeywordSparklines: enrichedSection(
      enrichment.trends,
      Boolean(data.trends || c.gsc?.querySparklines)
    ),
    exploreTopicClusters: gscSection(Boolean(c.gsc?.queries?.length >= 5)),
    explorePagePerformance: enrichedSection(enrichment.opportunities, Boolean(data.opportunities)),
    exploreDeviceBreakdown: gscSection(Boolean(c.deviceBreakdown)),
    exploreGeoReach: gscSection(Boolean(c.geoBreakdown || c.gsc)),
    exploreIndexing: enrichedSection(enrichment.indexing, Boolean(data.indexingResults)),
    exploreCompetitorLeaderboard: enrichedSection(
      enrichment.serpAnalysis,
      Boolean(data.serpAnalysis)
    ),
    exploreIntentDistribution: enrichedSection(
      enrichment.intentAnalysis,
      Boolean(data.intentAnalysis)
    ),
    exploreDomainAuthority: sources.backlinks ? 'render' : hasGSC ? 'empty' : 'hidden',
    exploreHealthDiagnostic: gscSection(true),

    // ── Action tab ────────────────────────────────────────────────
    actionPriorities: gscSection(true), // insights always compute from GSC
    actionQuickWins: gscSection(true),
    actionContentToCreate: enrichedSection(
      enrichment.contentBriefs,
      Boolean(data.contentBriefs?.briefs?.length)
    ),
    actionProgress: gscSection(true),

    // ── AI tab ────────────────────────────────────────────────────
    aiEngine: sources.ai ? 'render' : 'empty',
    aiContentRewrites: premiumSection(
      enrichedSection(enrichment.contentRewrites, Boolean(data.contentRewrites?.rewrites?.length))
    ),
    aiForecasts: premiumSection(enrichedSection(enrichment.predictions, Boolean(data.predictions))),
    aiContentDepth: premiumSection(sources.contentAudit ? 'render' : hasGSC ? 'empty' : 'hidden'),
    aiSchemaGenerator: premiumSection(
      sources.contentAudit ? 'render' : hasGSC ? 'empty' : 'hidden'
    ),

    // ── Admin-only sections ───────────────────────────────────────
    adminDiagnostics: isAdmin ? 'render' : 'hidden',
    adminTenantOverview: isAdmin ? 'render' : 'hidden',
  };
}

// ═══════════════════════════════════════════════════════════════════
// CONVENIENCE: ONE-CALL FACTORY
// ═══════════════════════════════════════════════════════════════════

/**
 * Build both AnalyticsData + AppState in one call.
 *
 * @param {Partial<import('./analytics-data.mjs').AnalyticsData>} rawData
 * @param {Object} userContext - See createAppState for shape
 * @returns {{ analyticsData: import('./analytics-data.mjs').AnalyticsData, appState: import('./app-state.mjs').AppState }}
 */
export function buildContracts(rawData = {}, userContext = {}) {
  const analyticsData = createAnalyticsData(rawData);
  const appState = createAppState(userContext, analyticsData);
  return { analyticsData, appState };
}
