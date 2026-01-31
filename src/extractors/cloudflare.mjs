/**
 * Cloudflare Analytics Data Extractor
 * Fetches data from Cloudflare GraphQL API
 */

export async function extractCloudflareAnalytics(env) {
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const zoneId = env.CLOUDFLARE_ZONE_ID;

  if (!apiToken || !accountId || !zoneId) {
    console.warn('[Cloudflare] Missing credentials, skipping extraction');
    return null;
  }

  try {
    const traffic = await fetchTrafficMetrics(apiToken, accountId, zoneId);
    const topPages = await fetchTopPages(apiToken, accountId, zoneId);
    const topCountries = await fetchTopCountries(apiToken, accountId, zoneId);
    const referrers = await fetchReferrers(apiToken, accountId, zoneId);
    const contentTypes = await fetchContentTypes(apiToken, accountId, zoneId);
    const cacheStats = await fetchCacheStats(apiToken, accountId, zoneId);

    return {
      timestamp: new Date().toISOString(),
      period: {
        start: getPeriodStart(),
        end: new Date().toISOString()
      },
      traffic,
      topPages,
      topCountries,
      referrers,
      contentTypes,
      cacheStats
    };

  } catch (error) {
    console.error('[Cloudflare] Extraction error:', error);
    throw error;
  }
}

async function fetchTrafficMetrics(apiToken, accountId, zoneId) {
  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequests1dGroups(limit: 1, orderBy: date_DESC) {
            pageViews
            pageViewsBot
            requests
            bytes
            cachedBytes
            uncachedBytes
            threats
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const metrics = data?.viewer?.zones?.[0]?.httpRequests1dGroups?.[0] || {};

  return {
    pageViews: metrics.pageViews || 0,
    visitors: Math.round((metrics.pageViews || 0) * 0.7), // Estimate
    requests: metrics.requests || 0,
    dataTransferred: metrics.bytes || 0,
    bounceRate: 0.35, // Placeholder
    avgSessionDuration: 180 // Placeholder in seconds
  };
}

async function fetchTopPages(apiToken, accountId, zoneId) {
  // Placeholder implementation
  return [];
}

async function fetchTopCountries(apiToken, accountId, zoneId) {
  // Placeholder implementation
  return [];
}

async function fetchReferrers(apiToken, accountId, zoneId) {
  // Placeholder implementation
  return [];
}

async function fetchContentTypes(apiToken, accountId, zoneId) {
  // Placeholder implementation
  return [];
}

async function fetchCacheStats(apiToken, accountId, zoneId) {
  // Placeholder implementation
  return {
    cachedBytes: 0,
    uncachedBytes: 0,
    cacheHitRate: 0.65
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
