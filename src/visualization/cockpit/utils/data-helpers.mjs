/**
 * Data processing and computation helpers
 */

export function getJourneyLensData(intentAnalysis) {
  const intentDist = intentAnalysis?.distribution || {};
  const totalIntentQueries =
    Object.values(intentDist).reduce((s, v) => s + (typeof v === 'number' ? v : v.count || 0), 0) || 0;
  const transactionalCount =
    typeof intentDist.transactional === 'number' ? intentDist.transactional : intentDist.transactional?.count || 0;
  const commercialCount =
    typeof intentDist.commercial === 'number' ? intentDist.commercial : intentDist.commercial?.count || 0;
  const informationalCount =
    typeof intentDist.informational === 'number' ? intentDist.informational : intentDist.informational?.count || 0;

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
    contentAudit.pages?.reduce((n, p) => n + ((p.issues || p.seoIssues || []).length > 0 ? 1 : 0), 0) || 0;
  return { contentIssueCount };
}

export function getRankedSummary(ranked) {
  const activeCount = ranked.filter((p) => p.status === 'acted' || p.status === 'in-progress').length;
  const completedCount = ranked.filter((p) => p.status === 'completed').length;
  const readyCount = ranked.filter((p) => !p.status || p.status === 'generated' || p.status === 'not-started').length;

  return {
    activeCount,
    completedCount,
    readyCount,
    total: ranked.length,
  };
}

export function getMissedClicks(kpis) {
  return kpis.impressions > 0 && kpis.ctr < 5 ? Math.round(kpis.impressions * (0.05 - kpis.ctr / 100)) : 0;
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
    })),
    // ── Client-consumed fields (used by modules) ────────────
    scatter: d.scatterData,                    // explore-charts, navigation
    geo: d.geoData,                            // explore-charts
    sparklines: d.sparklineData,               // explore-charts
    health: d.health,                          // ai
    kpis: d.kpis,                              // ai
    meta: d.meta,                              // context (export uses whole D)
    siteStats: d.siteStats || {},              // ai
    keywordTrends: d.keywordTrends || {},       // ai
    contentRewrites: d.contentRewrites || null, // actions
    aiForecasts: d.aiForecasts || null,         // ai
    kpiTrend: d.kpiTrend || null,              // explore-charts, period-toggle
    actionEvents: d.actionEvents || [],        // explore-charts
    diagnosis: d.diagnosis || null,            // period-toggle
  };
  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
