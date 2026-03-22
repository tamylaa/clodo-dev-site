/**
 * Bing Webmaster Tools Data Extractor
 * Fetches search analytics data from the official Bing Webmaster API.
 *
 * Official API docs: https://learn.microsoft.com/en-us/bingwebmaster/getting-started
 * Base URL: https://ssl.bing.com/webmaster/api.svc/json/
 * Auth: apikey query parameter (NOT a header)
 * Site URL: must match exactly what GetUserSites returns (e.g. "https://clodo.dev/")
 */

import { EXTERNAL_URLS } from '../config/api-constants.mjs';

const BING_API_BASE = EXTERNAL_URLS.BING_API_BASE;

export async function extractBingWebmaster(env) {
  const apiKey = env.BING_WEBMASTER_API_KEY;

  if (!apiKey) {
    console.warn('[Bing] Missing API key, skipping extraction');
    return null;
  }

  try {
    // Step 1: Discover the verified site URL from Bing (don't assume format)
    console.log('[Bing] Resolving verified site URL from GetUserSites...');
    const siteUrl = await resolveVerifiedSiteUrl(apiKey, env);

    if (!siteUrl) {
      console.warn('[Bing] No verified site found in Bing Webmaster Tools — skipping extraction');
      return null;
    }

    console.log(`[Bing] Using verified site: ${siteUrl}`);
    console.log('[Bing] Starting multi-dimensional extraction...');

    // Step 2: Fetch all data in parallel
    const [queryStats, rankTraffic, pageStats, crawlStats, trafficSummary] = await Promise.allSettled([
      fetchQueryStats(apiKey, siteUrl),
      fetchRankAndTrafficStats(apiKey, siteUrl),
      fetchPageStats(apiKey, siteUrl),
      fetchCrawlStats(apiKey, siteUrl),
      fetchTrafficSummary(apiKey, siteUrl)
    ]);

    const unwrap = (r, name, fallback) => {
      if (r.status === 'fulfilled') {return r.value;}
      console.error(`[Bing] ${name} fetch failed:`, r.reason?.message);
      return fallback;
    };

    const queries = unwrap(queryStats, 'queryStats', []);
    const traffic = unwrap(rankTraffic, 'rankTraffic', []);
    const pages = unwrap(pageStats, 'pageStats', []);
    const crawl = unwrap(crawlStats, 'crawlStats', []);
    const trafficBreakdown = unwrap(trafficSummary, 'trafficSummary', { organic: 0, referral: 0, direct: 0 });

    // Build date series from rank/traffic stats (they come as daily entries)
    const dateSeries = traffic.map(row => ({
      date: row.date,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0
    }));

    const result = {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      queries,
      pages,
      traffic: trafficBreakdown,
      dateSeries,
      pageStats: crawl,
      errors: []
    };

    // Log any partial failures
    [queryStats, rankTraffic, pageStats, crawlStats, trafficSummary].forEach((r, i) => {
      const names = ['queryStats', 'rankTraffic', 'pageStats', 'crawlStats', 'trafficSummary'];
      if (r.status === 'rejected') {
        result.errors.push({ source: names[i], error: r.reason?.message });
      }
    });

    console.log(`[Bing] ✓ Extraction complete — ${result.queries.length} queries, ${result.pages.length} pages, ${result.dateSeries.length} days`);
    return result;

  } catch (error) {
    console.error('[Bing] Extraction error:', error);
    throw error;
  }
}

// ─── Site URL Resolution ────────────────────────────────────────────────────

/**
 * Discover the correct site URL from Bing's GetUserSites endpoint.
 * Bing requires the EXACT URL it has on file (e.g. "https://clodo.dev/")
 * which may differ from the GSC format ("sc-domain:clodo.dev").
 */
async function resolveVerifiedSiteUrl(apiKey, env) {
  const data = await bingGet(apiKey, `${BING_API_BASE}/GetUserSites`);
  const sites = data?.d || data || [];

  if (!Array.isArray(sites) || sites.length === 0) {
    return null;
  }

  // If SITE_URL is set, try to find a matching verified site
  const envSiteUrl = env.SITE_URL || '';
  // Extract domain from various formats: "sc-domain:clodo.dev", "https://clodo.dev/", "clodo.dev"
  const targetDomain = envSiteUrl
    .replace(/^sc-domain:/, '')
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '')
    .toLowerCase();

  // Find verified site matching our domain
  for (const site of sites) {
    if (!site.IsVerified) {continue;}
    const siteDomain = (site.Url || '')
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/$/, '')
      .toLowerCase();

    if (siteDomain === targetDomain || siteDomain.startsWith(targetDomain)) {
      return site.Url; // Return the exact URL Bing has
    }
  }

  // Fallback: return first verified site
  const verified = sites.find(s => s.IsVerified);
  return verified?.Url || null;
}

// ─── Bing API Helper ────────────────────────────────────────────────────────

async function bingGet(apiKey, url) {
  // If URL already has query params, append apikey with &
  const separator = url.includes('?') ? '&' : '?';
  const fullUrl = `${url}${separator}apikey=${apiKey}`;

  const response = await fetch(fullUrl, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json; charset=utf-8'
    }
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let errorMsg = `Bing API error: ${response.status}`;
    try {
      const err = JSON.parse(body);
      if (err.Message) {errorMsg += ` — ${err.Message}`;}
    } catch { /* not JSON */ }
    throw new Error(errorMsg);
  }

  return response.json();
}

// ─── Data Fetchers ──────────────────────────────────────────────────────────

/**
 * GetQueryStats — top queries with clicks, impressions, position
 * Response: { d: [{ Query, Clicks, Impressions, AvgClickPosition, AvgImpressionPosition, Date }] }
 */
async function fetchQueryStats(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    `${BING_API_BASE}/GetQueryStats?siteUrl=${encodeURIComponent(siteUrl)}`
  );

  const rows = data?.d || data || [];
  return rows.map(row => ({
    query: row.Query || '',
    clicks: row.Clicks || 0,
    impressions: row.Impressions || 0,
    ctr: row.Impressions > 0 ? (row.Clicks || 0) / row.Impressions : 0,
    position: row.AvgImpressionPosition || row.AvgClickPosition || 0,
    date: parseBingDate(row.Date)
  })).slice(0, 1000);
}

/**
 * GetRankAndTrafficStats — daily rank and traffic data
 * Response: { d: [{ Date, Clicks, Impressions }] }
 */
async function fetchRankAndTrafficStats(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    `${BING_API_BASE}/GetRankAndTrafficStats?siteUrl=${encodeURIComponent(siteUrl)}`
  );

  const rows = data?.d || data || [];
  return rows.map(row => ({
    date: parseBingDate(row.Date),
    clicks: row.Clicks || 0,
    impressions: row.Impressions || 0
  })).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}

/**
 * GetPageStats — per-page traffic statistics
 * Response: { d: [{ Url, Clicks, Impressions, ... }] }
 */
async function fetchPageStats(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    `${BING_API_BASE}/GetPageStats?siteUrl=${encodeURIComponent(siteUrl)}`
  );

  const rows = data?.d || data || [];
  return rows.map(row => ({
    page: row.Url || row.Page || '',
    clicks: row.Clicks || 0,
    impressions: row.Impressions || 0,
    ctr: row.Impressions > 0 ? (row.Clicks || 0) / row.Impressions : 0,
    position: row.AvgImpressionPosition || row.AvgClickPosition || 0
  })).slice(0, 500);
}

/**
 * GetCrawlStats — crawl statistics for the site
 * Response: { d: [{ Date, CrawledPages, ... }] }
 */
async function fetchCrawlStats(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    `${BING_API_BASE}/GetCrawlStats?siteUrl=${encodeURIComponent(siteUrl)}`
  );

  const rows = data?.d || data || [];
  return rows.map(row => ({
    date: parseBingDate(row.Date),
    crawledPages: row.CrawledPages || row.AllCrawledPages || 0,
    inIndex: row.InIndex ?? null,
    httpStatus: row.HttpStatus || 0,
    crawlErrors: row.CrawlErrors || 0
  })).slice(0, 500);
}

/**
 * GetTrafficSummary — traffic breakdown by source
 * Response: { d: { OrganicClicks, ReferralClicks, DirectClicks, ... } }
 */
async function fetchTrafficSummary(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    `${BING_API_BASE}/GetTrafficSummary?siteUrl=${encodeURIComponent(siteUrl)}`
  );

  const summary = data?.d || data || {};
  return {
    organic: summary.OrganicClicks || summary.Organic || 0,
    referral: summary.ReferralClicks || summary.Referral || 0,
    direct: summary.DirectClicks || summary.Direct || 0
  };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Parse Bing's date format: "/Date(1316156400000-0700)/" → "2011-09-16"
 */
function parseBingDate(dateStr) {
  if (!dateStr) {return null;}
  // Handle Bing's WCF date format: /Date(timestamp)/
  const match = dateStr.match?.(/\/Date\((\d+)([+-]\d{4})?\)\//);
  if (match) {
    return new Date(parseInt(match[1])).toISOString().split('T')[0];
  }
  // Handle ISO date strings
  if (typeof dateStr === 'string' && dateStr.includes('-')) {
    return dateStr.split('T')[0];
  }
  return dateStr;
}

/**
 * Summarize daily traffic stats into totals
 */
function summarizeTraffic(trafficRows) {
  const totals = trafficRows.reduce((acc, row) => {
    acc.clicks += row.clicks || 0;
    acc.impressions += row.impressions || 0;
    return acc;
  }, { clicks: 0, impressions: 0 });

  return {
    organic: totals.clicks,
    referral: 0,
    direct: 0,
    totalClicks: totals.clicks,
    totalImpressions: totals.impressions
  };
}
