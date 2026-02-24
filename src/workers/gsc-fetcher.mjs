/**
 * GSC Data Fetcher — Extracts Google Search Console query pipeline
 *
 * Encapsulates the 9 parallel GSC API calls, response parsing, and
 * data consolidation that were previously inlined in user-cockpit.mjs.
 *
 * Exported for use by:
 *   - user-cockpit.mjs (GET /my — full cockpit render)
 *   - /api/my/cockpit-data (lightweight JSON endpoint)
 *   - Background precompute jobs
 */

// ── Row Parsers ──────────────────────────────────────────────────────────

function parseQueryRows(rows) {
  const agg = new Map();
  for (const row of rows) {
    const q = row.keys[0];
    if (!agg.has(q)) agg.set(q, { query: q, clicks: 0, impressions: 0, ctrSum: 0, posSum: 0, count: 0 });
    const a = agg.get(q);
    a.clicks += row.clicks; a.impressions += row.impressions;
    a.ctrSum += row.ctr; a.posSum += row.position; a.count++;
  }
  return [...agg.values()].map(a => ({
    query: a.query, clicks: a.clicks, impressions: a.impressions,
    ctr: a.count > 0 ? a.ctrSum / a.count : 0,
    position: a.count > 0 ? a.posSum / a.count : 0
  }));
}

function parsePageRows(rows) {
  const agg = new Map();
  for (const row of rows) {
    const p = row.keys[0];
    if (!agg.has(p)) agg.set(p, { page: p, clicks: 0, impressions: 0, ctrSum: 0, posSum: 0, count: 0 });
    const a = agg.get(p);
    a.clicks += row.clicks; a.impressions += row.impressions;
    a.ctrSum += row.ctr; a.posSum += row.position; a.count++;
  }
  return [...agg.values()].map(a => ({
    page: a.page, clicks: a.clicks, impressions: a.impressions,
    ctr: a.count > 0 ? a.ctrSum / a.count : 0,
    position: a.count > 0 ? a.posSum / a.count : 0
  }));
}

function parseMultiDim(rows, dimNames) {
  return rows.map(row => {
    const obj = { clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position };
    dimNames.forEach((name, i) => { obj[name] = row.keys[i]; });
    return obj;
  });
}

function parseDailyTotals(rows) {
  return rows.map(row => ({
    date: row.keys[0], clicks: row.clicks, impressions: row.impressions,
    ctr: row.ctr, position: row.position
  })).sort((a, b) => a.date.localeCompare(b.date));
}

// ── Main Fetcher ─────────────────────────────────────────────────────────

/**
 * Fetch GSC data and consolidate into the standard analytics format.
 *
 * @param {string} siteUrl     - The GSC site URL (e.g. "sc-domain:example.com")
 * @param {string} accessToken - Valid Google OAuth2 access token
 * @param {number} days        - Number of days to query (default 90)
 * @param {object} env         - Cloudflare Worker env bindings
 * @param {object} [options]   - Additional options
 * @param {number} [options.timeoutMs] - Abort if queries exceed this duration (default: 15000ms)
 * @returns {Promise<object>}  - Consolidated analytics data
 */
export async function fetchGSCData(siteUrl, accessToken, days = 90, env = {}, options = {}) {
  const timeoutMs = options.timeoutMs || 15000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const endDate = new Date();
  endDate.setDate(endDate.getDate() - 3);
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - days);
  const startStr = startDate.toISOString().split('T')[0];
  const endStr = endDate.toISOString().split('T')[0];

  console.log(`[GSC-Fetcher] Fetching ${siteUrl}: ${startStr} → ${endStr} (${days}d)`);

  const gscQuery = async (dimensions, rowLimit = 5000) => {
    const resp = await fetch(
      'https://www.googleapis.com/webmasters/v3/sites/' +
        encodeURIComponent(siteUrl) + '/searchAnalytics/query',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ startDate: startStr, endDate: endStr, dimensions, rowLimit }),
        signal: controller.signal
      }
    );
    if (!resp.ok) {
      console.warn(`[GSC-Fetcher] Query ${dimensions.join('×')} failed: ${resp.status}`);
      return [];
    }
    return (await resp.json()).rows || [];
  };

  // ── 9 parallel queries ─────────────────────────────────────────────
  const [
    queryPage, queryCountry, queryDevice, queryDate,
    pageCountry, pageDevice, pageDate,
    searchAppearance, dailyTotals
  ] = await Promise.allSettled([
    gscQuery(['query', 'page'], 5000),
    gscQuery(['query', 'country'], 5000),
    gscQuery(['query', 'device'], 10000),
    gscQuery(['query', 'date'], 10000),
    gscQuery(['page', 'country'], 5000),
    gscQuery(['page', 'device'], 5000),
    gscQuery(['page', 'date'], 10000),
    gscQuery(['searchAppearance'], 1000),
    gscQuery(['date'], 500)
  ]);

  const unwrap = (r) => r.status === 'fulfilled' ? r.value : [];

  // Clear timeout — all queries settled (or aborted)
  clearTimeout(timeoutId);

  // ── Shape into standard GSC data structure ─────────────────────────
  const gscData = {
    timestamp: new Date().toISOString(),
    date: new Date().toISOString().split('T')[0],
    period: { startDate: startStr, endDate: endStr },
    queries: parseQueryRows(unwrap(queryDevice)),
    pages: parsePageRows(unwrap(pageDevice)),
    queryPageMap: parseMultiDim(unwrap(queryPage), ['query', 'page']),
    queryCountryMap: parseMultiDim(unwrap(queryCountry), ['query', 'country']),
    queryDeviceMap: parseMultiDim(unwrap(queryDevice), ['query', 'device']),
    queryDateSeries: parseMultiDim(unwrap(queryDate), ['query', 'date']),
    pageCountryMap: parseMultiDim(unwrap(pageCountry), ['page', 'country']),
    pageDeviceMap: parseMultiDim(unwrap(pageDevice), ['page', 'device']),
    pageDateSeries: parseMultiDim(unwrap(pageDate), ['page', 'date']),
    searchAppearance: parseMultiDim(unwrap(searchAppearance), ['searchAppearance']),
    dailyTotals: parseDailyTotals(unwrap(dailyTotals)),
    errors: []
  };

  // ── Consolidate ────────────────────────────────────────────────────
  const { consolidateData } = await import('../consolidation/consolidator.mjs');
  return consolidateData({ gsc: gscData }, env);
}
