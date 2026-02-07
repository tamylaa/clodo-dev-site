/**
 * Bing Webmaster Tools Data Extractor
 * Fetches search analytics data from Bing API with date-series and device breakdowns
 */

export async function extractBingWebmaster(env) {
  const apiKey = env.BING_WEBMASTER_API_KEY;
  const siteUrl = env.SITE_URL || 'https://clodo.dev';

  if (!apiKey) {
    console.warn('[Bing] Missing API key, skipping extraction');
    return null;
  }

  try {
    console.log('[Bing] Starting multi-dimensional extraction...');

    const [queries, pages, traffic, dateSeries, pageStats] = await Promise.allSettled([
      fetchBingQueries(apiKey, siteUrl),
      fetchBingPages(apiKey, siteUrl),
      fetchBingTraffic(apiKey, siteUrl),
      fetchBingDateSeries(apiKey, siteUrl),
      fetchBingPageStats(apiKey, siteUrl)
    ]);

    const unwrap = (r, name, fallback) => {
      if (r.status === 'fulfilled') return r.value;
      console.error(`[Bing] ${name} fetch failed:`, r.reason?.message);
      return fallback;
    };

    const result = {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      queries: unwrap(queries, 'queries', []),
      pages: unwrap(pages, 'pages', []),
      traffic: unwrap(traffic, 'traffic', { organic: 0, referral: 0, direct: 0 }),
      dateSeries: unwrap(dateSeries, 'dateSeries', []),
      pageStats: unwrap(pageStats, 'pageStats', []),
      errors: []
    };

    [queries, pages, traffic, dateSeries, pageStats].forEach((r, i) => {
      const names = ['queries', 'pages', 'traffic', 'dateSeries', 'pageStats'];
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

// ─── Bing API Helper ────────────────────────────────────────────────────────

async function bingGet(apiKey, url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: { 'X-API-Key': apiKey }
  });
  if (!response.ok) {
    throw new Error(`Bing API error: ${response.status}`);
  }
  return response.json();
}

// ─── Query Fetchers ─────────────────────────────────────────────────────────

async function fetchBingQueries(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    'https://www.bingwebmastertools.com/api/v1/sites/' + encodeURIComponent(siteUrl) + '/search-analytics/queries'
  );

  return (data.value || []).map(row => ({
    query: row.query,
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: row.ctr || 0,
    position: row.position || 0
  })).slice(0, 1000);
}

async function fetchBingPages(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    'https://www.bingwebmastertools.com/api/v1/sites/' + encodeURIComponent(siteUrl) + '/search-analytics/pages'
  );

  return (data.value || []).map(row => ({
    page: row.page,
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: row.ctr || 0,
    position: row.position || 0
  })).slice(0, 500);
}

async function fetchBingTraffic(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    'https://www.bingwebmastertools.com/api/v1/sites/' + encodeURIComponent(siteUrl) + '/traffic'
  );

  return {
    organic: data.organic || 0,
    referral: data.referral || 0,
    direct: data.direct || 0
  };
}

/**
 * Fetch daily date-series for trend analysis (last 28 days)
 */
async function fetchBingDateSeries(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    'https://www.bingwebmastertools.com/api/v1/sites/' + encodeURIComponent(siteUrl) + '/search-analytics/date-series'
  );

  return (data.value || []).map(row => ({
    date: row.date,
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: row.ctr || 0,
    position: row.position || 0
  })).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}

/**
 * Fetch per-page detailed stats with crawl and index info
 */
async function fetchBingPageStats(apiKey, siteUrl) {
  const data = await bingGet(apiKey,
    'https://www.bingwebmastertools.com/api/v1/sites/' + encodeURIComponent(siteUrl) + '/page-stats'
  );

  return (data.value || []).map(row => ({
    url: row.url,
    crawledDate: row.crawledDate || null,
    httpStatus: row.httpStatus || 0,
    inIndex: row.inIndex ?? null,
    issues: row.issues || []
  })).slice(0, 500);
}
