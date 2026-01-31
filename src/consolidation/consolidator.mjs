/**
 * Data Consolidation Engine
 * Normalizes and layers data from multiple sources
 */

export async function consolidateData(extractionResults, env) {
  const { gsc, bing, cloudflare } = extractionResults;

  // Extract summaries from each source
  const gscSummary = gsc && !gsc.error ? extractGSCSummary(gsc) : null;
  const bingSummary = bing && !bing.error ? extractBingSummary(bing) : null;
  const cfSummary = cloudflare && !cloudflare.error ? extractCloudFlareSummary(cloudflare) : null;

  // Build overall summary
  const summary = buildSummary(gscSummary, bingSummary, cfSummary);

  const consolidated = {
    timestamp: new Date().toISOString(),
    period: {
      start: getPeriodStart(),
      end: new Date().toISOString()
    },
    summary,
    gsc: gsc && !gsc.error ? gsc : null,
    bing: bing && !bing.error ? bing : null,
    cloudflare: cloudflare && !cloudflare.error ? cloudflare : null,
    metadata: {
      extractedAt: new Date().toISOString(),
      dataAgeInHours: 0,
      sourceCount: [gsc && !gsc.error, bing && !bing.error, cloudflare && !cloudflare.error].filter(Boolean).length
    }
  };

  return consolidated;
}

function extractGSCSummary(gsc) {
  if (!gsc.queries || gsc.queries.length === 0) {
    return null;
  }

  const topQueries = gsc.queries
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10)
    .map(q => q.query);

  const avgCTR = gsc.queries.reduce((sum, q) => sum + q.ctr, 0) / gsc.queries.length;
  const avgPosition = gsc.queries.reduce((sum, q) => sum + q.position, 0) / gsc.queries.length;

  const lowPerformingPages = (gsc.pages || [])
    .filter(p => p.ctr < 0.02)
    .map(p => p.page);

  return {
    topQueries,
    avgCTR: parseFloat(avgCTR.toFixed(4)),
    avgPosition: parseFloat(avgPosition.toFixed(1)),
    lowPerformingPages
  };
}

function extractBingSummary(bing) {
  if (!bing.queries || bing.queries.length === 0) {
    return null;
  }

  const topQueries = bing.queries
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 5)
    .map(q => q.query);

  const avgCTR = bing.queries.reduce((sum, q) => sum + q.ctr, 0) / bing.queries.length;

  return {
    topQueries,
    avgCTR: parseFloat(avgCTR.toFixed(4)),
    trafficBreakdown: bing.traffic
  };
}

function extractCloudFlareSummary(cloudflare) {
  return {
    totalRequests: cloudflare.traffic.requests,
    pageViews: cloudflare.traffic.pageViews,
    visitors: cloudflare.traffic.visitors,
    bounceRate: cloudflare.traffic.bounceRate,
    cacheHitRate: cloudflare.cacheStats.cacheHitRate
  };
}

function buildSummary(gscSummary, bingSummary, cfSummary) {
  const topPerformingPages = extractTopPerformingPages(gscSummary, bingSummary);
  const lowPerformingPages = gscSummary?.lowPerformingPages || [];
  const topQueries = [
    ...(gscSummary?.topQueries || []),
    ...(bingSummary?.topQueries || [])
  ].filter((v, i, a) => a.indexOf(v) === i).slice(0, 15);

  const avgCTR = gscSummary?.avgCTR || 0;
  const avgPosition = gscSummary?.avgPosition || 0;

  // Determine traffic trend
  let trafficTrend = 'stable';
  if (cfSummary && cfSummary.pageViews > 5000) {
    trafficTrend = 'increasing'; // Placeholder
  }

  return {
    topPerformingPages,
    lowPerformingPages,
    topQueries,
    trafficTrend,
    avgCTR,
    avgPosition
  };
}

function extractTopPerformingPages(gscSummary, bingSummary) {
  if (!gscSummary || !gscSummary.pages) {
    return [];
  }

  // Placeholder - would need full pages data
  return [];
}

function getPeriodStart() {
  const date = new Date();
  date.setDate(date.getDate() - 28);
  return date.toISOString();
}
