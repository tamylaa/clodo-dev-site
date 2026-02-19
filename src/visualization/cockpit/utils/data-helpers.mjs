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
    quickWins: d.quickWins,
    scatter: d.scatterData,
    geo: d.geoData,
    sparklines: d.sparklineData,
    health: d.health,
    kpis: d.kpis,
    progress: d.progress,
    meta: d.meta,
    siteStats: d.siteStats || {},
    keywordTrends: d.keywordTrends || {},
    verdict: d.verdict || null,
    aiSummary: d.aiSummary || null,
    aiEngineStatus: d.aiEngineStatus || null,
    contentRewrites: d.contentRewrites || null,
    aiForecasts: d.aiForecasts || null,
    wowDeltas: d.wowDeltas || null,
    impactData: d.impactData || null,
    kpiTrend: d.kpiTrend || null,
    actionEvents: d.actionEvents || [],
    // Newly surfaced data for client-side rendering
    intentAnalysis: d.intentAnalysis || null,
    serpAnalysis: d.serpAnalysis ? { competitors: (d.serpAnalysis.competitors || []).slice(0, 15) } : null,
    indexingResults: d.indexingResults || null,
    geoOpportunities: d.geoOpportunities || [],
    contentInsights: d.contentInsights
      ? { summary: d.contentInsights.summary || null, pages: (d.contentInsights.pages || []).slice(0, 20) }
      : null,
    pageSpeed: d.pageSpeed || null,
    // ── Diagnostic engine outputs ───────────────────────────
    timeContext: d.timeContext || null,
    periodKPIs: d.periodKPIs || null,
    diagnosis: d.diagnosis || null,
    // ── New Pulse card data ─────────────────────────────────
    page1ZeroClickCount: d.page1ZeroClickCount || 0,
    page1ZeroClickCountPrev: d.page1ZeroClickCountPrev ?? null,
    nearMissCount: d.nearMissCount || 0,
    potentialDelta: d.potentialDelta ?? null,
    weeklyAggregates: d.weeklyAggregates || [],
    siteTier: d.siteTier || 'nascent',
  };
  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
