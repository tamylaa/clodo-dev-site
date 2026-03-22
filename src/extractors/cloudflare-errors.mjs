/**
 * Cloudflare Error & Security Tracking
 * 
 * Expands the standard Cloudflare analytics with:
 *   - HTTP error tracking (4xx, 5xx) with top offending URLs
 *   - Security events (firewall blocks, bot challenges, DDoS mitigations)
 *   - Performance metrics (TTFB distribution, slow URLs)
 * 
 * All data fetched via Cloudflare GraphQL Analytics API.
 */

import { EXTERNAL_URLS } from '../config/api-constants.mjs';

// ─── Main Entry Point ───────────────────────────────────────────────────────

/**
 * Extract error and security analytics from Cloudflare
 * 
 * @param {Object} env - Worker environment
 * @param {Object} options - { days?: number }
 * @returns {Promise<Object>} Error and security report
 */
export async function extractCloudflareErrors(env, options = {}) {
  const { days = 7 } = options;
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  const zoneId = env.CLOUDFLARE_ZONE_ID;

  if (!apiToken || !zoneId) {
    console.warn('[CF/Errors] Missing credentials, skipping');
    return null;
  }

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  const startDateStr = startDate.toISOString().split('T')[0];
  const endDateStr = new Date().toISOString().split('T')[0];

  console.log(`[CF/Errors] Extracting error & security data (${startDateStr} → ${endDateStr})...`);

  const [httpErrors, securityEvents, performanceData] = await Promise.allSettled([
    fetchHTTPErrors(apiToken, zoneId, startDateStr, endDateStr),
    fetchSecurityEvents(apiToken, zoneId, startDateStr, endDateStr),
    fetchPerformanceMetrics(apiToken, zoneId, startDateStr, endDateStr)
  ]);

  const result = {
    timestamp: new Date().toISOString(),
    period: { start: startDateStr, end: endDateStr },
    httpErrors: httpErrors.status === 'fulfilled' ? httpErrors.value : { error: httpErrors.reason?.message },
    security: securityEvents.status === 'fulfilled' ? securityEvents.value : { error: securityEvents.reason?.message },
    performance: performanceData.status === 'fulfilled' ? performanceData.value : { error: performanceData.reason?.message }
  };

  console.log(`[CF/Errors] ✓ Extraction complete — ${result.httpErrors?.total4xx || 0} 4xx, ${result.httpErrors?.total5xx || 0} 5xx, ${result.security?.totalBlocked || 0} blocked`);

  return result;
}

// ─── HTTP Error Tracking ────────────────────────────────────────────────────

async function fetchHTTPErrors(apiToken, zoneId, startDate, endDate) {
  // Fetch 4xx errors grouped by URL path
  const query4xx = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate}"
              date_leq: "${endDate}"
              edgeResponseStatus_geq: 400
              edgeResponseStatus_lt: 500
              requestSource: "eyeball"
            }
            limit: 50
            orderBy: [count_DESC]
          ) {
            dimensions {
              clientRequestPath
              edgeResponseStatus
            }
            count
          }
        }
      }
    }
  `;

  // Fetch 5xx errors grouped by URL path
  const query5xx = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate}"
              date_leq: "${endDate}"
              edgeResponseStatus_geq: 500
              requestSource: "eyeball"
            }
            limit: 50
            orderBy: [count_DESC]
          ) {
            dimensions {
              clientRequestPath
              edgeResponseStatus
            }
            count
          }
        }
      }
    }
  `;

  // Daily error trend
  const queryTrend = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate}"
              date_leq: "${endDate}"
              edgeResponseStatus_geq: 400
              requestSource: "eyeball"
            }
            limit: 30
            orderBy: [date_ASC]
          ) {
            dimensions {
              date
            }
            count
          }
        }
      }
    }
  `;

  const [data4xx, data5xx, dataTrend] = await Promise.all([
    cfGraphQL(apiToken, query4xx),
    cfGraphQL(apiToken, query5xx),
    cfGraphQL(apiToken, queryTrend)
  ]);

  const errors4xx = (data4xx?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || []).map(g => ({
    path: g.dimensions?.clientRequestPath || 'unknown',
    status: g.dimensions?.edgeResponseStatus || 400,
    count: g.count || 0
  }));

  const errors5xx = (data5xx?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || []).map(g => ({
    path: g.dimensions?.clientRequestPath || 'unknown',
    status: g.dimensions?.edgeResponseStatus || 500,
    count: g.count || 0
  }));

  const dailyErrors = (dataTrend?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || []).map(g => ({
    date: g.dimensions?.date,
    errorCount: g.count || 0
  }));

  const total4xx = errors4xx.reduce((s, e) => s + e.count, 0);
  const total5xx = errors5xx.reduce((s, e) => s + e.count, 0);

  return {
    total4xx,
    total5xx,
    totalErrors: total4xx + total5xx,
    top4xxPaths: errors4xx.slice(0, 20),
    top5xxPaths: errors5xx.slice(0, 20),
    dailyErrors,
    // Specific breakdowns
    notFound: errors4xx.filter(e => e.status === 404),
    forbidden: errors4xx.filter(e => e.status === 403),
    serverErrors: errors5xx.filter(e => e.status === 500),
    badGateway: errors5xx.filter(e => e.status === 502),
    serviceUnavailable: errors5xx.filter(e => e.status === 503)
  };
}

// ─── Security Events ────────────────────────────────────────────────────────

async function fetchSecurityEvents(apiToken, zoneId, startDate, endDate) {
  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          firewallEventsAdaptiveGroups(
            filter: {
              date_geq: "${startDate}"
              date_leq: "${endDate}"
            }
            limit: 50
            orderBy: [count_DESC]
          ) {
            dimensions {
              action
              source
              clientCountryName
            }
            count
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const events = data?.viewer?.zones?.[0]?.firewallEventsAdaptiveGroups || [];

  // Group by action type
  const byAction = {};
  let totalBlocked = 0;

  for (const event of events) {
    const action = event.dimensions?.action || 'unknown';
    if (!byAction[action]) {byAction[action] = { count: 0, countries: {} };}
    byAction[action].count += event.count || 0;
    totalBlocked += event.count || 0;

    const country = event.dimensions?.clientCountryName || 'Unknown';
    byAction[action].countries[country] = (byAction[action].countries[country] || 0) + (event.count || 0);
  }

  return {
    totalBlocked,
    byAction,
    topSources: events.slice(0, 20).map(e => ({
      action: e.dimensions?.action,
      source: e.dimensions?.source,
      country: e.dimensions?.clientCountryName,
      count: e.count
    }))
  };
}

// ─── Performance Metrics ────────────────────────────────────────────────────

async function fetchPerformanceMetrics(apiToken, zoneId, startDate, endDate) {
  // Fetch response time distribution
  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequestsAdaptiveGroups(
            filter: {
              date_geq: "${startDate}"
              date_leq: "${endDate}"
              requestSource: "eyeball"
              edgeResponseContentTypeName: "html"
            }
            limit: 30
            orderBy: [date_ASC]
          ) {
            dimensions {
              date
            }
            count
            avg {
              edgeTimeToFirstByteMs
            }
            quantiles {
              edgeTimeToFirstByteMsP50
              edgeTimeToFirstByteMsP95
              edgeTimeToFirstByteMsP99
            }
          }
        }
      }
    }
  `;

  const data = await cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  const dailyPerf = groups.map(g => ({
    date: g.dimensions?.date,
    requests: g.count || 0,
    avgTTFB: g.avg?.edgeTimeToFirstByteMs || 0,
    p50TTFB: g.quantiles?.edgeTimeToFirstByteMsP50 || 0,
    p95TTFB: g.quantiles?.edgeTimeToFirstByteMsP95 || 0,
    p99TTFB: g.quantiles?.edgeTimeToFirstByteMsP99 || 0
  }));

  // Calculate overall averages
  const totalRequests = dailyPerf.reduce((s, d) => s + d.requests, 0);
  const avgTTFB = dailyPerf.length > 0
    ? dailyPerf.reduce((s, d) => s + d.avgTTFB, 0) / dailyPerf.length
    : 0;

  return {
    dailyPerformance: dailyPerf,
    overall: {
      totalRequests,
      avgTTFB: Math.round(avgTTFB),
      p50TTFB: dailyPerf.length > 0 ? Math.round(dailyPerf.reduce((s, d) => s + d.p50TTFB, 0) / dailyPerf.length) : 0,
      p95TTFB: dailyPerf.length > 0 ? Math.round(dailyPerf.reduce((s, d) => s + d.p95TTFB, 0) / dailyPerf.length) : 0,
      p99TTFB: dailyPerf.length > 0 ? Math.round(dailyPerf.reduce((s, d) => s + d.p99TTFB, 0) / dailyPerf.length) : 0
    }
  };
}

// ─── Cloudflare GraphQL Helper ──────────────────────────────────────────────

async function cfGraphQL(apiToken, query) {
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
  if (result.errors && result.errors.length > 0) {
    throw new Error('GraphQL error: ' + result.errors[0]?.message);
  }

  return result.data;
}
