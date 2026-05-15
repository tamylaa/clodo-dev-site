/**
 * AnalyticsData Contract — The Single Source of Truth
 *
 * Every tab & component in the cockpit reads data from ONE shape.
 * Both the admin pipeline (cron + service account) and the user pipeline
 * (OAuth + GSC fetch) MUST produce this exact shape before calling
 * `renderCockpit()`.
 *
 * **Rules:**
 *   1. No field is ever `undefined` at render time — defaults exist for everything.
 *   2. Null means "data source not connected / not yet fetched".
 *   3. Empty arrays/objects mean "data fetched but nothing found".
 *   4. Components check `appState.dataSources.*` to decide whether to
 *      render real data vs an empty-state card — they never null-check
 *      analyticsData fields.
 *
 * @module contracts/analytics-data
 */

export const CORE_EVENT_SCHEMA_VERSION = 'v1';

export const CORE_EVENT_SOURCE_WORKERS = Object.freeze([
  'visibility-marketing',
  'skrip',
  'matrikz',
  'visibility-analytics',
]);

export const CORE_EVENT_CHANNELS = Object.freeze([
  'email',
  'push',
  'whatsapp',
  'web',
  'system',
  'unknown',
]);

export const CORE_EVENT_REQUIRED_FIELDS = Object.freeze([
  'event_id',
  'correlation_id',
  'tenant_id',
  'source_worker',
  'timestamp',
  'ingestion_timestamp',
  'event_type',
  'channel',
  'schema_version',
]);

function _isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function _trim(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function _isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '')
  );
}

function _parseTimestamp(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function _normalizeSchemaVersion(value, { allowLegacySchemaVersion = true } = {}) {
  if (value === undefined || value === null || value === '') {
    return CORE_EVENT_SCHEMA_VERSION;
  }
  if (typeof value === 'number' && Number.isInteger(value) && allowLegacySchemaVersion) {
    return `v${value}`;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (/^v\d+$/.test(trimmed)) {
      return trimmed;
    }
    if (/^\d+$/.test(trimmed) && allowLegacySchemaVersion) {
      return `v${trimmed}`;
    }
  }
  return null;
}

export function inferCoreEventChannel(eventType, payload = {}) {
  const event = String(eventType || '').toLowerCase();
  if (event.includes('whatsapp')) {
    return 'whatsapp';
  }
  if (event.includes('push')) {
    return 'push';
  }
  if (event.includes('email') || event.includes('unsubscribed')) {
    return 'email';
  }
  if (payload?.channel && CORE_EVENT_CHANNELS.includes(String(payload.channel).toLowerCase())) {
    return String(payload.channel).toLowerCase();
  }
  if (event.startsWith('share.') || event.startsWith('user.') || event.startsWith('analysis.')) {
    return 'web';
  }
  if (event.startsWith('outbound.') || event.startsWith('flow.') || event.startsWith('insight.')) {
    return 'system';
  }
  return 'unknown';
}

export function normalizeCoreEventInput(input = {}, options = {}) {
  const errors = [];
  const warnings = [];
  if (!_isPlainObject(input)) {
    return { ok: false, errors: ['CoreEvent payload must be an object'], warnings, normalized: null };
  }

  const payload = _isPlainObject(input.payload)
    ? input.payload
    : _isPlainObject(input.data)
      ? input.data
      : {};
  const eventType = _trim(input.event_type || input.event || input.type || options.eventType);
  const channel = _trim(input.channel || options.channel || inferCoreEventChannel(eventType, payload)).toLowerCase();
  const sourceWorkerRaw = _trim(input.source_worker || input.sourceWorker || options.sourceWorker);
  const invalidSourceWorker = Boolean(sourceWorkerRaw) && !CORE_EVENT_SOURCE_WORKERS.includes(sourceWorkerRaw);
  const sourceWorker = CORE_EVENT_SOURCE_WORKERS.includes(sourceWorkerRaw)
    ? sourceWorkerRaw
    : _trim(options.defaultSourceWorker || 'visibility-analytics');
  const tenantId = _trim(
    input.tenant_id || input.tenantId || input.site_id || input.siteId || options.defaultTenantId
  );
  const timestamp = _trim(input.timestamp || input.occurredAt || options.timestamp);
  const ingestionTimestamp = _trim(
    input.ingestion_timestamp || input.ingestionTimestamp || options.ingestionTimestamp || new Date().toISOString()
  );
  const schemaVersion = _normalizeSchemaVersion(input.schema_version ?? input.schemaVersion ?? options.schemaVersion, {
    allowLegacySchemaVersion: options.allowLegacySchemaVersion !== false,
  });
  let eventId = _trim(input.event_id || input.eventId || options.eventId);
  let correlationId = _trim(input.correlation_id || input.correlationId || options.correlationId);

  if (!eventId && options.allowGeneratedIds !== false) {
    eventId = crypto.randomUUID();
  }
  if (!correlationId && options.allowGeneratedIds !== false) {
    correlationId = crypto.randomUUID();
  }

  if (!eventId) {
    errors.push('Missing required CoreEvent field: event_id');
  } else if (!_isUuid(eventId)) {
    errors.push('event_id must be a UUID');
  }
  if (!correlationId) {
    errors.push('Missing required CoreEvent field: correlation_id');
  } else if (!_isUuid(correlationId)) {
    errors.push('correlation_id must be a UUID');
  }
  if (!tenantId) {
    errors.push('Missing required CoreEvent field: tenant_id');
  }
  if (!sourceWorkerRaw && !options.defaultSourceWorker) {
    errors.push('Missing required CoreEvent field: source_worker');
  } else if (invalidSourceWorker && options.allowSourceWorkerNormalization !== true) {
    errors.push(`Unsupported source_worker: ${sourceWorkerRaw}`);
  } else if (!CORE_EVENT_SOURCE_WORKERS.includes(sourceWorker)) {
    errors.push(`Unsupported source_worker: ${sourceWorkerRaw || sourceWorker}`);
  } else if (sourceWorkerRaw && sourceWorkerRaw !== sourceWorker) {
    warnings.push(`source_worker normalized from ${sourceWorkerRaw} to ${sourceWorker}`);
  }
  if (!timestamp) {
    errors.push('Missing required CoreEvent field: timestamp');
  } else if (_parseTimestamp(timestamp) === null) {
    errors.push('timestamp must be ISO-8601 parseable');
  }
  if (!ingestionTimestamp || _parseTimestamp(ingestionTimestamp) === null) {
    errors.push('ingestion_timestamp must be ISO-8601 parseable');
  }
  if (!eventType) {
    errors.push('Missing required CoreEvent field: event_type');
  }
  if (!CORE_EVENT_CHANNELS.includes(channel)) {
    errors.push(`Unsupported channel: ${channel || '(missing)'}`);
  }
  if (schemaVersion !== CORE_EVENT_SCHEMA_VERSION) {
    errors.push(`schema_version ${schemaVersion || '(invalid)'} is not supported; current ${CORE_EVENT_SCHEMA_VERSION}`);
  }

  const timestampMs = _parseTimestamp(timestamp);
  const ingestionMs = _parseTimestamp(ingestionTimestamp);
  const latencyMs = timestampMs !== null && ingestionMs !== null ? Math.max(0, ingestionMs - timestampMs) : 0;
  const maxLatencyMs = Number(options.maxLatencyMs || 24 * 60 * 60 * 1000);
  if (latencyMs > maxLatencyMs) {
    warnings.push(`Event latency ${latencyMs}ms exceeds ${maxLatencyMs}ms`);
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings, normalized: null };
  }

  return {
    ok: true,
    errors,
    warnings,
    normalized: {
      event_id: eventId,
      correlation_id: correlationId,
      tenant_id: tenantId,
      source_worker: sourceWorker,
      timestamp,
      ingestion_timestamp: ingestionTimestamp,
      latency_ms: latencyMs,
      event_type: eventType,
      channel,
      schema_version: schemaVersion,
      decision_id: _trim(input.decision_id || input.decisionId || payload.decisionId),
      action_id: _trim(input.action_id || input.actionId || payload.actionId),
      message_id: _trim(input.message_id || input.messageId || payload.messageId),
      outcome_id: _trim(input.outcome_id || input.outcomeId || payload.outcomeId),
      payload,
    },
  };
}

import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
const _BRAND_PRODUCT_NAME = PLATFORM_DEFAULTS.productName;

// ═══════════════════════════════════════════════════════════════════
// SHAPE DEFINITION (JSDoc + runtime defaults)
// ═══════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} ConsolidatedSummary
 * @property {number} totalClicks
 * @property {number} totalImpressions
 * @property {number} avgCTR
 * @property {number} avgPosition
 * @property {string[]} topPerformingPages
 * @property {string[]} lowPerformingPages
 * @property {string[]} topQueries
 * @property {string[]} strikingDistance
 * @property {string[]} highImpLowCtr
 * @property {'increasing'|'decreasing'|'stable'} trafficTrend
 * @property {number} cfVisitors
 * @property {number} cfPageViews
 * @property {number} cfCacheHitRate
 */

/**
 * @typedef {Object} ConsolidatedMetadata
 * @property {string|null} extractedAt        - ISO timestamp
 * @property {string|null} gscEndDate         - Last date of GSC data
 * @property {number|null} dataLagDays        - Days between now and gscEndDate
 * @property {{start:string,end:string}|null} dateRange
 * @property {number} sourceCount             - Number of data sources
 * @property {{gscQueries:number,gscPages:number,bingQueries:number,cfCountries:number}} dimensions
 */

/**
 * @typedef {Object} GSCData
 * @property {Array<{query:string,clicks:number,impressions:number,ctr:number,position:number}>} queries
 * @property {Array<{page:string,clicks:number,impressions:number,ctr:number,position:number}>} pages
 * @property {Array<{query:string,date:string,clicks:number,impressions:number,ctr:number,position:number}>} queryDateSeries
 * @property {Array<{date:string,clicks:number,impressions:number,ctr:number,position:number}>} dailyTotals
 * @property {Object|null} queryPageMap
 * @property {Object|null} querySparklines
 */

/**
 * @typedef {Object} ConsolidatedData
 * @property {ConsolidatedSummary} summary
 * @property {ConsolidatedMetadata} metadata
 * @property {GSCData|null} gsc
 * @property {Object|null} bing
 * @property {Object|null} cloudflare
 * @property {Object|null} firebase       — GA4: sessions, pageviews, traffic sources, AI-agent referrals
 * @property {Object|null} vercel         — Vercel edge analytics: visitors, web vitals, referrers
 * @property {Object|null} netlify        — Netlify server-side analytics: pageviews, bandwidth, sources
 * @property {Object|null} shopify
 * @property {Object|null} deviceBreakdown
 * @property {Object|null} geoBreakdown
 * @property {Object|null} searchAppearances
 * @property {string|null} cachedAt
 */

/**
 * @typedef {Object} AIResult
 * @property {string} timestamp
 * @property {string|null} response
 * @property {string|null} source
 * @property {string|null} model
 * @property {string|null} summary
 * @property {Array<{id:string,title:string,explanation:string,priority:string,complexity:string,timeToImplement:string}>} recommendations
 * @property {string|null} analysis
 * @property {{topOpportunities:string[],riskAreas:string[],successMetrics:string[]}|null} insights
 */

/**
 * @typedef {Object} AIEngineStatus
 * @property {boolean} enabled
 * @property {boolean} available
 * @property {string|null} connectionMethod
 * @property {string[]} capabilities
 * @property {Object} providers
 */

/**
 * @typedef {Object} WeeklyMissionState
 * @property {string[]} completed                  - IDs of completed tasks this week
 * @property {Array<{taskId:string,completedAt:string,impactedMetrics:string[],estimatedImpact:string}>} completionRecords
 * @property {string|null} weekKey                 - e.g. "wm-week-2024-01-15"
 */

/**
 * @typedef {Object} ImpactData
 * @property {Array} measurements                  - From getEffectivenessSummary
 * @property {Array} checkIns                      - Generated by impact-tracker
 */

/**
 * @typedef {Object} LoopProofSummary
 * @property {string} schemaVersion
 * @property {string|null} generatedAt
 * @property {string|null} tenantId
 * @property {string|null} subjectId
 * @property {string|null} correlationId
 * @property {string} loopStatus
 * @property {Object} signal
 * @property {Object} decision
 * @property {Object} dispatch
 * @property {Object} execution
 * @property {Object} outcome
 * @property {Object} learning
 * @property {string[]} humanControls
 * @property {Array<Object>} smallWins
 * @property {Object} nextMove
 */

/**
 * @typedef {Object} AmplificationInsights
 * @property {string} schemaVersion
 * @property {string|null} generatedAt
 * @property {{days:number,baselineDays:number}} window
 * @property {number|null} score
 * @property {{
 *   score:number|null,
 *   coverage:number|null,
 *   freshness:number|null,
 *   attributionIntegrity:number|null,
 *   sampleAdequacy:number|null,
 *   markingPrecision:number|null
 * }} confidence
 * @property {{
 *   reachBreadth:number|null,
 *   mixEfficiency:number|null,
 *   audienceFit:number|null,
 *   crowdingAdvantage:number|null,
 *   learningVelocity:number|null
 * }} lenses
 * @property {Array<Object>} channels
 * @property {{days:number,series:Array<Object>}} trend
 * @property {Array<Object>} recommendedActions
 */

/**
 * @typedef {Object} Branding
 * @property {string} productName
 * @property {string} [tagline]
 * @property {string} [logoUrl]
 * @property {string} [faviconUrl]
 * @property {string} [ogImageUrl]
 * @property {string} [primaryColor]
 * @property {string} [secondaryColor]
 * @property {string} [accentColor]
 * @property {string} [accentHoverColor]
 * @property {string} [accentBgColor]
 * @property {string} [successColor]
 * @property {string} [errorColor]
 * @property {string} [fontFamily]
 * @property {string} [reportFooter]
 * @property {string} [dashboardTitle]
 * @property {string} [customCss]
 * @property {string} [customJs]
 */

/**
 * @typedef {Object} TenantInfo
 * @property {string} siteId
 * @property {string} domain
 * @property {string} displayName
 */

/**
 * @typedef {Object} AuthContext
 * @property {boolean} isAuthenticated
 * @property {string|null} logoutUrl
 * @property {string|null} loginUrl
 */

/**
 * @typedef {Object} Injections
 * @property {string} afterHeader
 * @property {string} beforeBody
 */

/**
 * Full AnalyticsData contract — the input to renderCockpit().
 *
 * @typedef {Object} AnalyticsData
 *
 * ── Core data ─────────────────────────────────────────────────────
 * @property {ConsolidatedData} consolidatedData       - The canonical merged dataset
 *
 * ── Analysis modules ──────────────────────────────────────────────
 * @property {Object|null} opportunities               - Keyword opportunity scoring
 * @property {Object|null} trends                      - Trend analysis (sparklines, direction)
 * @property {Object|null} clusters                    - Topic/keyword clusters
 * @property {Object|null} intentAnalysis              - Search intent classification
 * @property {Object|null} serpAnalysis                - SERP competitor analysis
 * @property {Object|null} indexingResults             - Indexing / crawl status
 * @property {Object|null} anomalyResults              - Anomaly detection results
 * @property {Object|null} predictions                 - AI forecasts / predictions
 *
 * ── AI layer ──────────────────────────────────────────────────────
 * @property {AIResult|null} aiResult                  - AI recommendation result
 * @property {Array<Object>} recommendationBatches     - Historical rec batches
 * @property {AIEngineStatus} aiEngineStatus           - AI engine availability
 *
 * ── Content intelligence ──────────────────────────────────────────
 * @property {Object|null} contentAudit                - Content audit results
 * @property {Object|null} contentRewrites             - AI-generated content rewrites
 * @property {Object|null} contentBriefs               - Content brief suggestions
 *
 * ── Technical / performance ───────────────────────────────────────
 * @property {Object|null} pageSpeed                   - Core Web Vitals / PageSpeed data
 * @property {Object|null} backlinks                   - Backlink profile
 * @property {Object|null} backlinkTrends              - Backlink trends over time
 *
 * ── User state (per-user, per-session) ────────────────────────────
 * @property {WeeklyMissionState|null} weeklyMissionState - Weekly mission progress
 * @property {ImpactData|null} impactData              - Action impact measurements
 * @property {Array<Object>} distributionSurfaceRegistry - Persisted distribution monitoring registry
 * @property {LoopProofSummary} loopProof               - Closed-loop adoption proof summary
 *
 * ── AEO / ownership overlays ──────────────────────────────────────
 * @property {Object|null} aeoReadiness                - AEO readiness scorecard and evidence
 * @property {Object|null} discoverySignals            - robots/sitemap/llms discovery probe state
 * @property {Object|null} mentionCitationTelemetry    - Mention vs citation split telemetry
 * @property {Object|null} governanceSlo               - Governance outcome summary for recent decisions
 * @property {AmplificationInsights} amplificationInsights - Amplification lens scorecard and confidence envelope
 *
 * ── UI context ────────────────────────────────────────────────────
 * @property {boolean} cockpitLazyViewsEnabled         - Enables lazy SSR placeholders for heavy tabs
 * @property {Branding} branding                       - White-label branding
 * @property {TenantInfo} tenantInfo                   - Tenant identification
 * @property {AuthContext|null} authContext             - Auth state for UI
 * @property {Injections} injections                   - HTML injections (banners, etc.)
 */
// ═══════════════════════════════════════════════════════════════════
// DEFAULT VALUES — Safe defaults for every field
// ═══════════════════════════════════════════════════════════════════

/** @returns {ConsolidatedSummary} */
export function defaultSummary() {
  return {
    totalClicks: 0,
    totalImpressions: 0,
    avgCTR: 0,
    avgPosition: 0,
    topPerformingPages: [],
    lowPerformingPages: [],
    topQueries: [],
    strikingDistance: [],
    highImpLowCtr: [],
    trafficTrend: 'stable',
    cfVisitors: 0,
    cfPageViews: 0,
    cfCacheHitRate: 0,
  };
}

/** @returns {ConsolidatedMetadata} */
export function defaultMetadata() {
  return {
    extractedAt: null,
    gscEndDate: null,
    dataLagDays: null,
    dateRange: null,
    sourceCount: 0,
    dimensions: { gscQueries: 0, gscPages: 0, bingQueries: 0, cfCountries: 0 },
  };
}

/** @returns {ConsolidatedData} */
export function defaultConsolidatedData() {
  return {
    summary: defaultSummary(),
    metadata: defaultMetadata(),
    gsc: null,
    bing: null,
    cloudflare: null,
    firebase: null,
    vercel: null,
    netlify: null,
    shopify: null,
    deviceBreakdown: null,
    geoBreakdown: null,
    searchAppearances: null,
    cachedAt: null,
  };
}

/** @returns {AIEngineStatus} */
export function defaultAIEngineStatus() {
  return {
    enabled: false,
    available: false,
    connectionMethod: null,
    capabilities: [],
    providers: {},
  };
}

/** @returns {Branding} */
export function defaultBranding() {
  return {
    productName: _BRAND_PRODUCT_NAME,
    tagline: PLATFORM_DEFAULTS.tagline,
    logoUrl: PLATFORM_DEFAULTS.logoUrl,
    faviconUrl: PLATFORM_DEFAULTS.faviconUrl,
    ogImageUrl: PLATFORM_DEFAULTS.ogImageUrl,
    primaryColor: PLATFORM_DEFAULTS.primaryColor,
    secondaryColor: PLATFORM_DEFAULTS.secondaryColor,
    accentColor: PLATFORM_DEFAULTS.accentColor,
    accentHoverColor: PLATFORM_DEFAULTS.accentHoverColor,
    accentBgColor: PLATFORM_DEFAULTS.accentBgColor,
    successColor: PLATFORM_DEFAULTS.successColor,
    errorColor: PLATFORM_DEFAULTS.errorColor,
    fontFamily: PLATFORM_DEFAULTS.fontFamily,
    dashboardTitle: PLATFORM_DEFAULTS.dashboardTitle,
    reportFooter: PLATFORM_DEFAULTS.reportFooter,
    customCss: PLATFORM_DEFAULTS.customCss,
    customJs: PLATFORM_DEFAULTS.customJs,
  };
}

/** @returns {TenantInfo} */
export function defaultTenantInfo() {
  return { siteId: '', domain: '', displayName: '' };
}

/** @returns {Injections} */
export function defaultInjections() {
  return { afterHeader: '', beforeBody: '' };
}

/** @returns {LoopProofSummary} */
export function defaultLoopProofSummary() {
  return {
    schemaVersion: 'loop-proof-summary.v1',
    generatedAt: null,
    tenantId: null,
    subjectId: null,
    correlationId: null,
    loopStatus: 'observing',
    signal: {
      source: 'visibility-analytics',
      detectedAt: null,
      evidence: {
        hasRecommendationOutcomes: false,
        hasImpactData: false,
        hasOutboundStats: false,
      },
    },
    decision: {
      source: 'matrikz',
      activeActions: 0,
      completedActions: 0,
      cumulativeImpact: null,
    },
    dispatch: {
      source: 'visibility-marketing',
      status: 'not_configured',
      cadence: null,
      pendingApprovals: 0,
    },
    execution: {
      source: 'skrip',
      channelHealth: 'pending_staging_proof',
      funnel: {
        discovered: 0,
        qualified: 0,
        sent: 0,
        engaged: 0,
        converted: 0,
      },
    },
    outcome: {
      recommendationOutcomes: null,
      impactCheckIns: 0,
      smallWinCount: 0,
    },
    learning: {
      priorUpdated: null,
      calibrationDelta: null,
      governanceDecisions: 0,
      evidenceState: 'pending_staging_proof',
    },
    metadata: {
      telemetry_health: null,
      measurement_state: 'pending_staging_proof',
      autonomy_tier: 'observe_only',
      caveats: [],
    },
    humanControls: [
      'approve',
      'pause',
      'edit',
      'override',
      'add_context',
      'mark_irrelevant',
      'escalate',
    ],
    smallWins: [],
    nextMove: {
      owner: 'agent',
      action: 'continue_observing',
    },
  };
}

/** @returns {AmplificationInsights} */
export function defaultAmplificationInsights() {
  return {
    schemaVersion: 'amplification-insights.v1',
    generatedAt: null,
    window: {
      days: 28,
      baselineDays: 84,
    },
    score: null,
    confidence: {
      score: null,
      coverage: null,
      freshness: null,
      attributionIntegrity: null,
      sampleAdequacy: null,
      markingPrecision: null,
    },
    lenses: {
      reachBreadth: null,
      mixEfficiency: null,
      audienceFit: null,
      crowdingAdvantage: null,
      learningVelocity: null,
    },
    channels: [],
    trend: {
      days: 28,
      series: [],
    },
    recommendedActions: [],
  };
}

/**
 * Complete default AnalyticsData — every field present, zero/null/empty.
 * Merge actual data on top of this to guarantee the contract.
 *
 * @returns {AnalyticsData}
 */
export function defaultAnalyticsData() {
  return {
    // Core data
    consolidatedData: defaultConsolidatedData(),

    // Analysis modules
    opportunities: null,
    trends: null,
    clusters: null,
    intentAnalysis: null,
    serpAnalysis: null,
    indexingResults: null,
    anomalyResults: null,
    predictions: null,

    // AI layer
    aiResult: null,
    recommendationBatches: [],
    aiEngineStatus: defaultAIEngineStatus(),

    // Content intelligence
    contentAudit: null,
    contentRewrites: null,
    contentBriefs: null,

    // Technical / performance
    pageSpeed: null,
    backlinks: null,
    backlinkTrends: null,

    // User state
    weeklyMissionState: null,
    impactData: null,
    distributionSurfaceRegistry: [],
    loopProof: defaultLoopProofSummary(),

    // Insights & link analysis
    insightsEngine: null,
    linkProspects: null,
    ownershipTrendline: null,
    outboundStats: null,
    governanceSlo: null,
    telemetryHealth: null,
    shareMetadata: null,

    // AEO / ownership overlays
    aeoReadiness: null,
    discoverySignals: null,
    mentionCitationTelemetry: null,
    amplificationInsights: defaultAmplificationInsights(),

    // UI context
    cockpitLazyViewsEnabled: false,
    branding: defaultBranding(),
    tenantInfo: defaultTenantInfo(),
    authContext: null,
    injections: defaultInjections(),
  };
}
