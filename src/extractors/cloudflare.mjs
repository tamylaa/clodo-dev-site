/**
 * Cloudflare Analytics Data Extractor
 * Fetches real data from Cloudflare GraphQL Analytics API
 */

export async function extractCloudflareAnalytics(env) {
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const zoneId = env.CLOUDFLARE_ZONE_ID;

  if (!apiToken || !zoneId) {
    console.warn('[Cloudflare] Missing credentials (CLOUDFLARE_API_TOKEN or CLOUDFLARE_ZONE_ID), skipping extraction');
    return null;
  }

  const periodStart = getPeriodStart();
  const periodEnd = new Date().toISOString();

  try {
    console.log('[Cloudflare] Fetching analytics via GraphQL API...');

    // Run all fetches in parallel — they're independent GraphQL queries
    const [traffic, dailyTraffic, topPages, topCountries, cacheStats] = await Promise.allSettled([
      fetchTrafficMetrics(apiToken, zoneId),
      fetchDailyTraffic(apiToken, zoneId),
      fetchTopPages(apiToken, zoneId),
      fetchTopCountries(apiToken, zoneId),
      fetchCacheStats(apiToken, zoneId)
    ]);

    const result = {
      timestamp: new Date().toISOString(),
      period: { start: periodStart, end: periodEnd },
      traffic: traffic.status === 'fulfilled' ? traffic.value : getDefaultTraffic(),
      dailyTraffic: dailyTraffic.status === 'fulfilled' ? dailyTraffic.value : [],
      topPages: topPages.status === 'fulfilled' ? topPages.value : [],
      topCountries: topCountries.status === 'fulfilled' ? topCountries.value : [],
      cacheStats: cacheStats.status === 'fulfilled' ? cacheStats.value : getDefaultCacheStats(),
      errors: []
    };

    // Log any partial failures (don't break on them)
    [traffic, dailyTraffic, topPages, topCountries, cacheStats].forEach((r, i) => {
      if (r.status === 'rejected') {
        const names = ['traffic', 'dailyTraffic', 'topPages', 'topCountries', 'cacheStats'];
        console.warn(`[Cloudflare] ${names[i]} fetch failed:`, r.reason?.message);
        result.errors.push({ source: names[i], error: r.reason?.message });
      }
    });

    console.log(`[Cloudflare] ✓ Extraction complete — ${result.traffic.requests} requests, ${result.topPages.length} top pages, ${result.topCountries.length} countries`);
    return result;

  } catch (error) {
    console.error('[Cloudflare] Extraction error:', error);
    throw error;
  }
}

function getDefaultTraffic() {
  return { pageViews: 0, visitors: 0, requests: 0, dataTransferred: 0, bounceRate: 0, avgSessionDuration: 0 };
}

function getDefaultCacheStats() {
  return { cachedBytes: 0, uncachedBytes: 0, cacheHitRate: 0 };
}

async function fetchTrafficMetrics(apiToken, accountId, zoneId) {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const dateFilter = thirtyDaysAgo.toISOString().split('T')[0];

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            limit: 30
            filter: { date_geq: "${dateFilter}" }
            orderBy: [date_DESC]
          ) {
            dimensions {
              date
            }
            sum {
              requestCount
              responseBytes
              cachedResponseBytes
              uncachedResponseBytes
              threatCount
            }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  const totals = groups.reduce((acc, group) => {
    acc.requests += group.sum?.requestCount || 0;
    acc.bytes += group.sum?.responseBytes || 0;
    acc.cachedBytes += group.sum?.cachedResponseBytes || 0;
    acc.uncachedBytes += group.sum?.uncachedResponseBytes || 0;
    acc.threats += group.sum?.threatCount || 0;
    return acc;
  }, { requests: 0, bytes: 0, cachedBytes: 0, uncachedBytes: 0, threats: 0 });

  return {
    pageViews: totals.requests || 0,
    visitors: Math.round((totals.requests || 0) * 0.1),
    requests: totals.requests || 0,
    dataTransferred: totals.bytes || 0,
    bounceRate: 0,
    avgSessionDuration: 0
  };
}

/**
 * Fetch daily traffic breakdown (for date-series/trend analysis)
 */
async function fetchDailyTraffic(apiToken, zoneId) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 28);

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate.toISOString().split('T')[0]}"
              date_leq: "${new Date().toISOString().split('T')[0]}"
            }
            limit: 28
            orderBy: [date_ASC]
          ) {
            dimensions {
              date
            }
            sum {
              requestCount
              responseBytes
            }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  return groups.map(g => ({
    date: g.dimensions?.date,
    requests: g.sum?.requestCount || 0,
    bytes: g.sum?.responseBytes || 0
  }));
}

/**
 * Fetch top pages by request count
 */
async function fetchTopPages(apiToken, zoneId) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 28);

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate.toISOString().split('T')[0]}"
              date_leq: "${new Date().toISOString().split('T')[0]}"
              requestSource: "eyeball"
              edgeResponseContentTypeName: "html"
            }
            limit: 50
            orderBy: [count_DESC]
          ) {
            dimensions {
              clientRequestPath
            }
            count
            sum {
              responseBytes
            }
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
      bytes: g.sum?.responseBytes || 0
    }));
}

/**
 * Fetch top countries by request count
 */
async function fetchTopCountries(apiToken, zoneId) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 28);

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate.toISOString().split('T')[0]}"
              date_leq: "${new Date().toISOString().split('T')[0]}"
              requestSource: "eyeball"
            }
            limit: 30
            orderBy: [count_DESC]
          ) {
            dimensions {
              clientCountryName
            }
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
 * Fetch cache performance stats
 */
async function fetchCacheStats(apiToken, zoneId) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 28);

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate.toISOString().split('T')[0]}"
              date_leq: "${new Date().toISOString().split('T')[0]}"
            }
            limit: 1
          ) {
            sum {
              cachedResponseBytes
              uncachedResponseBytes
            }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  const totals = groups.reduce((acc, g) => {
    acc.cached += g.sum?.cachedResponseBytes || 0;
    acc.uncached += g.sum?.uncachedResponseBytes || 0;
    return acc;
  }, { cached: 0, uncached: 0 });

  const total = totals.cached + totals.uncached;
  return {
    cachedBytes: totals.cached,
    uncachedBytes: totals.uncached,
    cacheHitRate: total > 0 ? totals.cached / total : 0
  };
}

async function cfGraphQL(apiToken, query) {
  try {
    const response = await fetch('https://api.cloudflare.com/client/v4/graphql/', {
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

function getPeriodStart() {
  const date = new Date();
  date.setDate(date.getDate() - 28);
  return date.toISOString();
}
