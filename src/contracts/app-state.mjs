/**
 * AppState Contract — UI State & Feature Flags
 *
 * Governs WHAT IS SHOWN and HOW, independent of the underlying data.
 * Derived from three inputs:
 *   1. User identity (role, subscription tier)
 *   2. Data availability (which sources are connected, which modules ran)
 *   3. Session context (returning vs new, weekly mission progress)
 *
 * Components use `appState.sections.*` to decide between:
 *   - full render (data available)
 *   - empty-state card (source not connected)
 *   - hidden (not applicable for this user role)
 *
 * This replaces the ad-hoc `if (data) { ... }` checks scattered across
 * every view component.
 *
 * @module contracts/app-state
 */

// ═══════════════════════════════════════════════════════════════════
// USER ROLES
// ═══════════════════════════════════════════════════════════════════

/** @typedef {'admin'|'user'|'viewer'} UserRole */

// ═══════════════════════════════════════════════════════════════════
// DATA SOURCE STATUS
// ═══════════════════════════════════════════════════════════════════

/**
 * Status of each data source. Controls which sections can render real data
 * vs show an "enable this" prompt.
 *
 * @typedef {Object} DataSourceStatus
 * @property {boolean} gsc              - Google Search Console connected
 * @property {boolean} bing             - Bing Webmaster connected
 * @property {boolean} cloudflare       - Cloudflare Analytics connected
 * @property {boolean} shopify          - Shopify connected
 * @property {boolean} ai              - AI engine available
 * @property {boolean} pageSpeed       - PageSpeed / CWV data available
 * @property {boolean} backlinks       - Backlink tracker connected
 * @property {boolean} contentAudit    - Content audit has run
 */

// ═══════════════════════════════════════════════════════════════════
// ENRICHMENT STATUS
// ═══════════════════════════════════════════════════════════════════

/**
 * Per-module enrichment status — tracks whether each analysis module
 * has run and produced data. Different from "data source connected"
 * because a module can require GSC data but still not have run yet.
 *
 * @typedef {Object} EnrichmentStatus
 * @property {'idle'|'pending'|'complete'|'failed'} opportunities
 * @property {'idle'|'pending'|'complete'|'failed'} trends
 * @property {'idle'|'pending'|'complete'|'failed'} clusters
 * @property {'idle'|'pending'|'complete'|'failed'} intentAnalysis
 * @property {'idle'|'pending'|'complete'|'failed'} serpAnalysis
 * @property {'idle'|'pending'|'complete'|'failed'} indexing
 * @property {'idle'|'pending'|'complete'|'failed'} anomalies
 * @property {'idle'|'pending'|'complete'|'failed'} predictions
 * @property {'idle'|'pending'|'complete'|'failed'} aiRecommendations
 * @property {'idle'|'pending'|'complete'|'failed'} contentAudit
 * @property {'idle'|'pending'|'complete'|'failed'} contentRewrites
 * @property {'idle'|'pending'|'complete'|'failed'} contentBriefs
 * @property {'idle'|'pending'|'complete'|'failed'} pageSpeed
 * @property {'idle'|'pending'|'complete'|'failed'} backlinks
 */

// ═══════════════════════════════════════════════════════════════════
// SECTION VISIBILITY
// ═══════════════════════════════════════════════════════════════════

/**
 * Per-section visibility state. Each section in the cockpit gets one of:
 *   - 'render'     → data available, show fully
 *   - 'empty'      → data source connected but no data yet (show empty-state card)
 *   - 'locked'     → feature requires upgrade / not available for role
 *   - 'hidden'     → not applicable (e.g., admin-only section for user)
 *
 * @typedef {'render'|'empty'|'locked'|'hidden'} SectionVisibility
 */

/**
 * Section visibility map — every cockpit section gets a visibility state.
 *
 * @typedef {Object} SectionStates
 *
 * ── Pulse tab ─────────────────────────────────────────────────────
 * @property {SectionVisibility} pulseKPIs
 * @property {SectionVisibility} pulseHealthScore
 * @property {SectionVisibility} pulseTrafficTrend
 * @property {SectionVisibility} pulseAlertBanner
 * @property {SectionVisibility} pulsePriorities
 * @property {SectionVisibility} pulseQuickWins
 * @property {SectionVisibility} pulseWeeklyMission
 * @property {SectionVisibility} pulseImpactCheckIns
 * @property {SectionVisibility} pulseSiteHealth
 *
 * ── Explore tab ───────────────────────────────────────────────────
 * @property {SectionVisibility} exploreStatsBar
 * @property {SectionVisibility} exploreTrafficTrend
 * @property {SectionVisibility} exploreKeywordTable
 * @property {SectionVisibility} exploreKeywordOpportunityMap
 * @property {SectionVisibility} exploreKeywordSparklines
 * @property {SectionVisibility} exploreTopicClusters
 * @property {SectionVisibility} explorePagePerformance
 * @property {SectionVisibility} exploreDeviceBreakdown
 * @property {SectionVisibility} exploreGeoReach
 * @property {SectionVisibility} exploreIndexing
 * @property {SectionVisibility} exploreCompetitorLeaderboard
 * @property {SectionVisibility} exploreIntentDistribution
 * @property {SectionVisibility} exploreDomainAuthority
 * @property {SectionVisibility} exploreHealthDiagnostic
 *
 * ── Action tab ────────────────────────────────────────────────────
 * @property {SectionVisibility} actionPriorities
 * @property {SectionVisibility} actionQuickWins
 * @property {SectionVisibility} actionContentToCreate
 * @property {SectionVisibility} actionProgress
 *
 * ── AI tab ────────────────────────────────────────────────────────
 * @property {SectionVisibility} aiEngine
 * @property {SectionVisibility} aiContentRewrites
 * @property {SectionVisibility} aiForecasts
 * @property {SectionVisibility} aiContentDepth
 * @property {SectionVisibility} aiSchemaGenerator
 *
 * ── Admin sections ────────────────────────────────────────────────
 * @property {SectionVisibility} adminDiagnostics
 * @property {SectionVisibility} adminTenantOverview
 */

// ═══════════════════════════════════════════════════════════════════
// FULL APP STATE
// ═══════════════════════════════════════════════════════════════════

/**
 * Complete application state — passed alongside AnalyticsData to the renderer.
 *
 * @typedef {Object} AppState
 * @property {UserRole} userRole                   - admin | user | viewer
 * @property {boolean} isAuthenticated             - Whether user is logged in
 * @property {string|null} userEmail               - Current user's email
 * @property {string|null} siteId                  - Tenant site identifier
 * @property {DataSourceStatus} dataSources        - Which sources are connected
 * @property {EnrichmentStatus} enrichment         - Per-module run status
 * @property {SectionStates} sections              - Per-section visibility
 * @property {string} subscriptionTier             - 'free' | 'starter' | 'growth' | 'pro'
 * @property {boolean} isFirstVisit                - Whether user has visited before
 * @property {boolean} isReturning                 - Returning user with completed tasks
 * @property {string|null} pipeline                - 'admin' | 'user-oauth' | 'demo'
 */

// ═══════════════════════════════════════════════════════════════════
// DEFAULTS
// ═══════════════════════════════════════════════════════════════════

/** @returns {DataSourceStatus} */
export function defaultDataSources() {
  return {
    gsc: false,
    bing: false,
    cloudflare: false,
    shopify: false,
    ai: false,
    pageSpeed: false,
    backlinks: false,
    contentAudit: false,
  };
}

/** @returns {EnrichmentStatus} */
export function defaultEnrichment() {
  return {
    opportunities: 'idle',
    trends: 'idle',
    clusters: 'idle',
    intentAnalysis: 'idle',
    serpAnalysis: 'idle',
    indexing: 'idle',
    anomalies: 'idle',
    predictions: 'idle',
    aiRecommendations: 'idle',
    contentAudit: 'idle',
    contentRewrites: 'idle',
    contentBriefs: 'idle',
    pageSpeed: 'idle',
    backlinks: 'idle',
  };
}

/** @returns {SectionStates} All sections hidden by default */
/**
 * Default reason codes mirror default sections. Populated by factory.
 * Used by `sectionGate` telemetry and admin debug overlay (Phase A).
 * @returns {Record<string,string>}
 */
export function defaultSectionReasons() {
  const sections = defaultSections();
  const reasons = {};
  for (const key of Object.keys(sections)) {
    reasons[key] = 'unknown';
  }
  return reasons;
}

export function defaultSections() {
  return {
    // Pulse
    pulseKPIs: 'hidden',
    pulseHealthScore: 'hidden',
    pulseTrafficTrend: 'hidden',
    pulseAlertBanner: 'hidden',
    pulsePriorities: 'hidden',
    pulseQuickWins: 'hidden',
    pulseWeeklyMission: 'hidden',
    pulseImpactCheckIns: 'hidden',
    pulseSiteHealth: 'hidden',

    // Explore
    exploreStatsBar: 'hidden',
    exploreTrafficTrend: 'hidden',
    exploreKeywordTable: 'hidden',
    exploreKeywordOpportunityMap: 'hidden',
    exploreKeywordSparklines: 'hidden',
    exploreTopicClusters: 'hidden',
    explorePagePerformance: 'hidden',
    exploreDeviceBreakdown: 'hidden',
    exploreGeoReach: 'hidden',
    exploreIndexing: 'hidden',
    exploreCompetitorLeaderboard: 'hidden',
    exploreIntentDistribution: 'hidden',
    exploreDomainAuthority: 'hidden',
    exploreHealthDiagnostic: 'hidden',

    // Action
    actionPriorities: 'hidden',
    actionQuickWins: 'hidden',
    actionContentToCreate: 'hidden',
    actionProgress: 'hidden',

    // AI
    aiEngine: 'hidden',
    aiContentRewrites: 'hidden',
    aiForecasts: 'hidden',
    aiContentDepth: 'hidden',
    aiSchemaGenerator: 'hidden',

    // Admin
    adminDiagnostics: 'hidden',
    adminTenantOverview: 'hidden',
  };
}

/**
 * Complete default AppState.
 * @returns {AppState}
 */
export function defaultAppState() {
  return {
    userRole: 'viewer',
    isAuthenticated: false,
    userEmail: null,
    siteId: null,
    dataSources: defaultDataSources(),
    enrichment: defaultEnrichment(),
    sections: defaultSections(),
    sectionReasons: defaultSectionReasons(),
    subscriptionTier: 'free',
    isFirstVisit: true,
    isReturning: false,
    pipeline: null,
  };
}
