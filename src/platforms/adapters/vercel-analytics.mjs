/**
 * Vercel Analytics Adapter
 *
 * Extracts edge analytics from Vercel's Analytics API.
 * Captures server-side traffic data including visitors, pageviews,
 * and Web Vitals — traffic that happens at the edge before JavaScript
 * loads, which means it captures bot/agent visits too.
 *
 * This is critical for the "agentic traffic gap": AI agents that
 * visit Vercel-hosted sites are logged at the edge even when they
 * don't execute client-side JS. GSC never sees these visits.
 *
 * Auth: Vercel API Token + Project ID
 * API:  https://vercel.com/docs/rest-api
 *
 * @module platforms/adapters/vercel-analytics
 */

import { PlatformAdapter } from '../adapter-base.mjs';

const VERCEL_API_BASE = 'https://api.vercel.com';

export class VercelAnalyticsAdapter extends PlatformAdapter {
  static id = 'vercel';
  static displayName = 'Vercel Analytics';
  static authType = 'api-key';
  static icon = '▲';
  static requiredCredentials = ['apiToken', 'projectId'];
  static optionalCredentials = ['teamId'];
  static capabilities = [
    { id: 'visitors',    label: 'Unique Visitors',       category: 'traffic' },
    { id: 'pageviews',   label: 'Page Views',            category: 'traffic' },
    { id: 'web_vitals',  label: 'Web Vitals (CWV)',      category: 'performance' },
    { id: 'top_pages',   label: 'Top Pages',             category: 'traffic' },
    { id: 'referrers',   label: 'Top Referrers',         category: 'traffic' },
    { id: 'countries',   label: 'Traffic by Country',    category: 'traffic' },
    { id: 'devices',     label: 'Device Breakdown',      category: 'traffic' },
    { id: 'speed',       label: 'Speed Insights',        category: 'performance' },
  ];

  async validate(credentials) {
    const { apiToken, projectId } = credentials;
    if (!apiToken || !projectId) {
      return { valid: false, error: 'API Token and Project ID are required' };
    }

    try {
      const teamParam = credentials.teamId ? `&teamId=${credentials.teamId}` : '';
      const response = await fetch(`${VERCEL_API_BASE}/v9/projects/${projectId}?${teamParam}`, {
        headers: { 'Authorization': `Bearer ${apiToken}` },
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return { valid: false, error: 'Invalid API Token — generate one at vercel.com → Settings → Tokens' };
        }
        if (response.status === 404) {
          return { valid: false, error: 'Project not found — check your Project ID in project settings' };
        }
        return { valid: false, error: `Vercel API error: ${response.status}` };
      }

      const project = await response.json();
      return {
        valid: true,
        details: {
          projectName: project.name,
          framework: project.framework || 'unknown',
          nodeVersion: project.nodeVersion,
        },
      };
    } catch (error) {
      return { valid: false, error: error.message };
    }
  }

  async extract(credentials, options = {}) {
    return this._wrapExtraction(async () => {
      const { apiToken, projectId } = credentials;
      const teamId = credentials.teamId || null;
      const days = options.days || 30;

      // Vercel uses ISO timestamps for range queries
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      const from = startDate.toISOString();
      const to = endDate.toISOString();

      console.log(`[Vercel-Adapter] Extracting ${days}-day analytics for project ${projectId.slice(0, 8)}…`);

      // ── Run ALL queries in parallel ─────────────────────────────────
      const [
        visitorResult,
        topPagesResult,
        referrerResult,
        countriesResult,
        webVitalsResult,
        devicesResult,
      ] = await Promise.allSettled([
        _fetchVisitorMetrics(apiToken, projectId, from, to, teamId),
        _fetchTopPages(apiToken, projectId, from, to, teamId),
        _fetchTopReferrers(apiToken, projectId, from, to, teamId),
        _fetchCountries(apiToken, projectId, from, to, teamId),
        _fetchWebVitals(apiToken, projectId, from, to, teamId),
        _fetchDevices(apiToken, projectId, from, to, teamId),
      ]);

      const _v = (r, fallback) => r.status === 'fulfilled' ? r.value : fallback;
      const errors = [];
      const labels = ['visitors', 'topPages', 'referrers', 'countries', 'webVitals', 'devices'];
      [visitorResult, topPagesResult, referrerResult, countriesResult, webVitalsResult, devicesResult]
        .forEach((r, i) => {
          if (r.status === 'rejected') {
            errors.push({ source: labels[i], error: r.reason?.message });
            console.warn(`[Vercel-Adapter] ${labels[i]} query failed:`, r.reason?.message);
          }
        });

      const visitors = _v(visitorResult, { visitors: 0, pageviews: 0, daily: [] });
      const topPages = _v(topPagesResult, []);
      const referrers = _v(referrerResult, []);
      const countries = _v(countriesResult, []);
      const webVitals = _v(webVitalsResult, { lcp: null, fid: null, cls: null, inp: null, ttfb: null });
      const devices = _v(devicesResult, { desktop: 0, mobile: 0, tablet: 0 });

      // Classify referrers into categories (including AI/agent)
      const referrerBreakdown = _classifyReferrers(referrers);

      console.log(`[Vercel-Adapter] ✓ Done — ${visitors.visitors} visitors, ${visitors.pageviews} pageviews, ${referrerBreakdown.aiAgent} AI-agent referrals, ${errors.length} partial failures`);

      return {
        timestamp: new Date().toISOString(),
        period: { start: from, end: to, days },
        visitors: visitors.visitors,
        pageviews: visitors.pageviews,
        daily: visitors.daily,
        topPages,
        referrers,
        referrerBreakdown,
        countries,
        webVitals,
        devices,
        errors,
      };
    });
  }

  _buildSummary(data) {
    if (!data) return {};
    return {
      visitors: data.visitors || 0,
      pageviews: data.pageviews || 0,
      lcp: data.webVitals?.lcp || null,
      cls: data.webVitals?.cls || null,
      aiAgentReferrals: data.referrerBreakdown?.aiAgent || 0,
      topPage: data.topPages?.[0]?.page || null,
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// VERCEL API QUERIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Fetch visitor + pageview aggregate metrics with daily breakdown.
 * Uses the Vercel Web Analytics API.
 */
async function _fetchVisitorMetrics(apiToken, projectId, from, to, teamId) {
  // Vercel Analytics uses the /v1/web/analytics endpoint
  const data = await _vercelAnalyticsQuery(apiToken, projectId, {
    from, to, teamId,
    type: 'visitors', // aggregate visitor count
  });

  // Parse the time-series for daily sparkline
  const daily = (data.data || []).map(point => ({
    date: point.key || point.date,
    visitors: point.visitors || point.total || 0,
    pageviews: point.pageviews || 0,
  }));

  const totals = daily.reduce((acc, d) => {
    acc.visitors += d.visitors;
    acc.pageviews += d.pageviews;
    return acc;
  }, { visitors: 0, pageviews: 0 });

  return { ...totals, daily };
}

/**
 * Top pages by pageviews.
 */
async function _fetchTopPages(apiToken, projectId, from, to, teamId) {
  const data = await _vercelAnalyticsQuery(apiToken, projectId, {
    from, to, teamId,
    type: 'top_pages',
    limit: 50,
  });

  return (data.data || []).map(item => ({
    page: item.key || item.path || '(unknown)',
    pageviews: item.total || item.pageviews || 0,
    visitors: item.visitors || 0,
  }));
}

/**
 * Top referrers — critical for detecting AI/agent traffic sources.
 */
async function _fetchTopReferrers(apiToken, projectId, from, to, teamId) {
  const data = await _vercelAnalyticsQuery(apiToken, projectId, {
    from, to, teamId,
    type: 'top_referrers',
    limit: 100,
  });

  return (data.data || []).map(item => ({
    referrer: item.key || item.referrer || '(direct)',
    visitors: item.total || item.visitors || 0,
    pageviews: item.pageviews || 0,
  }));
}

/**
 * Traffic by country.
 */
async function _fetchCountries(apiToken, projectId, from, to, teamId) {
  const data = await _vercelAnalyticsQuery(apiToken, projectId, {
    from, to, teamId,
    type: 'top_countries',
    limit: 50,
  });

  return (data.data || []).map(item => ({
    country: item.key || item.country || '(unknown)',
    visitors: item.total || item.visitors || 0,
  }));
}

/**
 * Web Vitals from Vercel Speed Insights.
 */
async function _fetchWebVitals(apiToken, projectId, from, to, teamId) {
  try {
    const teamParam = teamId ? `&teamId=${teamId}` : '';
    const response = await fetch(
      `${VERCEL_API_BASE}/v1/speed-insights/${projectId}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${teamParam}`,
      { headers: { 'Authorization': `Bearer ${apiToken}` } }
    );

    if (!response.ok) {
      // Speed Insights may not be enabled — gracefully return null
      if (response.status === 404 || response.status === 402) {
        return { lcp: null, fid: null, cls: null, inp: null, ttfb: null, enabled: false };
      }
      throw new Error(`Speed Insights API error: ${response.status}`);
    }

    const data = await response.json();
    return {
      lcp: data.lcp?.p75 || null,
      fid: data.fid?.p75 || null,
      cls: data.cls?.p75 || null,
      inp: data.inp?.p75 || null,
      ttfb: data.ttfb?.p75 || null,
      enabled: true,
    };
  } catch (error) {
    console.warn('[Vercel-Adapter] Speed Insights unavailable:', error.message);
    return { lcp: null, fid: null, cls: null, inp: null, ttfb: null, enabled: false };
  }
}

/**
 * Device breakdown (desktop/mobile/tablet).
 */
async function _fetchDevices(apiToken, projectId, from, to, teamId) {
  const data = await _vercelAnalyticsQuery(apiToken, projectId, {
    from, to, teamId,
    type: 'top_devices',
    limit: 10,
  });

  const result = { desktop: 0, mobile: 0, tablet: 0, other: 0 };
  for (const item of (data.data || [])) {
    const device = (item.key || '').toLowerCase();
    if (device.includes('desktop'))     result.desktop = item.total || 0;
    else if (device.includes('mobile')) result.mobile = item.total || 0;
    else if (device.includes('tablet')) result.tablet = item.total || 0;
    else result.other += item.total || 0;
  }
  return result;
}

// ═══════════════════════════════════════════════════════════════════════════
// REFERRER CLASSIFICATION (AI/Agent traffic detection)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Classify referrers into categories, specifically identifying AI/agent traffic.
 */
function _classifyReferrers(referrers) {
  const breakdown = {
    organic: 0,
    direct: 0,
    referral: 0,
    social: 0,
    aiAgent: 0,
    other: 0,
    aiAgentSources: [],
  };

  for (const r of referrers) {
    const ref = (r.referrer || '').toLowerCase();
    const category = _categorizeReferrer(ref);

    breakdown[category] = (breakdown[category] || 0) + (r.visitors || 0);

    if (category === 'aiAgent') {
      breakdown.aiAgentSources.push({
        referrer: r.referrer,
        visitors: r.visitors,
        pageviews: r.pageviews,
      });
    }
  }

  return breakdown;
}

/**
 * Categorize a referrer domain.
 * Detects AI/agent referrers that represent the "invisible traffic"
 * GSC completely misses.
 */
function _categorizeReferrer(referrer) {
  if (!referrer || referrer === '(direct)') return 'direct';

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
  if (aiPatterns.some(p => referrer.includes(p))) return 'aiAgent';

  // ── Search engines (organic) ────────────────────────────────────
  if (referrer.includes('google.') || referrer.includes('bing.com') ||
      referrer.includes('yahoo.') || referrer.includes('duckduckgo') ||
      referrer.includes('baidu.')) return 'organic';

  // ── Social media ────────────────────────────────────────────────
  const socialPatterns = ['facebook', 'twitter', 'x.com', 'linkedin', 'reddit', 'instagram', 'tiktok', 'youtube', 'pinterest', 'threads'];
  if (socialPatterns.some(p => referrer.includes(p))) return 'social';

  return 'referral';
}

// ═══════════════════════════════════════════════════════════════════════════
// VERCEL ANALYTICS API CLIENT
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Query the Vercel Web Analytics API.
 * Endpoint: GET /v1/web/analytics/{projectId}
 */
async function _vercelAnalyticsQuery(apiToken, projectId, params) {
  const { from, to, teamId, type, limit } = params;
  const teamParam = teamId ? `&teamId=${teamId}` : '';
  const limitParam = limit ? `&limit=${limit}` : '';
  const url = `${VERCEL_API_BASE}/v1/web/analytics/${projectId}?type=${type}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${limitParam}${teamParam}`;

  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    if (response.status === 402) {
      // Analytics not enabled on plan — return empty
      return { data: [] };
    }
    throw new Error(`Vercel Analytics API error: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

// ─── Test-friendly exports ───────────────────────────────────────────────────
export const _testing = {
  _categorizeReferrer,
  _classifyReferrers,
};
