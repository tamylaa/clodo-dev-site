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
  defaultLoopProofSummary,
  defaultAmplificationInsights,
} from './analytics-data.mjs';

import {
  defaultAppState,
  defaultDataSources,
  defaultEnrichment,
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
  const loopProof = mergeLoopProof(r.loopProof);
  const amplificationInsights = mergeAmplificationInsights(r.amplificationInsights);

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
    distributionSurfaceRegistry: Array.isArray(r.distributionSurfaceRegistry)
      ? r.distributionSurfaceRegistry
      : [],
    loopProof,
    amplificationInsights,

    // Insights & link analysis
    insightsEngine: r.insightsEngine ?? null,
    linkProspects: r.linkProspects ?? null,
    ownershipTrendline: r.ownershipTrendline ?? null,
    outboundStats: r.outboundStats ?? null,
    governanceSlo: r.governanceSlo ?? null,
    telemetryHealth: r.telemetryHealth ?? null,
    shareMetadata: r.shareMetadata ?? null,

    // AEO / ownership overlays
    aeoReadiness: r.aeoReadiness ?? null,
    discoverySignals: r.discoverySignals ?? null,
    mentionCitationTelemetry: r.mentionCitationTelemetry ?? null,

    // UI context
    cockpitLazyViewsEnabled: Boolean(r.cockpitLazyViewsEnabled),
    branding: { ...defaultBranding(), ...(r.branding || {}) },
    tenantInfo: { ...defaultTenantInfo(), ...(r.tenantInfo || {}) },
    authContext: r.authContext ?? null,
    injections: { ...defaultInjections(), ...(r.injections || {}) },
  };
}

function mergeLoopProof(rawLoopProof) {
  const base = defaultLoopProofSummary();
  if (!rawLoopProof || typeof rawLoopProof !== 'object') {
    return base;
  }

  return {
    ...base,
    ...rawLoopProof,
    signal: {
      ...base.signal,
      ...(rawLoopProof.signal || {}),
      evidence: {
        ...base.signal.evidence,
        ...(rawLoopProof.signal?.evidence || {}),
      },
    },
    decision: { ...base.decision, ...(rawLoopProof.decision || {}) },
    dispatch: { ...base.dispatch, ...(rawLoopProof.dispatch || {}) },
    execution: {
      ...base.execution,
      ...(rawLoopProof.execution || {}),
      funnel: {
        ...base.execution.funnel,
        ...(rawLoopProof.execution?.funnel || {}),
      },
    },
    outcome: { ...base.outcome, ...(rawLoopProof.outcome || {}) },
    learning: { ...base.learning, ...(rawLoopProof.learning || {}) },
    metadata: {
      ...base.metadata,
      ...(rawLoopProof.metadata || {}),
      caveats: Array.isArray(rawLoopProof.metadata?.caveats)
        ? rawLoopProof.metadata.caveats
        : base.metadata.caveats,
    },
    humanControls: Array.isArray(rawLoopProof.humanControls)
      ? rawLoopProof.humanControls
      : base.humanControls,
    smallWins: Array.isArray(rawLoopProof.smallWins) ? rawLoopProof.smallWins : base.smallWins,
    nextMove: { ...base.nextMove, ...(rawLoopProof.nextMove || {}) },
  };
}

function mergeAmplificationInsights(rawAmplificationInsights) {
  const base = defaultAmplificationInsights();
  if (!rawAmplificationInsights || typeof rawAmplificationInsights !== 'object') {
    return base;
  }

  return {
    ...base,
    ...rawAmplificationInsights,
    window: {
      ...base.window,
      ...(rawAmplificationInsights.window || {}),
    },
    confidence: {
      ...base.confidence,
      ...(rawAmplificationInsights.confidence || {}),
    },
    lenses: {
      ...base.lenses,
      ...(rawAmplificationInsights.lenses || {}),
    },
    channels: Array.isArray(rawAmplificationInsights.channels)
      ? rawAmplificationInsights.channels
      : base.channels,
    trend: {
      ...base.trend,
      ...(rawAmplificationInsights.trend || {}),
      series: Array.isArray(rawAmplificationInsights.trend?.series)
        ? rawAmplificationInsights.trend.series
        : base.trend.series,
    },
    recommendedActions: Array.isArray(rawAmplificationInsights.recommendedActions)
      ? rawAmplificationInsights.recommendedActions
      : base.recommendedActions,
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
  const hasRankedTasks =
    Array.isArray(analyticsData?.ranked) &&
    analyticsData.ranked.some((task) => {
      const status = String(task?.status || '').toLowerCase();
      return status === 'active' || status === 'in_progress' || status === 'completed';
    });
  const isFirstVisit = !(hasCompletedTasks || hasRankedTasks);

  // ── Section visibility derivation ─────────────────────────────────
  const subscriptionTier = userContext.subscriptionTier || 'free';
  const { sections, sectionReasons } = deriveSections(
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
    sectionReasons,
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

  // Phase C14: prefer the authoritative `metadata.sourceHealth[]` (status:
  // 'ok' | 'skipped' | 'failed') when the consolidator stamped it. This lets
  // a source that was skipped-with-reason (e.g. Bing 'quota-exceeded') flow
  // through to the cockpit as "not connected" rather than being treated as
  // connected just because an empty shape exists. Falls back to the legacy
  // truthiness checks when `sourceHealth` is absent (older cached payloads).
  const healthMap = Object.create(null);
  const sourceHealth = Array.isArray(c.metadata?.sourceHealth) ? c.metadata.sourceHealth : null;
  if (sourceHealth) {
    for (const entry of sourceHealth) {
      if (entry && typeof entry === 'object' && entry.source) {
        healthMap[entry.source] = entry.status === 'ok';
      }
    }
  }
  const healthBacked = (source, legacyTruthy) =>
    sourceHealth && Object.prototype.hasOwnProperty.call(healthMap, source)
      ? healthMap[source]
      : Boolean(legacyTruthy);

  return {
    ...defaultDataSources(),
    gsc: healthBacked(
      'gsc',
      c.gsc || c.summary?.totalClicks > 0 || c.summary?.totalImpressions > 0
    ),
    bing: healthBacked('bing', c.bing),
    cloudflare: healthBacked('cloudflare', c.cloudflare),
    shopify: healthBacked('shopify', c.shopify),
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
 * Emits a parallel `sectionReasons` map (Phase A observability) so the
 * debug overlay and telemetry can explain why each section got its state
 * without re-deriving the logic. Reason codes follow `SECTION_REASON`
 * in `visualization/cockpit/utils/render-telemetry.mjs`.
 *
 * @param {import('./app-state.mjs').DataSourceStatus} sources
 * @param {import('./app-state.mjs').EnrichmentStatus} enrichment
 * @param {import('./analytics-data.mjs').AnalyticsData} data
 * @param {boolean} isAdmin
 * @param {string} subscriptionTier — 'free' | 'pro' | 'enterprise'
 * @param {boolean} isFirstVisit
 * @returns {{sections: import('./app-state.mjs').SectionStates, sectionReasons: Record<string,string>}}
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

  const sections = {};
  const reasons = {};
  const setSection = (name, state, reason) => {
    sections[name] = state;
    reasons[name] = reason;
  };

  // Helper: 'render' if hasData, 'empty' otherwise. After Phase B the
  // "GSC not connected" case no longer returns 'hidden' — we always show
  // an empty-state card so the user can see what the panel will contain
  // and a CTA to connect. Only admin-only panels remain truly hidden.
  // Returns [state, reason] tuple.
  const gscDecision = (hasData) => {
    if (!hasGSC) {
      return ['empty', 'gsc-not-connected'];
    }
    return hasData ? ['render', 'rendered'] : ['empty', 'data-missing'];
  };
  const enrichedDecision = (moduleStatus, hasData) => {
    if (moduleStatus === 'complete' && hasData) {
      return ['render', 'rendered'];
    }
    if (moduleStatus === 'failed') {
      return ['empty', 'enrichment-failed'];
    }
    if (hasGSC) {
      return ['empty', 'enrichment-idle'];
    }
    return ['empty', 'gsc-not-connected'];
  };
  // On a true first visit, show setup guidance before showing paywalls on premium sections.
  // After Phase B the inner decisions never return 'hidden' for non-admin-only
  // sections, so `state === 'hidden'` is no longer reachable here — the branch
  // is retained defensively for forward compatibility.
  const premiumDecision = ([state, reason]) => {
    if (isPaid) {
      return [state, reason];
    }
    if (state === 'hidden') {
      return [state, reason];
    }
    if (isFirstVisit) {
      return ['empty', 'first-visit-paywall-hidden'];
    }
    return ['locked', 'plan-locked'];
  };

  // ── Pulse tab ─────────────────────────────────────────────────
  setSection(
    'pulseKPIs',
    ...gscDecision(c.summary?.totalClicks > 0 || c.summary?.totalImpressions > 0)
  );
  setSection('pulseHealthScore', ...gscDecision(true));
  setSection('pulseTrafficTrend', ...gscDecision(Boolean(c.gsc?.dailyTotals?.length)));
  setSection(
    'pulseAlertBanner',
    ...enrichedDecision(enrichment.anomalies, Boolean(data.anomalyResults?.anomalies?.length))
  );
  setSection('pulsePriorities', ...gscDecision(true));
  setSection('pulseQuickWins', ...gscDecision(true));
  // pulseWeeklyMission intentionally always renders for GSC users — the
  // panel itself handles the empty-mission shell with a welcome/setup CTA
  // so the user always has a clear starting point for the week.
  setSection('pulseWeeklyMission', ...gscDecision(true));
  setSection(
    'pulseImpactCheckIns',
    ...enrichedDecision(
      data.impactData ? 'complete' : 'idle',
      Boolean(data.impactData?.measurements?.length || data.impactData?.checkIns?.length)
    )
  );
  if (hasGSC || sources.pageSpeed) {
    setSection('pulseSiteHealth', 'render', 'rendered');
  } else {
    setSection('pulseSiteHealth', 'empty', 'gsc-not-connected');
  }

  // ── Explore tab ───────────────────────────────────────────────
  setSection('exploreStatsBar', ...gscDecision(true));
  setSection('exploreTrafficTrend', ...gscDecision(Boolean(c.gsc?.dailyTotals?.length)));
  setSection('exploreKeywordTable', ...gscDecision(Boolean(c.gsc?.queries?.length)));
  setSection(
    'exploreKeywordOpportunityMap',
    ...enrichedDecision(enrichment.opportunities, Boolean(data.opportunities))
  );
  setSection(
    'exploreKeywordSparklines',
    ...enrichedDecision(enrichment.trends, Boolean(data.trends || c.gsc?.querySparklines))
  );
  setSection('exploreTopicClusters', ...gscDecision(Boolean(c.gsc?.queries?.length >= 5)));
  setSection(
    'explorePagePerformance',
    ...enrichedDecision(enrichment.opportunities, Boolean(data.opportunities))
  );
  setSection('exploreDeviceBreakdown', ...gscDecision(Boolean(c.deviceBreakdown)));
  setSection('exploreGeoReach', ...gscDecision(Boolean(c.geoBreakdown || c.gsc)));
  setSection(
    'exploreIndexing',
    ...enrichedDecision(enrichment.indexing, Boolean(data.indexingResults))
  );
  setSection(
    'exploreCompetitorLeaderboard',
    ...enrichedDecision(enrichment.serpAnalysis, Boolean(data.serpAnalysis))
  );
  setSection(
    'exploreIntentDistribution',
    ...enrichedDecision(enrichment.intentAnalysis, Boolean(data.intentAnalysis))
  );
  if (sources.backlinks) {
    setSection('exploreDomainAuthority', 'render', 'rendered');
  } else if (hasGSC) {
    setSection('exploreDomainAuthority', 'empty', 'data-missing');
  } else {
    setSection('exploreDomainAuthority', 'empty', 'gsc-not-connected');
  }
  setSection('exploreHealthDiagnostic', ...gscDecision(true));

  // ── Action tab ────────────────────────────────────────────────
  setSection('actionPriorities', ...gscDecision(true));
  setSection('actionQuickWins', ...gscDecision(true));
  setSection(
    'actionContentToCreate',
    ...enrichedDecision(enrichment.contentBriefs, Boolean(data.contentBriefs?.briefs?.length))
  );
  setSection('actionProgress', ...gscDecision(true));

  // ── AI tab ────────────────────────────────────────────────────
  if (sources.ai) {
    setSection('aiEngine', 'render', 'rendered');
  } else {
    setSection('aiEngine', 'empty', 'enrichment-idle');
  }
  setSection(
    'aiContentRewrites',
    ...premiumDecision(
      enrichedDecision(enrichment.contentRewrites, Boolean(data.contentRewrites?.rewrites?.length))
    )
  );
  setSection(
    'aiForecasts',
    ...premiumDecision(enrichedDecision(enrichment.predictions, Boolean(data.predictions)))
  );
  setSection(
    'aiContentDepth',
    ...premiumDecision(
      sources.contentAudit
        ? ['render', 'rendered']
        : hasGSC
          ? ['empty', 'data-missing']
          : ['empty', 'gsc-not-connected']
    )
  );
  setSection(
    'aiSchemaGenerator',
    ...premiumDecision(
      sources.contentAudit
        ? ['render', 'rendered']
        : hasGSC
          ? ['empty', 'data-missing']
          : ['empty', 'gsc-not-connected']
    )
  );

  // ── Admin-only sections ───────────────────────────────────────
  if (isAdmin) {
    setSection('adminDiagnostics', 'render', 'rendered');
    setSection('adminTenantOverview', 'render', 'rendered');
  } else {
    setSection('adminDiagnostics', 'hidden', 'admin-only');
    setSection('adminTenantOverview', 'hidden', 'admin-only');
  }

  return { sections, sectionReasons: reasons };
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
