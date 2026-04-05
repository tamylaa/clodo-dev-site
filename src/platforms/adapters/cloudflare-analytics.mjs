/**
 * Cloudflare Analytics Adapter (Enhanced)
 *
 * Extends the base Cloudflare extractor with:
 *   - Bot vs human traffic split (shows AI crawler visits)
 *   - HTTP status code breakdown (4xx/5xx error rates)
 *   - Referrer analysis (which domains send traffic)
 *   - Content type breakdown (HTML vs API vs assets)
 *   - Origin response time (edge TTFB)
 *
 * All queries use the Cloudflare GraphQL Analytics API.
 * httpRequests1dGroups  — daily rollups, up to 365 days, free+pro plans
 * httpRequestsAdaptiveGroups — per-request granularity, limited window
 */

import { PlatformAdapter } from '../adapter-base.mjs';
import { EXTERNAL_URLS } from '../../config/api-constants.mjs';
import { resilientFetch } from '../../utils/resilient-fetch.mjs';
import { getCircuitBreaker, CircuitOpenError } from '../../utils/circuit-breaker.mjs';

const cfBreaker = getCircuitBreaker('cloudflare-api', { threshold: 3, resetTimeoutMs: 60000 });

export class CloudflareAnalyticsAdapter extends PlatformAdapter {
  static id = 'cloudflare';
  static displayName = 'Cloudflare Analytics';
  static authType = 'api-key';
  static icon = '☁️';
  static requiredCredentials = ['apiToken', 'zoneId'];
  static optionalCredentials = ['accountId'];
  static capabilities = [
    { id: 'visitors', label: 'Unique Visitors', category: 'traffic' },
    { id: 'requests', label: 'Total Requests', category: 'traffic' },
    { id: 'bot_traffic', label: 'Bot vs Human Traffic', category: 'traffic' },
    { id: 'status_codes', label: 'HTTP Status Codes', category: 'performance' },
    { id: 'cache_performance', label: 'Cache Hit Rate', category: 'performance' },
    { id: 'top_pages', label: 'Top Pages', category: 'traffic' },
    { id: 'countries', label: 'Traffic by Country', category: 'traffic' },
    { id: 'referrers', label: 'Top Referrers', category: 'traffic' },
    { id: 'content_types', label: 'Content Type Mix', category: 'traffic' },
  ];

  async validate(credentials) {
    const { apiToken, zoneId } = credentials;
    if (!apiToken || !zoneId) {
      return { valid: false, error: 'API Token and Zone ID are required' };
    }

    try {
      // Lightweight query: fetch 1 day of data to verify credentials
      const query = `query { viewer { zones(filter: { zoneTag: "${zoneId}" }) { httpRequests1dGroups(limit: 1, orderBy: [date_DESC]) { dimensions { date } } } } }`;
      const data = await _cfGraphQL(apiToken, query);
      const zones = data?.viewer?.zones;
      if (!zones || zones.length === 0) {
        return { valid: false, error: 'Zone not found — check your Zone ID' };
      }
      return {
        valid: true,
        details: { zoneId, hasData: (zones[0].httpRequests1dGroups?.length || 0) > 0 },
      };
    } catch (error) {
      if (error.message?.includes('401') || error.message?.includes('403')) {
        return {
          valid: false,
          error: 'Invalid API token — check permissions (Zone Analytics:Read required)',
        };
      }
      return { valid: false, error: error.message };
    }
  }

  async extract(credentials, options = {}) {
    return this._wrapExtraction(async () => {
      const { apiToken, zoneId } = credentials;
      const days = options.days || 30;

      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      const startStr = startDate.toISOString().split('T')[0];
      const endStr = endDate.toISOString().split('T')[0];

      // Yesterday for adaptive queries (tight time-range limit)
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      console.log(`[CF-Adapter] Extracting ${days}-day analytics for zone ${zoneId.slice(0, 8)}…`);

      // ── Run ALL queries in parallel ─────────────────────────────────
      const [
        trafficResult,
        dailyResult,
        statusResult,
        botResult,
        topPagesResult,
        countriesResult,
        referrersResult,
        contentTypesResult,
        cacheResult,
      ] = await Promise.allSettled([
        _fetchTrafficMetrics(apiToken, zoneId, startStr, endStr),
        _fetchDailyTraffic(apiToken, zoneId, startStr, endStr),
        _fetchStatusCodeBreakdown(apiToken, zoneId, startStr, endStr),
        _fetchBotTraffic(apiToken, zoneId, yesterdayStr),
        _fetchTopPages(apiToken, zoneId, yesterdayStr),
        _fetchTopCountries(apiToken, zoneId, yesterdayStr),
        _fetchTopReferrers(apiToken, zoneId, yesterdayStr),
        _fetchContentTypeBreakdown(apiToken, zoneId, yesterdayStr),
        _fetchCacheStats(apiToken, zoneId, startStr, endStr),
      ]);

      const _v = (r, fallback) => (r.status === 'fulfilled' ? r.value : fallback);
      const errors = [];
      const labels = [
        'traffic',
        'daily',
        'status',
        'bot',
        'topPages',
        'countries',
        'referrers',
        'contentTypes',
        'cache',
      ];
      [
        trafficResult,
        dailyResult,
        statusResult,
        botResult,
        topPagesResult,
        countriesResult,
        referrersResult,
        contentTypesResult,
        cacheResult,
      ].forEach((r, i) => {
        if (r.status === 'rejected') {
          errors.push({ source: labels[i], error: r.reason?.message });
          console.warn(`[CF-Adapter] ${labels[i]} query failed:`, r.reason?.message);
        }
      });

      const traffic = _v(trafficResult, {
        pageViews: 0,
        visitors: 0,
        requests: 0,
        dataTransferred: 0,
      });
      const dailyTraffic = _v(dailyResult, []);
      const statusCodes = _v(statusResult, { breakdown: [], errorRate4xx: 0, errorRate5xx: 0 });
      const botTraffic = _v(botResult, { human: 0, bot: 0, botPercentage: 0, botTypes: [] });
      const topPages = _v(topPagesResult, []);
      const topCountries = _v(countriesResult, []);
      const referrers = _v(referrersResult, []);
      const contentTypes = _v(contentTypesResult, []);
      const cacheStats = _v(cacheResult, { cachedBytes: 0, uncachedBytes: 0, cacheHitRate: 0 });

      console.log(
        `[CF-Adapter] ✓ Done — ${traffic.requests} requests, ${botTraffic.botPercentage.toFixed(1)}% bot, ${errors.length} partial failures`
      );

      return {
        timestamp: new Date().toISOString(),
        period: { start: startStr, end: endStr },
        traffic,
        dailyTraffic,
        statusCodes,
        botTraffic,
        topPages,
        topCountries,
        referrers,
        contentTypes,
        cacheStats,
        errors,
      };
    });
  }

  _buildSummary(data) {
    if (!data) {
      return {};
    }
    return {
      visitors: data.traffic?.visitors || 0,
      requests: data.traffic?.requests || 0,
      botPercentage: data.botTraffic?.botPercentage || 0,
      errorRate: (data.statusCodes?.errorRate4xx || 0) + (data.statusCodes?.errorRate5xx || 0),
      cacheHitRate: data.cacheStats?.cacheHitRate || 0,
      topReferrer: data.referrers?.[0]?.referrer || null,
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// GRAPHQL QUERIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Aggregate traffic metrics (30-day rollup).
 * Same as existing extractor but adds response status map.
 */
async function _fetchTrafficMetrics(apiToken, zoneId, startDate, endDate) {
  const query = `query {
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
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  const totals = groups.reduce(
    (acc, g) => {
      acc.requests += g.sum?.requests || 0;
      acc.bytes += g.sum?.bytes || 0;
      acc.cachedBytes += g.sum?.cachedBytes || 0;
      acc.threats += g.sum?.threats || 0;
      acc.visitors += g.uniq?.uniques || 0;
      return acc;
    },
    { requests: 0, bytes: 0, cachedBytes: 0, threats: 0, visitors: 0 }
  );

  return {
    pageViews: totals.requests,
    visitors: totals.visitors,
    requests: totals.requests,
    dataTransferred: totals.bytes,
    threats: totals.threats,
  };
}

/**
 * Daily traffic series for trend charts.
 */
async function _fetchDailyTraffic(apiToken, zoneId, startDate, endDate) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequests1dGroups(
          filter: { date_geq: "${startDate}", date_leq: "${endDate}" }
          limit: 60
          orderBy: [date_ASC]
        ) {
          dimensions { date }
          sum { requests bytes cachedBytes threats }
          uniq { uniques }
        }
      }
    }
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  return groups.map((g) => ({
    date: g.dimensions?.date,
    requests: g.sum?.requests || 0,
    bytes: g.sum?.bytes || 0,
    cachedBytes: g.sum?.cachedBytes || 0,
    visitors: g.uniq?.uniques || 0,
    threats: g.sum?.threats || 0,
  }));
}

/**
 * HTTP status code breakdown (daily rollup).
 * Uses responseStatusMap from httpRequests1dGroups.
 */
async function _fetchStatusCodeBreakdown(apiToken, zoneId, startDate, endDate) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequests1dGroups(
          filter: { date_geq: "${startDate}", date_leq: "${endDate}" }
          limit: 60
        ) {
          sum {
            requests
            responseStatusMap {
              edgeResponseStatus
              requests
            }
          }
        }
      }
    }
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  // Aggregate status codes across all days
  const statusMap = {};
  let totalRequests = 0;
  for (const g of groups) {
    totalRequests += g.sum?.requests || 0;
    for (const s of g.sum?.responseStatusMap || []) {
      const code = s.edgeResponseStatus;
      statusMap[code] = (statusMap[code] || 0) + s.requests;
    }
  }

  // Build sorted breakdown
  const breakdown = Object.entries(statusMap)
    .map(([code, count]) => ({
      status: Number(code),
      count,
      percentage: totalRequests > 0 ? count / totalRequests : 0,
      category: _statusCategory(Number(code)),
    }))
    .sort((a, b) => b.count - a.count);

  // Compute error rates
  const errors4xx = breakdown
    .filter((s) => s.status >= 400 && s.status < 500)
    .reduce((sum, s) => sum + s.count, 0);
  const errors5xx = breakdown.filter((s) => s.status >= 500).reduce((sum, s) => sum + s.count, 0);

  return {
    breakdown,
    totalRequests,
    errorRate4xx: totalRequests > 0 ? errors4xx / totalRequests : 0,
    errorRate5xx: totalRequests > 0 ? errors5xx / totalRequests : 0,
    errors4xx,
    errors5xx,
  };
}

/**
 * Bot vs Human traffic split.
 * Uses requestSource dimension (available on all plans) to distinguish
 * "eyeball" (real user) vs non-eyeball (bot/automated) traffic.
 * Note: botScore-based approach requires paid Bot Management add-on.
 */
async function _fetchBotTraffic(apiToken, zoneId, dateStr) {
  // requestSource = "eyeball" means real browser visitors
  // everything else is automated / bot traffic
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        total: httpRequestsAdaptiveGroups(
          filter: { date: "${dateStr}" }
          limit: 1
        ) {
          count
        }
        eyeball: httpRequestsAdaptiveGroups(
          filter: {
            date: "${dateStr}"
            requestSource: "eyeball"
          }
          limit: 1
        ) {
          count
        }
      }
    }
  }`;

  try {
    const data = await _cfGraphQL(apiToken, query);
    const zone = data?.viewer?.zones?.[0];
    const totalCount = zone?.total?.[0]?.count || 0;
    const humanCount = zone?.eyeball?.[0]?.count || 0;
    const botCount = Math.max(0, totalCount - humanCount);

    return {
      human: humanCount,
      bot: botCount,
      total: totalCount,
      botPercentage: totalCount > 0 ? (botCount / totalCount) * 100 : 0,
      humanPercentage: totalCount > 0 ? (humanCount / totalCount) * 100 : 0,
      botTypes: [], // userAgent dimension not available without Bot Management
      dateStr,
      method: 'requestSource', // indicates Free/Pro plan method
    };
  } catch (error) {
    console.warn('[CF-Adapter] Bot traffic query failed:', error.message);
    return {
      human: 0,
      bot: 0,
      total: 0,
      botPercentage: 0,
      humanPercentage: 0,
      botTypes: [],
      dateStr,
      fallback: true,
    };
  }
}

/**
 * Top pages by request count (eyeball requests, excluding static assets).
 * Note: edgeResponseContentTypeName is not available on Free/Pro plans,
 * so we fetch by path and post-filter to exclude known static asset extensions.
 */
async function _fetchTopPages(apiToken, zoneId, dateStr) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequestsAdaptiveGroups(
          filter: {
            date: "${dateStr}"
            requestSource: "eyeball"
          }
          limit: 100
          orderBy: [count_DESC]
        ) {
          dimensions { clientRequestPath }
          count
        }
      }
    }
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  return groups
    .filter((g) => g.dimensions?.clientRequestPath)
    .filter((g) => !_isStaticAssetPath(g.dimensions.clientRequestPath))
    .map((g) => ({
      path: g.dimensions.clientRequestPath,
      requests: g.count || 0,
    }))
    .slice(0, 50);
}

/**
 * Top countries by request count.
 */
async function _fetchTopCountries(apiToken, zoneId, dateStr) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequestsAdaptiveGroups(
          filter: {
            date: "${dateStr}"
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
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  return groups
    .filter((g) => g.dimensions?.clientCountryName)
    .map((g) => ({
      country: g.dimensions.clientCountryName,
      requests: g.count || 0,
    }));
}

/**
 * Top referrers — which domains send traffic.
 * This surfaces AI chatbot referrals (chat.openai.com, claude.ai, etc.)
 */
async function _fetchTopReferrers(apiToken, zoneId, dateStr) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequestsAdaptiveGroups(
          filter: {
            date: "${dateStr}"
            requestSource: "eyeball"
          }
          limit: 30
          orderBy: [count_DESC]
        ) {
          dimensions { clientRequestHTTPHost clientRefererHost }
          count
        }
      }
    }
  }`;

  try {
    const data = await _cfGraphQL(apiToken, query);
    const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

    // Aggregate by referer host (may have multiple client request hosts)
    const byReferrer = {};
    for (const g of groups) {
      const referer = g.dimensions?.clientRefererHost || '(direct)';
      byReferrer[referer] = (byReferrer[referer] || 0) + (g.count || 0);
    }

    return Object.entries(byReferrer)
      .map(([referrer, requests]) => ({
        referrer,
        requests,
        category: _classifyReferrer(referrer),
      }))
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 30);
  } catch (error) {
    const message = String(error?.message || '');
    if (/clientrefererhost|does not have access to the field/i.test(message)) {
      console.warn(
        '[CF-Adapter] Referrer host dimension unavailable on current plan — returning empty referrer list'
      );
      return [];
    }
    throw error;
  }
}

/**
 * Content type breakdown — HTML vs API vs assets.
 * Note: edgeResponseContentTypeName is not available on Free/Pro plans,
 * so we group by clientRequestPath and infer content type from file extension.
 */
async function _fetchContentTypeBreakdown(apiToken, zoneId, dateStr) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequestsAdaptiveGroups(
          filter: {
            date: "${dateStr}"
          }
          limit: 100
          orderBy: [count_DESC]
        ) {
          dimensions { clientRequestPath }
          count
        }
      }
    }
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];

  // Infer content type from path extension, aggregate by type
  const typeCounts = {};
  for (const g of groups) {
    const path = g.dimensions?.clientRequestPath || '';
    const inferredType = _inferContentTypeFromPath(path);
    typeCounts[inferredType] = (typeCounts[inferredType] || 0) + (g.count || 0);
  }

  return Object.entries(typeCounts)
    .map(([contentType, requests]) => ({
      contentType,
      requests,
      category: _classifyContentType(contentType),
    }))
    .sort((a, b) => b.requests - a.requests);
}

/**
 * Cache stats — 30-day aggregate.
 */
async function _fetchCacheStats(apiToken, zoneId, startDate, endDate) {
  const query = `query {
    viewer {
      zones(filter: { zoneTag: "${zoneId}" }) {
        httpRequests1dGroups(
          filter: { date_geq: "${startDate}", date_leq: "${endDate}" }
          limit: 60
        ) {
          sum { cachedBytes bytes cachedRequests requests }
        }
      }
    }
  }`;

  const data = await _cfGraphQL(apiToken, query);
  const groups = data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];

  const totals = groups.reduce(
    (acc, g) => {
      acc.cached += g.sum?.cachedBytes || 0;
      acc.total += g.sum?.bytes || 0;
      acc.cachedRequests += g.sum?.cachedRequests || 0;
      acc.totalRequests += g.sum?.requests || 0;
      return acc;
    },
    { cached: 0, total: 0, cachedRequests: 0, totalRequests: 0 }
  );

  return {
    cachedBytes: totals.cached,
    uncachedBytes: Math.max(0, totals.total - totals.cached),
    cacheHitRate: totals.total > 0 ? totals.cached / totals.total : 0,
    cacheHitRateRequests:
      totals.totalRequests > 0 ? totals.cachedRequests / totals.totalRequests : 0,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// CLASSIFICATION HELPERS
// ═══════════════════════════════════════════════════════════════════════════

function _statusCategory(code) {
  if (code < 200) {
    return 'info';
  }
  if (code < 300) {
    return 'success';
  }
  if (code < 400) {
    return 'redirect';
  }
  if (code < 500) {
    return 'client_error';
  }
  return 'server_error';
}

/** Static asset extensions to exclude from top pages. */
const STATIC_ASSET_EXTENSIONS = new Set([
  '.js',
  '.css',
  '.map',
  '.mjs',
  '.cjs',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.avif',
  '.ico',
  '.bmp',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp4',
  '.webm',
  '.ogg',
  '.avi',
  '.mov',
  '.mp3',
  '.wav',
  '.flac',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.br',
  '.xml',
  '.txt',
  '.json',
]);

/**
 * Check if a request path is a static asset (to filter from top pages).
 */
function _isStaticAssetPath(path) {
  if (!path) {
    return false;
  }
  // Strip query string and hash
  const clean = path.split('?')[0].split('#')[0].toLowerCase();
  const dotIndex = clean.lastIndexOf('.');
  if (dotIndex === -1) {
    return false;
  } // No extension → likely a page route
  const ext = clean.slice(dotIndex);
  return STATIC_ASSET_EXTENSIONS.has(ext);
}

/**
 * Infer a simplified content type name from the request path extension.
 * Returns the same simplified names that edgeResponseContentTypeName would return.
 */
function _inferContentTypeFromPath(path) {
  if (!path) {
    return 'html';
  } // No path → likely a page
  const clean = path.split('?')[0].split('#')[0].toLowerCase();
  const dotIndex = clean.lastIndexOf('.');
  if (dotIndex === -1) {
    return 'html';
  } // No extension → page route

  const ext = clean.slice(dotIndex + 1);
  const extMap = {
    html: 'html',
    htm: 'html',
    json: 'json',
    xml: 'xml',
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    css: 'css',
    png: 'png',
    jpg: 'jpg',
    jpeg: 'jpeg',
    gif: 'gif',
    webp: 'webp',
    svg: 'svg',
    avif: 'avif',
    ico: 'ico',
    bmp: 'bmp',
    woff: 'woff',
    woff2: 'woff2',
    ttf: 'ttf',
    otf: 'otf',
    eot: 'eot',
    mp4: 'mp4',
    webm: 'webm',
    ogg: 'ogg',
    avi: 'avi',
    mov: 'mov',
    mp3: 'mp3',
    wav: 'wav',
    flac: 'flac',
    pdf: 'pdf',
    zip: 'zip',
    tar: 'tar',
    gz: 'gz',
    txt: 'txt',
    map: 'map',
  };

  return extMap[ext] || 'other';
}

/**
 * Classify a bot user-agent into a friendly name.
 * Focuses on AI crawlers, search engines, and monitoring tools.
 */
function _classifyBot(userAgent) {
  if (!userAgent) {
    return 'Unknown Bot';
  }
  const ua = userAgent.toLowerCase();

  // AI Crawlers / LLM Training
  if (ua.includes('gptbot')) {
    return 'GPTBot (OpenAI)';
  }
  if (ua.includes('chatgpt')) {
    return 'ChatGPT User';
  }
  if (ua.includes('claude')) {
    return 'ClaudeBot (Anthropic)';
  }
  if (ua.includes('anthropic')) {
    return 'Anthropic Crawler';
  }
  if (ua.includes('cohere')) {
    return 'Cohere AI';
  }
  if (ua.includes('perplexity')) {
    return 'PerplexityBot';
  }
  if (ua.includes('youbot')) {
    return 'You.com Bot';
  }
  if (ua.includes('ccbot')) {
    return 'Common Crawl (AI Training)';
  }
  if (ua.includes('diffbot')) {
    return 'Diffbot';
  }
  if (ua.includes('bytespider')) {
    return 'ByteSpider (ByteDance)';
  }
  if (ua.includes('meta-externalagent')) {
    return 'Meta AI Crawler';
  }

  // Search Engines
  if (ua.includes('googlebot')) {
    return 'Googlebot';
  }
  if (ua.includes('google')) {
    return 'Google (Other)';
  }
  if (ua.includes('bingbot')) {
    return 'Bingbot';
  }
  if (ua.includes('yandexbot')) {
    return 'YandexBot';
  }
  if (ua.includes('baiduspider')) {
    return 'Baidu Spider';
  }
  if (ua.includes('duckduckbot')) {
    return 'DuckDuckBot';
  }

  // Social Media
  if (ua.includes('facebookexternalhit')) {
    return 'Facebook Crawler';
  }
  if (ua.includes('twitterbot')) {
    return 'Twitter Card Crawler';
  }
  if (ua.includes('linkedinbot')) {
    return 'LinkedIn Crawler';
  }
  if (ua.includes('slackbot')) {
    return 'Slack Link Unfurler';
  }
  if (ua.includes('telegrambot')) {
    return 'Telegram Bot';
  }
  if (ua.includes('discordbot')) {
    return 'Discord Bot';
  }
  if (ua.includes('whatsapp')) {
    return 'WhatsApp Preview';
  }

  // Monitoring & SEO Tools
  if (ua.includes('uptimerobot')) {
    return 'Uptime Robot';
  }
  if (ua.includes('ahrefs')) {
    return 'Ahrefs Crawler';
  }
  if (ua.includes('semrush')) {
    return 'Semrush Bot';
  }
  if (ua.includes('mj12bot')) {
    return 'Majestic Crawler';
  }
  if (ua.includes('screaming')) {
    return 'Screaming Frog';
  }
  if (ua.includes('lighthouse')) {
    return 'Lighthouse';
  }
  if (ua.includes('pagespeed')) {
    return 'PageSpeed Insights';
  }

  // Generic classification
  if (ua.includes('bot')) {
    return 'Generic Bot';
  }
  if (ua.includes('crawler')) {
    return 'Generic Crawler';
  }
  if (ua.includes('spider')) {
    return 'Generic Spider';
  }

  return 'Unknown Bot';
}

/**
 * Classify referrer into a source category.
 */
function _classifyReferrer(referrer) {
  if (!referrer || referrer === '(direct)') {
    return 'direct';
  }
  const r = referrer.toLowerCase();

  // Search Engines
  if (r.includes('google.')) {
    return 'search';
  }
  if (r.includes('bing.')) {
    return 'search';
  }
  if (r.includes('yahoo.')) {
    return 'search';
  }
  if (r.includes('duckduckgo')) {
    return 'search';
  }
  if (r.includes('yandex.')) {
    return 'search';
  }
  if (r.includes('baidu.')) {
    return 'search';
  }

  // AI Platforms
  if (r.includes('chat.openai')) {
    return 'ai';
  }
  if (r.includes('chatgpt')) {
    return 'ai';
  }
  if (r.includes('claude.ai')) {
    return 'ai';
  }
  if (r.includes('perplexity')) {
    return 'ai';
  }
  if (r.includes('you.com')) {
    return 'ai';
  }
  if (r.includes('bard.google')) {
    return 'ai';
  }
  if (r.includes('copilot.microsoft')) {
    return 'ai';
  }
  if (r.includes('gemini.google')) {
    return 'ai';
  }
  if (r.includes('phind.com')) {
    return 'ai';
  }

  // Social Media
  if (r.includes('facebook.')) {
    return 'social';
  }
  if (r.includes('twitter.')) {
    return 'social';
  }
  if (r.includes('x.com')) {
    return 'social';
  }
  if (r.includes('linkedin.')) {
    return 'social';
  }
  if (r.includes('reddit.')) {
    return 'social';
  }
  if (r.includes('instagram.')) {
    return 'social';
  }
  if (r.includes('tiktok.')) {
    return 'social';
  }
  if (r.includes('youtube.')) {
    return 'social';
  }
  if (r.includes('pinterest.')) {
    return 'social';
  }
  if (r.includes('threads.')) {
    return 'social';
  }

  // Dev Platforms
  if (r.includes('github.')) {
    return 'dev';
  }
  if (r.includes('stackoverflow')) {
    return 'dev';
  }
  if (r.includes('dev.to')) {
    return 'dev';
  }
  if (r.includes('hackernews')) {
    return 'dev';
  }
  if (r.includes('producthunt')) {
    return 'dev';
  }
  if (r.includes('medium.com')) {
    return 'dev';
  }
  if (r.includes('hashnode.')) {
    return 'dev';
  }

  return 'referral';
}

/**
 * Classify edge response content type into a simple category.
 */
function _classifyContentType(contentType) {
  if (!contentType) {
    return 'unknown';
  }
  const ct = contentType.toLowerCase();
  if (ct === 'html') {
    return 'page';
  }
  if (ct === 'json' || ct === 'xml') {
    return 'api';
  }
  if (['javascript', 'js'].includes(ct)) {
    return 'script';
  }
  if (ct === 'css') {
    return 'style';
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'ico'].includes(ct)) {
    return 'image';
  }
  if (['woff', 'woff2', 'ttf', 'otf', 'eot'].includes(ct)) {
    return 'font';
  }
  if (['mp4', 'webm', 'ogg', 'avi'].includes(ct)) {
    return 'video';
  }
  if (['pdf', 'zip', 'tar', 'gz'].includes(ct)) {
    return 'document';
  }
  return 'other';
}

// ═══════════════════════════════════════════════════════════════════════════
// GRAPHQL CLIENT
// ═══════════════════════════════════════════════════════════════════════════

async function _cfGraphQL(apiToken, query) {
  const response = await cfBreaker.execute(() =>
    resilientFetch(
      EXTERNAL_URLS.CLOUDFLARE_GRAPHQL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query }),
      },
      { maxAttempts: 2, baseDelayMs: 500, label: 'cloudflare-graphql', quiet: true }
    )
  );

  if (!response.ok) {
    throw new Error(`Cloudflare API error: ${response.status} ${response.statusText}`);
  }

  const result = await response.json();
  if (result.errors?.length) {
    throw new Error('GraphQL error: ' + result.errors[0]?.message);
  }

  return result.data;
}

// ─── Test-friendly exports ───────────────────────────────────────────────────
export const _testing = {
  _statusCategory,
  _classifyBot,
  _classifyReferrer,
  _classifyContentType,
  _isStaticAssetPath,
  _inferContentTypeFromPath,
};
