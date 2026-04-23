/**
 * Data Consolidation Engine
 * Normalizes, layers, and cross-references multi-dimensional data from all sources.
 * Produces a rich consolidated dataset for analysis engines and AI prompt construction.
 *
 * DO NOT EDIT DIRECTLY without updating src/consolidation/CLAUDE.md and human review.
 */

export async function consolidateData(extractionResults, env) {
  const { gsc, bing, cloudflare, shopify, firebase, vercel, netlify } = extractionResults;

  // Phase C12: an extractor may return `{ status: 'skipped'|'failed', reason }`
  // instead of bare `null` to preserve diagnostic context. Treat those shapes
  // as "no data" here so the consolidator doesn't attempt to read data fields
  // off a skip marker, while the marker itself is still surfaced through
  // `buildSourceHealthEntry` → `metadata.sourceHealth[]`.
  const isUsable = (r) =>
    r && !r.error && r.status !== 'skipped' && r.status !== 'failed';

  const hasGsc = isUsable(gsc);
  const hasBing = isUsable(bing);
  const hasCf = isUsable(cloudflare);
  const hasShopify = isUsable(shopify) && shopify.products;
  const hasFirebase = isUsable(firebase) && firebase.success !== false;
  const hasVercel = isUsable(vercel) && vercel.success !== false;
  const hasNetlify = isUsable(netlify) && netlify.success !== false;

  // ── Source summaries ──────────────────────────────────────────────────
  const gscSummary = hasGsc ? extractGSCSummary(gsc) : null;
  const bingSummary = hasBing ? extractBingSummary(bing) : null;
  const cfSummary = hasCf ? extractCloudFlareSummary(cloudflare) : null;
  const shopifySummary = hasShopify ? extractShopifySummary(shopify) : null;
  const firebaseSummary = hasFirebase ? extractFirebaseSummary(firebase) : null;
  const vercelSummary = hasVercel ? extractVercelSummary(vercel) : null;
  const netlifySummary = hasNetlify ? extractNetlifySummary(netlify) : null;

  // ── Cross-dimensional analysis ────────────────────────────────────────
  const deviceBreakdown = hasGsc ? buildDeviceBreakdown(gsc) : null;
  const geoBreakdown = hasGsc ? buildGeoBreakdown(gsc) : null;
  const queryPageMapping = hasGsc ? buildQueryPageMapping(gsc) : null;
  const dailyTrends = buildDailyTrends(
    hasGsc ? gsc : null,
    hasCf ? cloudflare : null,
    hasBing ? bing : null,
    hasFirebase ? firebase.data || firebase : null,
    hasVercel ? vercel.data || vercel : null,
    hasNetlify ? netlify.data || netlify : null
  );
  const searchAppearances = hasGsc && gsc.searchAppearance ? gsc.searchAppearance : [];

  // ── Shopify ↔ GSC cross-referencing ───────────────────────────────────
  const shopifySearchCorrelation =
    hasShopify && hasGsc ? buildShopifySearchCorrelation(shopify, gsc) : null;

  // ── Top-level summary ─────────────────────────────────────────────────
  const summary = buildSummary(
    gscSummary,
    bingSummary,
    cfSummary,
    dailyTrends,
    hasGsc ? gsc : null,
    { firebaseSummary, vercelSummary, netlifySummary }
  );
  if (shopifySummary) {
    summary.shopify = shopifySummary;
  }
  if (firebaseSummary) {
    summary.firebase = firebaseSummary;
  }
  if (vercelSummary) {
    summary.vercel = vercelSummary;
  }
  if (netlifySummary) {
    summary.netlify = netlifySummary;
  }

  const consolidated = {
    timestamp: new Date().toISOString(),
    period: {
      start:
        hasGsc && gsc.period?.startDate
          ? new Date(gsc.period.startDate).toISOString()
          : getPeriodStart(),
      end: new Date().toISOString(),
    },
    summary,

    // Cross-dimensional insights
    deviceBreakdown,
    geoBreakdown,
    queryPageMapping,
    dailyTrends,
    searchAppearances,

    // Shopify-specific
    shopifySearchCorrelation,

    // Raw source data (for downstream analysis engines)
    gsc: hasGsc ? gsc : null,
    bing: hasBing ? bing : null,
    cloudflare: hasCf ? cloudflare : null,
    firebase: hasFirebase ? firebase.data || firebase : null,
    vercel: hasVercel ? vercel.data || vercel : null,
    netlify: hasNetlify ? netlify.data || netlify : null,
    shopify: hasShopify ? shopify : null,

    metadata: {
      extractedAt: new Date().toISOString(),
      dataAgeInHours: 0,
      sourceCount: [hasGsc, hasBing, hasCf, hasShopify, hasFirebase, hasVercel, hasNetlify].filter(
        Boolean
      ).length,
      dateRange:
        hasGsc && gsc.period ? `${gsc.period.startDate} → ${gsc.period.endDate}` : `Last 90 days`,
      gscEndDate: hasGsc && gsc.period ? gsc.period.endDate : null,
      // Data freshness: how many calendar days between the most recent data
      // point and today. GSC has an inherent 2-day lag; anything >3 means
      // the cron likely missed a run or the API returned stale data.
      dataLagDays:
        hasGsc && gsc.period?.endDate
          ? (() => {
            const ms = Date.now() - new Date(gsc.period.endDate).getTime();
            return Number.isNaN(ms) ? null : Math.max(0, Math.round(ms / 86400000));
          })()
          : null,
      dimensions: {
        gscQueries: hasGsc ? gsc.queries?.length || 0 : 0,
        gscPages: hasGsc ? gsc.pages?.length || 0 : 0,
        gscQueryPagePairs: hasGsc ? gsc.queryPageMap?.length || 0 : 0,
        gscDays: hasGsc ? gsc.dailyTotals?.length || 0 : 0,
        bingQueries: hasBing ? bing.queries?.length || 0 : 0,
        bingDays: hasBing ? bing.dateSeries?.length || 0 : 0,
        cfTopPages: hasCf ? cloudflare.topPages?.length || 0 : 0,
        cfCountries: hasCf ? cloudflare.topCountries?.length || 0 : 0,
        shopifyProducts: hasShopify ? shopify.products?.length || 0 : 0,
        shopifyCollections: hasShopify ? shopify.collections?.length || 0 : 0,
        shopifyPages: hasShopify ? shopify.pages?.length || 0 : 0,
        shopifyBlogPosts: hasShopify ? shopify.blogPosts?.length || 0 : 0,
        firebaseSessions: firebaseSummary?.sessions || 0,
        vercelVisitors: vercelSummary?.visitors || 0,
        netlifyVisitors: netlifySummary?.visitors || 0,
      },
      connectedPlatforms: [
        hasGsc && 'gsc',
        hasBing && 'bing',
        hasCf && 'cloudflare',
        hasFirebase && 'firebase',
        hasVercel && 'vercel',
        hasNetlify && 'netlify',
        hasShopify && 'shopify',
      ].filter(Boolean),
      // Per-source health snapshot — additive field for Phase A telemetry.
      // Each entry: { source, status: 'ok' | 'skipped' | 'failed', reason? }
      // - 'ok'      : extractor returned usable data
      // - 'skipped' : no credentials configured / source not connected
      // - 'failed'  : extractor threw or returned error-shaped payload
      sourceHealth: [
        buildSourceHealthEntry('gsc', gsc, hasGsc),
        buildSourceHealthEntry('bing', bing, hasBing),
        buildSourceHealthEntry('cloudflare', cloudflare, hasCf),
        buildSourceHealthEntry('shopify', shopify, hasShopify),
        buildSourceHealthEntry('firebase', firebase, hasFirebase),
        buildSourceHealthEntry('vercel', vercel, hasVercel),
        buildSourceHealthEntry('netlify', netlify, hasNetlify),
      ],
    },
  };

  return consolidated;
}

/**
 * Classify a single extractor's outcome for the sourceHealth array.
 *
 * Phase C12/C13: extractors may now opt into richer diagnostics by
 * returning `{ status: 'skipped'|'failed', reason: '…' }` (or `{ error }`)
 * instead of bare `null`. Legacy callers that still return `null` fall
 * back to `skipped/not-connected` as before.
 *
 * @param {string} source - Extractor name (e.g. 'gsc').
 * @param {*} result - Raw extractor result (may be null / undefined / object).
 * @param {boolean} hasData - Whether the consolidator treated this source as usable.
 * @returns {{source: string, status: 'ok'|'skipped'|'failed', reason?: string}}
 */
function buildSourceHealthEntry(source, result, hasData) {
  if (hasData) {
    return { source, status: 'ok' };
  }
  if (result && typeof result === 'object') {
    // Richer shape: extractor explicitly declared its outcome + reason.
    if (result.status === 'skipped' || result.status === 'failed') {
      const entry = { source, status: result.status };
      if (result.reason) entry.reason = String(result.reason);
      return entry;
    }
    if (result.error) {
      return {
        source,
        status: 'failed',
        reason: typeof result.error === 'string' ? result.error : 'extractor-error',
      };
    }
  }
  return { source, status: 'skipped', reason: 'not-connected' };
}

// ─── GSC Summary ────────────────────────────────────────────────────────────

function extractGSCSummary(gsc) {
  const hasQueries = gsc.queries && gsc.queries.length > 0;
  const hasDailyTotals = gsc.dailyTotals && gsc.dailyTotals.length > 0;

  if (!hasQueries && !hasDailyTotals) {
    return null;
  }

  const topQueries = hasQueries
    ? gsc.queries
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 10)
      .map((q) => q.query)
    : [];

  // CRITICAL: Use dailyTotals for click/impression totals AND avgCTR.
  // dailyTotals are per-day records (date-keyed) that accumulate correctly across
  // delta merges. Query-level clicks are anonymized by Google (often 0) and query
  // aggregates cover only the extraction window, getting corrupted when a 1-day
  // delta overwrites multi-month historical data.
  const totalClicks = hasDailyTotals
    ? gsc.dailyTotals.reduce((sum, d) => sum + (d.clicks || 0), 0)
    : hasQueries
      ? gsc.queries.reduce((sum, q) => sum + (q.clicks || 0), 0)
      : 0;
  const totalImpressions = hasDailyTotals
    ? gsc.dailyTotals.reduce((sum, d) => sum + (d.impressions || 0), 0)
    : hasQueries
      ? gsc.queries.reduce((sum, q) => sum + (q.impressions || 0), 0)
      : 0;

  // Weighted CTR from authoritative dailyTotals (not anonymized per-query clicks)
  const avgCTR = totalImpressions > 0 ? totalClicks / totalImpressions : 0;

  // Weighted position by impressions (high-impression queries matter more)
  const totalImpressionsForPos = hasQueries
    ? gsc.queries.reduce((sum, q) => sum + (q.impressions || 0), 0)
    : 0;
  const avgPosition =
    hasQueries && totalImpressionsForPos > 0
      ? gsc.queries.reduce((sum, q) => sum + q.position * (q.impressions || 0), 0) /
      totalImpressionsForPos
      : 0;

  const lowPerformingPages = (gsc.pages || [])
    .filter((p) => p.ctr < 0.02 && p.impressions > 50)
    .sort((a, b) => b.impressions - a.impressions)
    .map((p) => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: p.ctr,
      position: p.position,
    }));

  const queries = gsc.queries || [];
  const highImpLowCtr = queries
    .filter((q) => q.impressions > 100 && q.ctr < 0.03)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 20)
    .map((q) => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.ctr,
      position: q.position,
    }));

  const strikingDistance = queries
    .filter((q) => q.position >= 4 && q.position <= 15 && q.impressions > 50)
    .sort((a, b) => a.position - b.position)
    .slice(0, 20)
    .map((q) => ({
      query: q.query,
      position: q.position,
      impressions: q.impressions,
      clicks: q.clicks,
    }));

  return {
    topQueries,
    avgCTR: parseFloat(avgCTR.toFixed(4)),
    avgPosition: parseFloat(avgPosition.toFixed(1)),
    totalClicks,
    totalImpressions,
    lowPerformingPages,
    highImpLowCtr,
    strikingDistance,
    queryCount: queries.length,
    pageCount: (gsc.pages || []).length,
  };
}

// ─── Bing Summary ───────────────────────────────────────────────────────────

function extractBingSummary(bing) {
  if (!bing.queries || bing.queries.length === 0) {
    return null;
  }

  const topQueries = bing.queries
    .sort((a, b) => (b.clicks || 0) - (a.clicks || 0))
    .slice(0, 5)
    .map((q) => q.query);

  const totalClicks = bing.queries.reduce((sum, q) => sum + (q.clicks || 0), 0);
  const totalImpressions = bing.queries.reduce((sum, q) => sum + (q.impressions || 0), 0);
  // Weighted CTR = totalClicks / totalImpressions
  const avgCTR = totalImpressions > 0 ? totalClicks / totalImpressions : 0;

  return {
    topQueries,
    avgCTR: parseFloat(avgCTR.toFixed(4)),
    totalClicks,
    totalImpressions,
    trafficBreakdown: bing.traffic,
    dateSeries: bing.dateSeries || [],
    pageStats: bing.pageStats || [],
  };
}

// ─── Cloudflare Summary ─────────────────────────────────────────────────────

function extractCloudFlareSummary(cloudflare) {
  return {
    totalRequests: cloudflare.traffic?.requests || 0,
    pageViews: cloudflare.traffic?.pageViews || 0,
    visitors: cloudflare.traffic?.visitors || 0,
    bounceRate: cloudflare.traffic?.bounceRate || 0,
    dataTransferred: cloudflare.traffic?.dataTransferred || 0,
    cacheHitRate: cloudflare.cacheStats?.cacheHitRate || 0,
    topPages: (cloudflare.topPages || []).slice(0, 20),
    topCountries: (cloudflare.topCountries || []).slice(0, 15),
    dailyTraffic: cloudflare.dailyTraffic || [],
    // ── Enhanced fields (from CloudflareAnalyticsAdapter) ─────────
    statusCodes: cloudflare.statusCodes || null,
    botTraffic: cloudflare.botTraffic || null,
    referrers: cloudflare.referrers || null,
    contentTypes: cloudflare.contentTypes || null,
  };
}

// ─── Firebase / GA4 Summary ─────────────────────────────────────────────────

function extractFirebaseSummary(firebase) {
  // firebase.data contains the adapter's raw output; handle both shapes
  const d = firebase.data || firebase;
  const overview = d.overview || {};
  const sourceBreakdown = d.sourceBreakdown || {};

  return {
    sessions: overview.sessions || 0,
    pageviews: overview.pageviews || 0,
    activeUsers: overview.activeUsers || 0,
    newUsers: overview.newUsers || 0,
    bounceRate: overview.bounceRate || 0,
    engagementRate: overview.engagementRate || 0,
    avgSessionDuration: overview.avgSessionDuration || 0,
    conversions: overview.conversions || 0,
    // Traffic source classification (the key agentic insight)
    aiAgentReferrals: sourceBreakdown.aiAgent || 0,
    organicTraffic: sourceBreakdown.organic || 0,
    directTraffic: sourceBreakdown.direct || 0,
    socialTraffic: sourceBreakdown.social || 0,
    paidTraffic: sourceBreakdown.paid || 0,
    referralTraffic: sourceBreakdown.referral || 0,
    aiAgentSources: sourceBreakdown.aiAgentSources || [],
    topPages: (d.topPages || []).slice(0, 20),
    topEvents: (d.events || []).slice(0, 10),
  };
}

// ─── Vercel Summary ─────────────────────────────────────────────────────────

function extractVercelSummary(vercel) {
  const d = vercel.data || vercel;
  const overview = d.overview || {};
  const sourceBreakdown = d.referrerBreakdown || {};

  return {
    visitors: overview.visitors || d.visitors || 0,
    pageviews: overview.pageviews || d.pageviews || 0,
    aiAgentReferrals: sourceBreakdown.aiAgent || 0,
    organicTraffic: sourceBreakdown.organic || 0,
    directTraffic: sourceBreakdown.direct || 0,
    socialTraffic: sourceBreakdown.social || 0,
    referralTraffic: sourceBreakdown.referral || 0,
    aiAgentSources: sourceBreakdown.aiAgentSources || [],
    topPages: (d.topPages || []).slice(0, 20),
    webVitals: d.webVitals || null,
    countries: (d.countries || []).slice(0, 15),
  };
}

// ─── Netlify Summary ────────────────────────────────────────────────────────

function extractNetlifySummary(netlify) {
  const d = netlify.data || netlify;
  const overview = d.overview || {};
  const sourceBreakdown = d.sourceBreakdown || {};

  return {
    visitors: overview.visitors || d.visitors || 0,
    pageviews: overview.pageviews || d.pageviews || 0,
    bandwidth: overview.bandwidth || d.bandwidth || 0,
    aiAgentReferrals: sourceBreakdown.aiAgent || 0,
    organicTraffic: sourceBreakdown.organic || 0,
    directTraffic: sourceBreakdown.direct || 0,
    socialTraffic: sourceBreakdown.social || 0,
    referralTraffic: sourceBreakdown.referral || 0,
    aiAgentSources: sourceBreakdown.aiAgentSources || [],
    topPages: (d.topPages || []).slice(0, 20),
    notFoundPages: (d.notFoundPages || []).slice(0, 20),
    statusCodes: d.statusCodes || null,
  };
}

// ─── Device Breakdown (from GSC query×device) ──────────────────────────────

function buildDeviceBreakdown(gsc) {
  const deviceData = gsc.queryDeviceMap || [];
  if (deviceData.length === 0) {
    return null;
  }

  const byDevice = {};
  for (const row of deviceData) {
    const device = row.device || 'UNKNOWN';
    if (!byDevice[device]) {
      byDevice[device] = { clicks: 0, impressions: 0, posWeightedSum: 0, count: 0 };
    }
    byDevice[device].clicks += row.clicks;
    byDevice[device].impressions += row.impressions;
    byDevice[device].posWeightedSum += row.position * (row.impressions || 1);
    byDevice[device].count++;
  }

  return Object.entries(byDevice)
    .map(([device, data]) => ({
      device,
      clicks: data.clicks,
      impressions: data.impressions,
      avgCTR: data.impressions > 0 ? parseFloat((data.clicks / data.impressions).toFixed(4)) : 0,
      avgPosition:
        data.impressions > 0 ? parseFloat((data.posWeightedSum / data.impressions).toFixed(1)) : 0,
      queryCount: data.count,
    }))
    .sort((a, b) => b.impressions - a.impressions);
}

// ─── Geo Breakdown (from GSC query×country + page×country) ────────────────

function buildGeoBreakdown(gsc) {
  const countryData = gsc.queryCountryMap || [];
  if (countryData.length === 0) {
    return null;
  }

  const byCountry = {};
  for (const row of countryData) {
    const country = row.country || 'ZZ';
    if (!byCountry[country]) {
      byCountry[country] = { clicks: 0, impressions: 0, posWeightedSum: 0, count: 0 };
    }
    byCountry[country].clicks += row.clicks;
    byCountry[country].impressions += row.impressions;
    byCountry[country].posWeightedSum += row.position * (row.impressions || 1);
    byCountry[country].count++;
  }

  return Object.entries(byCountry)
    .map(([country, data]) => ({
      country,
      clicks: data.clicks,
      impressions: data.impressions,
      avgCTR: data.impressions > 0 ? parseFloat((data.clicks / data.impressions).toFixed(4)) : 0,
      avgPosition:
        data.impressions > 0 ? parseFloat((data.posWeightedSum / data.impressions).toFixed(1)) : 0,
      queryCount: data.count,
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 30);
}

// ─── Query → Page Mapping (from GSC query×page) ────────────────────────────

function buildQueryPageMapping(gsc) {
  const qpData = gsc.queryPageMap || [];
  if (qpData.length === 0) {
    return null;
  }

  // Group by query — which pages rank for each keyword?
  const byQuery = {};
  for (const row of qpData) {
    const q = row.query;
    if (!byQuery[q]) {
      byQuery[q] = [];
    }
    byQuery[q].push({
      page: row.page,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    });
  }

  // Identify cannibalization: queries with multiple ranking pages
  const cannibalization = [];
  for (const [query, pages] of Object.entries(byQuery)) {
    if (pages.length >= 2) {
      const sorted = pages.sort((a, b) => a.position - b.position);
      cannibalization.push({
        query,
        pages: sorted.slice(0, 5),
        pageCount: pages.length,
        totalImpressions: pages.reduce((s, p) => s + p.impressions, 0),
      });
    }
  }

  return {
    totalPairs: qpData.length,
    uniqueQueries: Object.keys(byQuery).length,
    cannibalization: cannibalization
      .sort((a, b) => b.totalImpressions - a.totalImpressions)
      .slice(0, 20),
  };
}

// ─── Daily Trends (merged from all sources) ────────────────────────────────

function buildDailyTrends(gsc, cloudflare, bing, firebase = null, vercel = null, netlify = null) {
  const dateMap = {};

  // GSC daily totals
  if (gsc?.dailyTotals) {
    for (const day of gsc.dailyTotals) {
      if (!dateMap[day.date]) {
        dateMap[day.date] = {};
      }
      dateMap[day.date].gsc = {
        clicks: day.clicks,
        impressions: day.impressions,
        ctr: day.ctr,
        position: day.position,
      };
    }
  }

  // Cloudflare daily traffic
  if (cloudflare?.dailyTraffic) {
    for (const day of cloudflare.dailyTraffic) {
      if (!dateMap[day.date]) {
        dateMap[day.date] = {};
      }
      dateMap[day.date].cloudflare = {
        requests: day.requests,
        bytes: day.bytes,
      };
    }
  }

  // Bing date series
  if (bing?.dateSeries) {
    for (const day of bing.dateSeries) {
      if (!dateMap[day.date]) {
        dateMap[day.date] = {};
      }
      dateMap[day.date].bing = {
        clicks: day.clicks,
        impressions: day.impressions,
        ctr: day.ctr,
        position: day.position,
      };
    }
  }

  // Firebase / GA4 daily data
  if (firebase?.dailyMetrics) {
    for (const day of firebase.dailyMetrics) {
      if (!dateMap[day.date]) {
        dateMap[day.date] = {};
      }
      dateMap[day.date].firebase = {
        sessions: day.sessions || 0,
        pageviews: day.pageviews || 0,
        activeUsers: day.activeUsers || 0,
      };
    }
  }

  // Vercel daily data
  if (vercel?.dailyMetrics) {
    for (const day of vercel.dailyMetrics) {
      if (!dateMap[day.date]) {
        dateMap[day.date] = {};
      }
      dateMap[day.date].vercel = {
        visitors: day.visitors || 0,
        pageviews: day.pageviews || 0,
      };
    }
  }

  // Netlify daily data
  if (netlify?.dailyMetrics) {
    for (const day of netlify.dailyMetrics) {
      if (!dateMap[day.date]) {
        dateMap[day.date] = {};
      }
      dateMap[day.date].netlify = {
        visitors: day.visitors || 0,
        pageviews: day.pageviews || 0,
      };
    }
  }

  return Object.entries(dateMap)
    .map(([date, sources]) => ({ date, ...sources }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ─── Top-Level Summary ──────────────────────────────────────────────────────

function buildSummary(gscSummary, bingSummary, cfSummary, dailyTrends, gsc, extras = {}) {
  const { firebaseSummary = null, vercelSummary = null, netlifySummary = null } = extras;

  // Merge top queries from both search engines
  const topQueries = [...(gscSummary?.topQueries || []), ...(bingSummary?.topQueries || [])]
    .filter((v, i, a) => a.indexOf(v) === i)
    .slice(0, 15);

  // Top performing pages — highest clicks, sorted descending (from raw GSC pages)
  const topPerformingPages =
    gsc?.pages?.length > 0
      ? [...gsc.pages]
        .sort((a, b) => (b.clicks || 0) - (a.clicks || 0))
        .slice(0, 10)
        .map((p) => p.page)
      : [];

  // Low performing pages (high impressions, low CTR)
  const lowPerformingPages = (gscSummary?.lowPerformingPages || []).map((p) => p.page);

  const avgCTR = gscSummary?.avgCTR || 0;
  const avgPosition = gscSummary?.avgPosition || 0;

  // Compute traffic trend from daily data
  const trafficTrend = computeTrafficTrend(dailyTrends);

  return {
    topPerformingPages,
    lowPerformingPages,
    topQueries,
    trafficTrend,
    avgCTR,
    avgPosition,
    totalClicks: (gscSummary?.totalClicks || 0) + (bingSummary?.totalClicks || 0),
    totalImpressions: (gscSummary?.totalImpressions || 0) + (bingSummary?.totalImpressions || 0),
    strikingDistance: gscSummary?.strikingDistance || [],
    highImpLowCtr: gscSummary?.highImpLowCtr || [],
    cfPageViews: cfSummary?.pageViews || 0,
    cfVisitors: cfSummary?.visitors || 0,
    cfCacheHitRate: cfSummary?.cacheHitRate || 0,
    // ── Enhanced Cloudflare analytics ───────────────────────────
    cfBotTraffic: cfSummary?.botTraffic || null,
    cfStatusCodes: cfSummary?.statusCodes || null,
    cfReferrers: cfSummary?.referrers || null,
    cfContentTypes: cfSummary?.contentTypes || null,
    // ── Traffic source breakdown (organic vs direct+bot+referral) ─
    trafficSources: buildTrafficSourceBreakdown(gscSummary, cfSummary),
    // ── Aggregate traffic across all analytics platforms ─────────
    // Enables non-GSC users to see meaningful totals in the cockpit.
    // Priority: GA4 sessions (most accurate for user behaviour), then
    // Vercel/Netlify visitors, then CF visitors as fallback.
    totalVisitors:
      firebaseSummary?.sessions ||
      vercelSummary?.visitors ||
      netlifySummary?.visitors ||
      cfSummary?.visitors ||
      0,
    totalPageviews:
      firebaseSummary?.pageviews ||
      vercelSummary?.pageviews ||
      netlifySummary?.pageviews ||
      cfSummary?.pageViews ||
      0,
    // Primary traffic metric source — tells the UI which label to use
    primaryTrafficSource: firebaseSummary
      ? 'firebase'
      : vercelSummary
        ? 'vercel'
        : netlifySummary
          ? 'netlify'
          : cfSummary
            ? 'cloudflare'
            : gscSummary
              ? 'gsc'
              : 'none',
  };
}

// ─── Traffic Trend Computation ──────────────────────────────────────────────

/**
 * Build a traffic source breakdown comparing organic (GSC) vs total (CF).
 * Surfaces the "gap" that represents direct, referral, AI, and bot traffic.
 */
function buildTrafficSourceBreakdown(gscSummary, cfSummary) {
  if (!cfSummary) {
    return null;
  }

  const totalVisitors = cfSummary.visitors || 0;
  const organicClicks = gscSummary?.totalClicks || 0;
  const botTraffic = cfSummary.botTraffic;
  const referrers = cfSummary.referrers || [];

  // Categorize referrer traffic
  const referrersByCategory = {};
  for (const ref of referrers) {
    const cat = ref.category || 'other';
    referrersByCategory[cat] = (referrersByCategory[cat] || 0) + ref.requests;
  }

  // Estimate source breakdown
  const humanVisitors = botTraffic ? botTraffic.human || totalVisitors : totalVisitors;
  const botVisitors = botTraffic?.bot || 0;

  // Non-organic human traffic = total human - organic clicks
  const nonOrganicHuman = Math.max(0, humanVisitors - organicClicks);

  return {
    total: totalVisitors,
    organic: organicClicks,
    organicPercentage: totalVisitors > 0 ? (organicClicks / totalVisitors) * 100 : 0,
    direct: nonOrganicHuman,
    directPercentage: totalVisitors > 0 ? (nonOrganicHuman / totalVisitors) * 100 : 0,
    bot: botVisitors,
    botPercentage: totalVisitors > 0 ? (botVisitors / totalVisitors) * 100 : 0,
    // Referrer category breakdown (from CF adaptive groups)
    referrerCategories: {
      search: referrersByCategory.search || 0,
      ai: referrersByCategory.ai || 0,
      social: referrersByCategory.social || 0,
      dev: referrersByCategory.dev || 0,
      direct: referrersByCategory.direct || 0,
      referral: referrersByCategory.referral || 0,
    },
    // AI traffic specifically (high visibility for the user)
    aiTraffic: {
      requests: referrersByCategory.ai || 0,
      botTypes: (botTraffic?.botTypes || []).filter(
        (b) =>
          b.userAgent.includes('OpenAI') ||
          b.userAgent.includes('Anthropic') ||
          b.userAgent.includes('Claude') ||
          b.userAgent.includes('Perplexity') ||
          b.userAgent.includes('Cohere') ||
          b.userAgent.includes('ByteDance') ||
          b.userAgent.includes('Meta AI') ||
          b.userAgent.includes('Common Crawl')
      ),
    },
    hasData: totalVisitors > 0,
  };
}

function computeTrafficTrend(dailyTrends) {
  if (!dailyTrends || dailyTrends.length < 7) {
    return 'insufficient_data';
  }

  // Compare last 7 days to previous 7 days using the best-available traffic metric.
  // Priority: GSC clicks > GA4 sessions > Vercel/Netlify visitors > CF requests
  // This allows non-GSC users to still see meaningful traffic trends.
  const sorted = [...dailyTrends].sort((a, b) => a.date.localeCompare(b.date));
  const recent = sorted.slice(-7);
  const previous = sorted.slice(-14, -7);

  if (previous.length < 7) {
    return 'insufficient_data';
  }

  // Try each source in priority order — use the first one with data
  const sourceExtractors = [
    (d) => d.gsc?.clicks || 0, // GSC: organic search clicks (most relevant)
    (d) => d.firebase?.sessions || 0, // GA4: sessions (user behaviour)
    (d) => d.vercel?.visitors || 0, // Vercel: unique visitors
    (d) => d.netlify?.visitors || 0, // Netlify: unique visitors
    (d) => d.bing?.clicks || 0, // Bing: search clicks
    (d) => d.cloudflare?.requests || 0, // CF: requests (noisy — includes bots/assets)
  ];

  for (const extractor of sourceExtractors) {
    const recentSum = recent.reduce((s, d) => s + extractor(d), 0);
    const previousSum = previous.reduce((s, d) => s + extractor(d), 0);

    // Skip sources with no data in either period
    if (recentSum === 0 && previousSum === 0) {
      continue;
    }
    if (previousSum === 0) {
      return 'no_baseline';
    }

    const changeRate = (recentSum - previousSum) / previousSum;

    if (changeRate > 0.15) {
      return 'increasing';
    }
    if (changeRate > 0.05) {
      return 'slightly_increasing';
    }
    if (changeRate < -0.15) {
      return 'decreasing';
    }
    if (changeRate < -0.05) {
      return 'slightly_decreasing';
    }
    return 'stable';
  }

  return 'insufficient_data';
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function getPeriodStart() {
  const date = new Date();
  date.setDate(date.getDate() - 90);
  return date.toISOString();
}

// ─── Shopify Summary ────────────────────────────────────────────────────────

function extractShopifySummary(shopify) {
  const stats = shopify.stats || {};
  return {
    totalProducts: stats.totalProducts || 0,
    totalCollections: stats.totalCollections || 0,
    totalPages: stats.totalPages || 0,
    totalBlogPosts: stats.totalBlogPosts || 0,
    totalContentItems: stats.totalContentItems || 0,
    totalWordCount: stats.totalWordCount || 0,
    avgWordCount: stats.avgWordCount || 0,
    productDescriptionCoverage: stats.productDescriptionCoverage || 0,
    imageAltCoverage: stats.imageAltCoverage || 0,
    productsWithoutDescription: stats.productsWithoutDescription || 0,
    imagesWithoutAlt: stats.imagesWithoutAlt || 0,
  };
}

// ─── Shopify ↔ GSC Cross-Referencing ────────────────────────────────────────

/**
 * Correlate Shopify product/page URLs with GSC search performance data.
 * This enables product-level SEO insights: which products rank, which don't,
 * and where the content gaps are.
 */
function buildShopifySearchCorrelation(shopify, gsc) {
  const allContent = [
    ...(shopify.products || []),
    ...(shopify.collections || []),
    ...(shopify.pages || []),
    ...(shopify.blogPosts || []),
  ];

  const gscPages = gsc.pages || [];

  // Build a map of GSC page paths → performance
  const gscPageMap = new Map();
  for (const page of gscPages) {
    try {
      const path = new URL(page.page).pathname;
      gscPageMap.set(path, page);
    } catch {
      // Skip malformed URLs
    }
  }

  // Match Shopify content items to GSC search data
  const matched = [];
  const unmatched = [];

  for (const item of allContent) {
    const gscData = gscPageMap.get(item.url);
    if (gscData) {
      matched.push({
        type: item.type || 'product',
        handle: item.handle,
        url: item.url,
        title: item.title,
        wordCount: item.bodyWordCount || 0,
        clicks: gscData.clicks || 0,
        impressions: gscData.impressions || 0,
        ctr: gscData.ctr || 0,
        position: gscData.position || 0,
      });
    } else {
      unmatched.push({
        type: item.type || 'product',
        handle: item.handle,
        url: item.url,
        title: item.title,
        wordCount: item.bodyWordCount || 0,
      });
    }
  }

  return {
    totalContent: allContent.length,
    matchedWithSearch: matched.length,
    unmatchedNoSearch: unmatched.length,
    coveragePercent:
      allContent.length > 0 ? Math.round((matched.length / allContent.length) * 100) : 0,
    topPerformers: matched.sort((a, b) => b.clicks - a.clicks).slice(0, 10),
    noSearchVisibility: unmatched.slice(0, 20),
    lowContent: matched
      .filter((m) => m.wordCount < 50 && m.impressions > 100)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 10),
  };
}

// ─── Test-friendly exports ───────────────────────────────────────────────────
export { buildTrafficSourceBreakdown, extractGSCSummary };
