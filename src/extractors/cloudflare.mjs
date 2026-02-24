/**
 * Cloudflare Analytics Data Extractor
 * Fetches real data from Cloudflare GraphQL Analytics API
 * 
 * Uses httpRequests1dGroups (daily rollup, up to 365 days) for aggregated data.
 * Falls back to httpRequestsAdaptiveGroups (1-day window) only when needed.
 *
 * Enhanced version delegates to the CloudflareAnalyticsAdapter for:
 *   - Bot vs human traffic split (AI crawlers)
 *   - HTTP status code breakdown
 *   - Referrer analysis
 *   - Content type breakdown
 * Legacy fields (traffic, dailyTraffic, topPages, topCountries, cacheStats)
 * remain backward-compatible — the consolidator doesn't need changes.
 */

import { EXTERNAL_URLS } from '../config/api-constants.mjs';

export async function extractCloudflareAnalytics(env) {
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const zoneId = env.CLOUDFLARE_ZONE_ID;

  if (!apiToken || !zoneId) {
    console.warn('[Cloudflare] Missing credentials (CLOUDFLARE_API_TOKEN or CLOUDFLARE_ZONE_ID), skipping extraction');
    return null;
  }

  try {
    // Use the enhanced adapter for full extraction
    const { CloudflareAnalyticsAdapter } = await import('../platforms/adapters/cloudflare-analytics.mjs');
    const adapter = new CloudflareAnalyticsAdapter();
    const result = await adapter.extract({ apiToken, zoneId, accountId }, { days: 30 });

    if (!result.success) {
      console.error('[Cloudflare] Adapter extraction failed:', result.errors);
      // Fall back to legacy extraction
      return _legacyExtract(apiToken, zoneId);
    }

    // Reshape adapter output to match legacy consolidator expectations
    // (traffic, dailyTraffic, topPages, topCountries, cacheStats)
    // while ALSO including the new enhanced fields
    const data = result.data;
    return {
      timestamp: data.timestamp,
      period: data.period,
      traffic: {
        ...(data.traffic || {}),
        bounceRate: 0,
        avgSessionDuration: 0,
      },
      dailyTraffic: data.dailyTraffic || [],
      topPages: data.topPages || [],
      topCountries: data.topCountries || [],
      cacheStats: data.cacheStats || getDefaultCacheStats(),
      // ── Enhanced fields (new) ─────────────────────────────
      statusCodes: data.statusCodes || null,
      botTraffic: data.botTraffic || null,
      referrers: data.referrers || null,
      contentTypes: data.contentTypes || null,
      errors: data.errors || [],
    };
  } catch (error) {
    console.warn('[Cloudflare] Enhanced extraction failed, trying legacy:', error.message);
    return _legacyExtract(apiToken, zoneId);
  }
}

/**
 * Legacy extraction path — used as fallback if the adapter fails.
 * Keeps the original 5-query approach.
 */
async function _legacyExtract(apiToken, zoneId) {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 30);
  const startStr = startDate.toISOString().split('T')[0];
  const endStr = endDate.toISOString().split('T')[0];

  console.log(`[Cloudflare] Legacy fetch (${startStr} → ${endStr})...`);

  const [traffic, dailyTraffic, topPages, topCountries, cacheStats] = await Promise.allSettled([
    fetchTrafficMetrics(apiToken, zoneId, startStr, endStr),
    fetchDailyTraffic(apiToken, zoneId, startStr, endStr),
    fetchTopPages(apiToken, zoneId, startStr, endStr),
    fetchTopCountries(apiToken, zoneId, startStr, endStr),
    fetchCacheStats(apiToken, zoneId, startStr, endStr)
  ]);

  const result = {
    timestamp: new Date().toISOString(),
    period: { start: startStr, end: endStr },
    traffic: traffic.status === 'fulfilled' ? traffic.value : getDefaultTraffic(),
    dailyTraffic: dailyTraffic.status === 'fulfilled' ? dailyTraffic.value : [],
    topPages: topPages.status === 'fulfilled' ? topPages.value : [],
    topCountries: topCountries.status === 'fulfilled' ? topCountries.value : [],
    cacheStats: cacheStats.status === 'fulfilled' ? cacheStats.value : getDefaultCacheStats(),
    errors: []
  };

  [traffic, dailyTraffic, topPages, topCountries, cacheStats].forEach((r, i) => {
    if (r.status === 'rejected') {
      const names = ['traffic', 'dailyTraffic', 'topPages', 'topCountries', 'cacheStats'];
      console.warn(`[Cloudflare] ${names[i]} fetch failed:`, r.reason?.message);
      result.errors.push({ source: names[i], error: r.reason?.message });
    }
  });

  console.log(`[Cloudflare] ✓ Legacy extraction complete — ${result.traffic.requests} requests`);
  return result;
}

function getDefaultTraffic() {
  return { pageViews: 0, visitors: 0, requests: 0, dataTransferred: 0, bounceRate: 0, avgSessionDuration: 0 };
}

function getDefaultCacheStats() {
  return { cachedBytes: 0, uncachedBytes: 0, cacheHitRate: 0 };
}

// ─── Data Fetchers (using httpRequests1dGroups — daily rollups, up to 365 days) ──

/**
 * Fetch aggregate traffic metrics over the full window
 */
async function fetchTrafficMetrics(apiToken, zoneId, startDate, endDate) {
  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequests1dGroups(
            limit: 60
            filter: { date_geq: "${startDate}", date_leq: "${endDate}" }
            orderBy: [date_DESC]
          ) {
            dimensions { date }
            sum { requests bytes cachedBytes threats }
            uniq { uniques }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  const totals = groups.reduce((acc, group) => {
    acc.requests += group.sum?.requests || 0;
    acc.bytes += group.sum?.bytes || 0;
    acc.cachedBytes += group.sum?.cachedBytes || 0;
    acc.threats += group.sum?.threats || 0;
    acc.visitors += group.uniq?.uniques || 0;
    return acc;
  }, { requests: 0, bytes: 0, cachedBytes: 0, threats: 0, visitors: 0 });

  return {
    pageViews: totals.requests || 0,
    visitors: totals.visitors || 0,
    requests: totals.requests || 0,
    dataTransferred: totals.bytes || 0,
    bounceRate: 0,
    avgSessionDuration: 0
  };
}

/**
 * Fetch daily traffic breakdown (for date-series/trend analysis)
 */
async function fetchDailyTraffic(apiToken, zoneId, startDate, endDate) {
  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequests1dGroups(
            filter: { date_geq: "${startDate}", date_leq: "${endDate}" }
            limit: 60
            orderBy: [date_ASC]
          ) {
            dimensions { date }
            sum { requests bytes }
            uniq { uniques }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  return groups.map(g => ({
    date: g.dimensions?.date,
    requests: g.sum?.requests || 0,
    bytes: g.sum?.bytes || 0,
    visitors: g.uniq?.uniques || 0
  }));
}

/**
 * Fetch top pages by request count (1-day snapshot using adaptive groups)
 */
async function fetchTopPages(apiToken, zoneId, startDate, endDate) {
  // httpRequestsAdaptiveGroups has a tight time-range limit on many plans,
  // so we use a single-day filter for the most recent complete day.
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const dayStr = yesterday.toISOString().split('T')[0];

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date: "${dayStr}"
              requestSource: "eyeball"
              edgeResponseContentTypeName: "html"
            }
            limit: 50
            orderBy: [count_DESC]
          ) {
            dimensions { clientRequestPath }
            count
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  return groups
    .filter(g => g.dimensions?.clientRequestPath)
    .map(g => ({
      path: g.dimensions.clientRequestPath,
      requests: g.count || 0,
      bytes: 0
    }));
}

/**
 * Fetch top countries by request count (1-day snapshot using adaptive groups)
 */
async function fetchTopCountries(apiToken, zoneId, startDate, endDate) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const dayStr = yesterday.toISOString().split('T')[0];

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date: "${dayStr}"
              requestSource: "eyeball"
            }
            limit: 30
            orderBy: [count_DESC]
          ) {
            dimensions { clientCountryName }
            count
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  return groups
    .filter(g => g.dimensions?.clientCountryName)
    .map(g => ({
      country: g.dimensions.clientCountryName,
      requests: g.count || 0
    }));
}

/**
 * Fetch cache performance stats (30-day aggregate)
 */
async function fetchCacheStats(apiToken, zoneId, startDate, endDate) {
  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequests1dGroups(
            filter: { date_geq: "${startDate}", date_leq: "${endDate}" }
            limit: 60
          ) {
            sum { cachedBytes bytes }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  const totals = groups.reduce((acc, g) => {
    acc.cached += g.sum?.cachedBytes || 0;
    acc.total += g.sum?.bytes || 0;
    return acc;
  }, { cached: 0, total: 0 });

  const uncached = totals.total - totals.cached;
  return {
    cachedBytes: totals.cached,
    uncachedBytes: uncached > 0 ? uncached : 0,
    cacheHitRate: totals.total > 0 ? totals.cached / totals.total : 0
  };
}

async function cfGraphQL(apiToken, query) {
  try {
    const response = await fetch(EXTERNAL_URLS.CLOUDFLARE_GRAPHQL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query })
    });

    if (!response.ok) {
      throw new Error(`Cloudflare API error: ${response.status}`);
    }

    const result = await response.json();
    if (result.errors) {
      throw new Error('GraphQL error: ' + result.errors[0]?.message);
    }

    return result.data;

  } catch (error) {
    console.error('[Cloudflare GraphQL] Error:', error);
    throw error;
  }
}
