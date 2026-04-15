/**
 * Data processing, computation helpers, and section visibility gating.
 */

/**
 * Section gate — checks appState.sections for a given section name.
 * Returns the content if 'render', an empty-state card if 'empty',
 * a locked card if 'locked', or '' if 'hidden'.
 * Falls back to rendering content when appState is not wired (backwards compat).
 *
 * @param {string} sectionName — key in appState.sections (e.g. 'aiForecasts')
 * @param {object} d — the computed cockpit data (must have d.appState)
 * @param {function} contentFn — returns HTML string when section should render
 * @param {object} [opts] — { emptyText, lockedText, emptyHtml }
 * @returns {string} HTML
 */
/** Map section names to the minimum tier that unlocks them and a human label. */
const SECTION_TIER_MAP = {
  aiContentRewrites: { tier: 'Pro', label: 'AI Content Rewrites' },
  aiForecasts: { tier: 'Pro', label: 'AI Forecasting' },
  aiContentDepth: { tier: 'Pro', label: 'Content Depth Analysis' },
  aiSchemaGenerator: { tier: 'Pro', label: 'Schema Markup Generator' },
};

export function sectionGate(sectionName, d, contentFn, opts = {}) {
  const state = d.appState?.sections?.[sectionName];

  // No appState wired → backwards compat: always render (existing ad-hoc checks in content handle empty data)
  if (!state) {
    return contentFn();
  }

  switch (state) {
    case 'render':
      return contentFn();
    case 'empty':
      if (opts.emptyHtml) {
        return opts.emptyHtml;
      }
      return `<div class="section-empty-state"><span class="empty-icon">📭</span><p>${opts.emptyText || 'No data available yet. Connect a data source or run analysis.'}</p></div>`;
    case 'locked': {
      const info = SECTION_TIER_MAP[sectionName];
      const featureLabel = info?.label || 'This feature';
      const tierLabel = info?.tier || 'a paid';
      const lockedText = opts.lockedText || `${featureLabel} requires a ${tierLabel} plan.`;
      return `<div class="section-locked-state">
  <span class="locked-icon">🔒</span>
  <p>${lockedText}</p>
  <a href="/my/billing" class="upgrade-link">Upgrade to ${tierLabel}</a>
</div>`;
    }
    case 'hidden':
    default:
      return '';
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

export function buildClientDataJSON(d) {
  // Only include fields that client-side JS modules actually read.
  // Removed 21 server-only fields that were bloating the payload
  // (quickWins, progress, verdict, aiSummary, impactData, etc.)
  // export.mjs dumps D as JSON — leaner but still has all render-relevant data.
  const payload = {
    ranked: d.ranked.map((p) => ({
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
    })),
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
