/**
 * Netlify Analytics Adapter
 *
 * Extracts server-side analytics from the Netlify Analytics API.
 * Unlike client-side analytics, Netlify counts ALL HTTP requests at
 * the CDN edge — including bot/crawler/AI-agent visits that never
 * execute JavaScript. This is pure server-side counting.
 *
 * This captures the "dark traffic" that both GSC and GA miss:
 * - AI agents scraping your content
 * - RSS readers
 * - API consumers
 * - Bots that don't identify as Googlebot
 *
 * Auth: Netlify Personal Access Token + Site ID
 * API:  https://open-api.netlify.com/
 *
 * @module platforms/adapters/netlify-analytics
 */

import { PlatformAdapter } from '../adapter-base.mjs';

const NETLIFY_API_BASE = 'https://api.netlify.com/api/v1';

export class NetlifyAnalyticsAdapter extends PlatformAdapter {
  static id = 'netlify';
  static displayName = 'Netlify Analytics';
  static authType = 'api-key';
  static icon = '◆';
  static requiredCredentials = ['apiToken', 'siteId'];
  static optionalCredentials = [];
  static capabilities = [
    { id: 'visitors',    label: 'Unique Visitors',       category: 'traffic' },
    { id: 'pageviews',   label: 'Page Views',            category: 'traffic' },
    { id: 'bandwidth',   label: 'Bandwidth Usage',       category: 'performance' },
    { id: 'top_pages',   label: 'Top Pages',             category: 'traffic' },
    { id: 'top_sources', label: 'Top Sources',           category: 'traffic' },
    { id: 'not_found',   label: '404 Pages',             category: 'performance' },
    { id: 'status_codes',label: 'Status Code Breakdown', category: 'performance' },
  ];

  async validate(credentials) {
    const { apiToken, siteId } = credentials;
    if (!apiToken || !siteId) {
      return { valid: false, error: 'Personal Access Token and Site ID are required' };
    }

    try {
      const response = await fetch(`${NETLIFY_API_BASE}/sites/${siteId}`, {
        headers: { 'Authorization': `Bearer ${apiToken}` },
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return { valid: false, error: 'Invalid access token — generate one at app.netlify.com → User Settings → Applications' };
        }
        if (response.status === 404) {
          return { valid: false, error: 'Site not found — check your Site ID in Site Settings → General' };
        }
        return { valid: false, error: `Netlify API error: ${response.status}` };
      }

      const site = await response.json();
      return {
        valid: true,
        details: {
          siteName: site.name,
          url: site.ssl_url || site.url,
          publishedAt: site.published_deploy?.published_at || null,
          analyticsEnabled: !!site.capabilities?.analytics,
        },
      };
    } catch (error) {
      return { valid: false, error: error.message };
    }
  }

  async extract(credentials, options = {}) {
    return this._wrapExtraction(async () => {
      const { apiToken, siteId } = credentials;
      const days = options.days || 30;

      console.log(`[Netlify-Adapter] Extracting ${days}-day analytics for site ${siteId.slice(0, 8)}…`);

      // ── Run ALL queries in parallel ─────────────────────────────────
      const [
        pageviewsResult,
        visitorsResult,
        topPagesResult,
        sourcesResult,
        notFoundResult,
        bandwidthResult,
      ] = await Promise.allSettled([
        _fetchPageviews(apiToken, siteId, days),
        _fetchVisitors(apiToken, siteId, days),
        _fetchTopPages(apiToken, siteId, days),
        _fetchTopSources(apiToken, siteId, days),
        _fetchNotFound(apiToken, siteId, days),
        _fetchBandwidth(apiToken, siteId, days),
      ]);

      const _v = (r, fallback) => r.status === 'fulfilled' ? r.value : fallback;
      const errors = [];
      const labels = ['pageviews', 'visitors', 'topPages', 'sources', 'notFound', 'bandwidth'];
      [pageviewsResult, visitorsResult, topPagesResult, sourcesResult, notFoundResult, bandwidthResult]
        .forEach((r, i) => {
          if (r.status === 'rejected') {
            errors.push({ source: labels[i], error: r.reason?.message });
            console.warn(`[Netlify-Adapter] ${labels[i]} query failed:`, r.reason?.message);
          }
        });

      const pageviews = _v(pageviewsResult, { total: 0, daily: [] });
      const visitors = _v(visitorsResult, { total: 0, daily: [] });
      const topPages = _v(topPagesResult, []);
      const sources = _v(sourcesResult, []);
      const notFound = _v(notFoundResult, []);
      const bandwidth = _v(bandwidthResult, { totalBytes: 0, daily: [] });

      // Classify sources into categories (including AI/agent)
      const sourceBreakdown = _classifySources(sources);

      console.log(`[Netlify-Adapter] ✓ Done — ${visitors.total} visitors, ${pageviews.total} pageviews, ${sourceBreakdown.aiAgent} AI-agent referrals, ${errors.length} partial failures`);

      return {
        timestamp: new Date().toISOString(),
        period: { days },
        visitors: visitors.total,
        pageviews: pageviews.total,
        dailyVisitors: visitors.daily,
        dailyPageviews: pageviews.daily,
        topPages,
        sources,
        sourceBreakdown,
        notFound,
        bandwidth,
        errors,
      };
    });
  }

  _buildSummary(data) {
    if (!data) return {};
    return {
      visitors: data.visitors || 0,
      pageviews: data.pageviews || 0,
      bandwidth: data.bandwidth?.totalBytes || 0,
      aiAgentReferrals: data.sourceBreakdown?.aiAgent || 0,
      notFoundCount: data.notFound?.length || 0,
      topPage: data.topPages?.[0]?.path || null,
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// NETLIFY ANALYTICS API QUERIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Fetch pageview counts with daily breakdown.
 */
async function _fetchPageviews(apiToken, siteId, days) {
  const data = await _netlifyAnalyticsQuery(apiToken, siteId, 'pages', days);
  const daily = (data || []).map(item => ({
    date: item.date || item.day,
    count: item.count || item.pageviews || 0,
  }));
  const total = daily.reduce((sum, d) => sum + d.count, 0);
  return { total, daily };
}

/**
 * Fetch unique visitor counts with daily breakdown.
 */
async function _fetchVisitors(apiToken, siteId, days) {
  const data = await _netlifyAnalyticsQuery(apiToken, siteId, 'visitors', days);
  const daily = (data || []).map(item => ({
    date: item.date || item.day,
    count: item.count || item.visitors || 0,
  }));
  const total = daily.reduce((sum, d) => sum + d.count, 0);
  return { total, daily };
}

/**
 * Top pages by pageviews.
 */
async function _fetchTopPages(apiToken, siteId, days) {
  const data = await _netlifyAnalyticsQuery(apiToken, siteId, 'ranking/pages', days);
  return (data || []).slice(0, 50).map(item => ({
    path: item.resource || item.path || '(unknown)',
    count: item.count || 0,
  }));
}

/**
 * Top traffic sources — critical for AI/agent traffic detection.
 */
async function _fetchTopSources(apiToken, siteId, days) {
  const data = await _netlifyAnalyticsQuery(apiToken, siteId, 'ranking/sources', days);
  return (data || []).slice(0, 100).map(item => ({
    source: item.resource || item.source || '(direct)',
    count: item.count || 0,
  }));
}

/**
 * 404 pages — useful for finding broken links from AI-generated references.
 */
async function _fetchNotFound(apiToken, siteId, days) {
  const data = await _netlifyAnalyticsQuery(apiToken, siteId, 'ranking/not_found', days);
  return (data || []).slice(0, 30).map(item => ({
    path: item.resource || item.path || '(unknown)',
    count: item.count || 0,
  }));
}

/**
 * Bandwidth usage with daily breakdown.
 */
async function _fetchBandwidth(apiToken, siteId, days) {
  const data = await _netlifyAnalyticsQuery(apiToken, siteId, 'bandwidth', days);
  const daily = (data || []).map(item => ({
    date: item.date || item.day,
    bytes: item.bytes || item.bandwidth || 0,
  }));
  const totalBytes = daily.reduce((sum, d) => sum + d.bytes, 0);
  return { totalBytes, daily };
}

// ═══════════════════════════════════════════════════════════════════════════
// SOURCE CLASSIFICATION (AI/Agent traffic detection)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Classify traffic sources into categories, identifying AI/agent traffic.
 */
function _classifySources(sources) {
  const breakdown = {
    organic: 0,
    direct: 0,
    referral: 0,
    social: 0,
    aiAgent: 0,
    other: 0,
    aiAgentSources: [],
  };

  for (const s of sources) {
    const source = (s.source || '').toLowerCase();
    const category = _categorizeSource(source);

    breakdown[category] = (breakdown[category] || 0) + (s.count || 0);

    if (category === 'aiAgent') {
      breakdown.aiAgentSources.push({
        source: s.source,
        count: s.count,
      });
    }
  }

  return breakdown;
}

/**
 * Categorize a source domain.
 * Key detection: AI/agent referrer domains that represent traffic
 * invisible to both GSC and client-side analytics.
 */
function _categorizeSource(source) {
  if (!source || source === '(direct)' || source === 'direct') return 'direct';

  // ── AI / Agent referrers ────────────────────────────────────────
  const aiPatterns = [
    'chatgpt', 'openai', 'chat.openai',
    'perplexity', 'claude', 'anthropic',
    'bard.google', 'gemini.google', 'gemini',
    'copilot.microsoft', 'bing-copilot',
    'you.com', 'phind', 'poe.com',
    'searchgpt', 'kagi', 'brave',
    'andi.search', 'arc-search',
    'meta.ai', 'pi.ai', 'huggingchat',
  ];
  if (aiPatterns.some(p => source.includes(p))) return 'aiAgent';

  // ── Search engines (organic) ────────────────────────────────────
  if (source.includes('google.') || source.includes('bing.com') ||
      source.includes('yahoo.') || source.includes('duckduckgo') ||
      source.includes('baidu.')) return 'organic';

  // ── Social media ────────────────────────────────────────────────
  const socialPatterns = ['facebook', 'twitter', 'x.com', 'linkedin', 'reddit', 'instagram', 'tiktok', 'youtube', 'pinterest', 'threads'];
  if (socialPatterns.some(p => source.includes(p))) return 'social';

  return 'referral';
}

// ═══════════════════════════════════════════════════════════════════════════
// NETLIFY ANALYTICS API CLIENT
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Query the Netlify Analytics API.
 * Endpoint: GET /api/v1/sites/{site_id}/analytics/{type}
 */
async function _netlifyAnalyticsQuery(apiToken, siteId, type, days) {
  // Netlify Analytics API uses a rolling window in seconds
  const resolution = days <= 1 ? 60 : days <= 7 ? 3600 : 86400; // 1min / 1hr / 1day
  const url = `${NETLIFY_API_BASE}/sites/${siteId}/analytics/${type}?from=${_daysAgoUnix(days)}&to=${_nowUnix()}&resolution=${resolution}`;

  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    if (response.status === 402) {
      // Analytics not enabled on this plan — return empty
      return [];
    }
    if (response.status === 404) {
      // Endpoint may not exist for this analytics type
      return [];
    }
    throw new Error(`Netlify Analytics API error: ${response.status} ${response.statusText}`);
  }

  const result = await response.json();
  return result.data || result || [];
}

/** Unix timestamp for N days ago */
function _daysAgoUnix(days) {
  return Math.floor((Date.now() - days * 86400000) / 1000);
}

/** Unix timestamp for now */
function _nowUnix() {
  return Math.floor(Date.now() / 1000);
}

// ─── Test-friendly exports ───────────────────────────────────────────────────
export const _testing = {
  _categorizeSource,
  _classifySources,
  _daysAgoUnix,
  _nowUnix,
};
