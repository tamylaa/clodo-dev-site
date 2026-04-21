/**
 * Google Search Console Data Extractor
 * Fetches multi-dimensional data from GSC API using OAuth or Service Account authentication
 *
 * DO NOT EDIT DIRECTLY without updating src/extractors/CLAUDE.md and human review.
 *
 * Extraction strategy (9 query sets):
 *   1. query × page       → keyword-to-page mapping
 *   2. query × country     → geo performance per keyword
 *   3. query × device      → device performance per keyword
 *   4. query × date        → keyword trends over time
 *   5. page × country      → page geo performance
 *   6. page × device       → page device performance
 *   7. page × date         → page trends over time
 *   8. searchAppearance    → rich result / AMP / video presence
 *   9. date                → daily totals for trend line
 */

import { GSC_API, GOOGLE_OAUTH } from '../config/api-constants.mjs';
import { TTL_MS } from '../config/ttl.mjs';
import { resilientFetch } from '../utils/resilient-fetch.mjs';

/** GSC data has a ~2-day processing lag */
const GSC_DATA_LAG_MS = TTL_MS.TWO_DAYS;
/** Full GSC history window (~480 days / ~16 months) */
const GSC_FULL_HISTORY_MS = 480 * TTL_MS.ONE_DAY;
/** Delta window for incremental date-series queries (7 days) */
const GSC_DELTA_WINDOW_MS = 7 * TTL_MS.ONE_DAY;
/** Pagination safety cap — max total rows per dimension */
const GSC_PAGINATION_CAP = 100000;

export async function extractGoogleSearchConsole(env, options = {}) {
  const authMethod = env.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD || 'oauth';

  if (authMethod === 'service_account') {
    return extractWithServiceAccount(env, options);
  } else {
    return extractWithOAuth(env, options);
  }
}

async function extractWithOAuth(env, options = {}) {
  const config = {
    clientId: env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID,
    clientSecret: env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET,
    refreshToken: env.GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN,
    siteUrl: env.SITE_URL,
  };

  if (!config.siteUrl) {
    console.warn('[GSC] Missing SITE_URL, skipping extraction');
    return null;
  }

  if (!config.clientId || !config.clientSecret) {
    console.warn('[GSC] Missing OAuth credentials, skipping extraction');
    return null;
  }

  try {
    const accessToken = await getGoogleAccessToken(config);
    return await fetchAllDimensions(accessToken, {
      siteUrl: config.siteUrl,
      since: options.since,
      startDate: options.startDate,
      endDate: options.endDate,
      incremental: options.incremental,
    });
  } catch (error) {
    console.error('[GSC] OAuth extraction error:', error);
    throw error;
  }
}

async function extractWithServiceAccount(env, options = {}) {
  const serviceAccountKey = env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY;
  const siteUrl = env.SITE_URL;
  const { since } = options;

  if (!siteUrl) {
    console.warn('[GSC] Missing SITE_URL, skipping service account extraction');
    return null;
  }

  if (!serviceAccountKey) {
    console.warn('[GSC] Missing service account key, skipping extraction');
    return null;
  }

  try {
    const keyData = JSON.parse(serviceAccountKey);
    const accessToken = await getServiceAccountAccessToken(keyData);
    return await fetchAllDimensions(accessToken, {
      siteUrl,
      since,
      startDate: options.startDate,
      endDate: options.endDate,
      incremental: options.incremental,
    });
  } catch (error) {
    console.error('[GSC] Service account extraction error:', error);
    throw error;
  }
}

/**
 * Get an access token using a Google service account key.
 * Uses the Web Crypto API (crypto.subtle) instead of Node.js crypto,
 * so it works on Cloudflare Workers, Deno, browsers, etc.
 *
 * Exported for reuse by gsc-indexing.mjs (URL Inspection API).
 */
export async function getServiceAccountAccessToken(keyData) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: keyData.client_email,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: GOOGLE_OAUTH.TOKEN_ENDPOINT,
    iat: now,
    exp: now + 3600,
  };

  // Base64url encode helper
  const b64url = (obj) => {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  };

  const headerB64 = b64url(header);
  const payloadB64 = b64url(payload);
  const signingInput = `${headerB64}.${payloadB64}`;

  // Import PEM private key into Web Crypto
  const pemBody = keyData.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  const binaryKey = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    binaryKey.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  // Sign the JWT
  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const jwt = `${signingInput}.${signatureB64}`;

  // Exchange JWT for access token
  const response = await fetch(GOOGLE_OAUTH.TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Google token exchange failed: ${response.status} — ${errorText.slice(0, 300)}`
    );
  }

  const tokenData = await response.json();
  console.log('[GSC] ✓ Service account access token obtained');
  return tokenData.access_token;
}

export async function getGoogleAccessToken(config) {
  try {
    const response = await fetch(GOOGLE_OAUTH.TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!response || !response.ok) {
      throw new Error(
        'Failed to get Google access token: ' + (response ? response.status : 'no response')
      );
    }

    const data = await response.json();
    return data.access_token;
  } catch (error) {
    console.error('[GSC] Token fetch error:', error);
    throw error;
  }
}

// ─── Date Range Helpers ─────────────────────────────────────────────────────

/**
 * Compute the date range for extraction.
 * Supports explicit overrides (for backfill) or incremental `since`.
 *
 * @param {Date|string|null} since - Fetch data starting from this date
 * @param {string|null} explicitStart - Explicit start date (YYYY-MM-DD), overrides `since`
 * @param {string|null} explicitEnd - Explicit end date (YYYY-MM-DD), overrides default
 */
function getDateRange(since, explicitStart = null, explicitEnd = null) {
  const endDate = explicitEnd ? new Date(explicitEnd) : new Date(Date.now() - GSC_DATA_LAG_MS); // 2-day lag

  // When no 'since' or explicit start: use full platform history (~16 months).
  // GSC API efficiently aggregates any date range in a single API call.
  // Using the full window ensures KPIs reflect ALL available data.
  const startDate = explicitStart
    ? new Date(explicitStart)
    : since
      ? new Date(since)
      : new Date(endDate.getTime() - GSC_FULL_HISTORY_MS);

  return {
    startDate: startDate.toISOString().split('T')[0],
    endDate: endDate.toISOString().split('T')[0],
  };
}

// ─── Core GSC Query Function ────────────────────────────────────────────────

/**
 * Execute a GSC Search Analytics query with resilient fetch and pagination.
 *
 * Uses resilientFetch for automatic retry on 429/5xx (3 attempts, exponential backoff).
 * Paginates via startRow until all rows are retrieved or the safety cap is reached.
 *
 * @param {string} accessToken - Google OAuth access token
 * @param {string} siteUrl - Site URL (e.g. 'https://example.com')
 * @param {Object} opts - Query options
 * @returns {Promise<Array>} Array of result rows
 */
async function gscQuery(
  accessToken,
  siteUrl,
  { dimensions, rowLimit = 25000, startDate, endDate, dimensionFilterGroups }
) {
  const dimLabel = dimensions.join('×');
  const allRows = [];
  let startRow = 0;

  while (true) {
    const body = {
      startDate,
      endDate,
      dimensions,
      rowLimit,
      startRow,
    };
    if (dimensionFilterGroups) {
      body.dimensionFilterGroups = dimensionFilterGroups;
    }

    const response = await resilientFetch(
      `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
      {
        label: `GSC:${dimLabel}`,
        maxAttempts: 3,
        baseDelayMs: 1500,
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `GSC API ${dimLabel} failed: ${response.status} — ${errorText.slice(0, 200)}`
      );
    }

    const data = await response.json();
    const rows = data.rows || [];
    for (let i = 0; i < rows.length; i++) {
      allRows.push(rows[i]);
    }

    // If we received fewer rows than the limit, we've exhausted the result set
    if (rows.length < rowLimit) {
      break;
    }

    // Advance the cursor for the next page
    startRow += rows.length;

    // Safety cap to prevent infinite pagination loops
    if (allRows.length >= GSC_PAGINATION_CAP) {
      console.warn(
        `[GSC] Pagination cap reached for ${dimLabel}: ${allRows.length} rows (cap: ${GSC_PAGINATION_CAP})`
      );
      break;
    }
  }

  if (startRow > 0) {
    console.log(
      `[GSC] ${dimLabel}: paginated ${Math.ceil(allRows.length / rowLimit)} pages, ${allRows.length} total rows`
    );
  }

  return allRows;
}

// ─── Multi-Dimensional Extraction ───────────────────────────────────────────

async function fetchAllDimensions(accessToken, config) {
  const { siteUrl, since, startDate: explicitStart, endDate: explicitEnd, incremental } = config;

  // Full window for aggregate queries (query×page, query×country, etc.)
  const { startDate: aggStartDate, endDate: aggEndDate } = getDateRange(
    null,
    explicitStart,
    explicitEnd
  );

  // Delta window for date-series queries (query×date, page×date, daily totals).
  // In incremental mode, date-series queries use a shorter window (7 days) which
  // gives BETTER granularity — with 10K row limits, a 7-day window captures ~1400
  // queries per day vs only ~20 queries per day across 480 days.
  const dateSeriesStart = incremental
    ? new Date(Date.now() - GSC_DATA_LAG_MS - GSC_DELTA_WINDOW_MS).toISOString().split('T')[0]
    : explicitStart || (since ? new Date(since).toISOString().split('T')[0] : aggStartDate);
  const dateSeriesEnd = aggEndDate; // Always same end

  const aggLabel = explicitStart ? 'Backfill' : 'Full';
  const dateLabel = incremental ? `Incremental(${dateSeriesStart})` : aggLabel;
  console.log(
    `[GSC] Extraction — aggregates: ${aggLabel} ${aggStartDate}→${aggEndDate}, date-series: ${dateLabel} ${dateSeriesStart}→${dateSeriesEnd}`
  );

  // Run GSC queries in 3 sequential batches to stay within the 128MB Worker memory limit.
  // Each batch runs its queries in parallel, but only one batch is alive at a time.
  // This caps peak memory to ~3 concurrent query results instead of 9.

  // Batch 1: Aggregate queries (query× dimensions)
  const [queryPage, queryCountry, queryDevice] = await Promise.allSettled([
    // 1. query × page — keyword-to-page mapping (aggregate — full window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'page'],
      rowLimit: 5000,
      startDate: aggStartDate,
      endDate: aggEndDate,
    }),
    // 2. query × country — geo performance per keyword (aggregate — full window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'country'],
      rowLimit: 5000,
      startDate: aggStartDate,
      endDate: aggEndDate,
    }),
    // 3. query × device — device performance per keyword (aggregate — full window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'device'],
      rowLimit: 10000,
      startDate: aggStartDate,
      endDate: aggEndDate,
    }),
  ]);

  // Batch 2: Page aggregate + date-series queries
  const [pageCountry, pageDevice, queryDate, pageDate] = await Promise.allSettled([
    // 4. page × country — page geo performance (aggregate — full window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['page', 'country'],
      rowLimit: 5000,
      startDate: aggStartDate,
      endDate: aggEndDate,
    }),
    // 5. page × device — page device performance (aggregate — full window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['page', 'device'],
      rowLimit: 5000,
      startDate: aggStartDate,
      endDate: aggEndDate,
    }),
    // 6. query × date — keyword trends over time (date-series — delta window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'date'],
      rowLimit: 10000,
      startDate: dateSeriesStart,
      endDate: dateSeriesEnd,
    }),
    // 7. page × date — page trends over time (date-series — delta window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['page', 'date'],
      rowLimit: 10000,
      startDate: dateSeriesStart,
      endDate: dateSeriesEnd,
    }),
  ]);

  // Batch 3: Lightweight metadata queries
  const [searchAppearance, dailyTotals] = await Promise.allSettled([
    // 8. searchAppearance — rich results, AMP, video (aggregate — full window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['searchAppearance'],
      rowLimit: 1000,
      startDate: aggStartDate,
      endDate: aggEndDate,
    }),
    // 9. date — daily totals for trend line (date-series — delta window)
    gscQuery(accessToken, siteUrl, {
      dimensions: ['date'],
      rowLimit: 500,
      startDate: dateSeriesStart,
      endDate: dateSeriesEnd,
    }),
  ]);

  // Batch 4: Image search queries (separate searchType — non-blocking)
  let imageQueries = { status: 'fulfilled', value: [] };
  try {
    const imageBody = {
      startDate: aggStartDate,
      endDate: aggEndDate,
      dimensions: ['query'],
      rowLimit: 2000,
      type: 'image',
    };
    const imageResp = await resilientFetch(
      `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(imageBody),
      },
      { label: 'GSC:image', maxAttempts: 2, baseDelayMs: 1500 }
    );
    if (imageResp.ok) {
      const imageData = await imageResp.json();
      imageQueries = { status: 'fulfilled', value: imageData.rows || [] };
    }
  } catch {
    console.warn('[GSC] Image search query failed (non-blocking)');
  }

  // Helper to extract value or log warning
  const unwrap = (result, name) => {
    if (result.status === 'fulfilled') {
      return result.value;
    }
    console.warn(`[GSC] ${name} query failed:`, result.reason?.message);
    return [];
  };

  // Parse raw rows into structured data
  const result = {
    timestamp: new Date().toISOString(),
    date: new Date().toISOString().split('T')[0],
    period: { startDate: aggStartDate, endDate: aggEndDate },
    dateSeriesPeriod: { startDate: dateSeriesStart, endDate: dateSeriesEnd },
    incremental: Boolean(incremental),

    // Legacy flat arrays (backward-compatible)
    queries: parseQueryRows(unwrap(queryDevice, 'query×device')),
    pages: parsePageRows(unwrap(pageDevice, 'page×device')),

    // New multi-dimensional datasets
    queryPageMap: parseMultiDim(unwrap(queryPage, 'query×page'), ['query', 'page']),
    queryCountryMap: parseMultiDim(unwrap(queryCountry, 'query×country'), ['query', 'country']),
    queryDeviceMap: parseMultiDim(unwrap(queryDevice, 'query×device'), ['query', 'device']),
    queryDateSeries: parseMultiDim(unwrap(queryDate, 'query×date'), ['query', 'date']),
    pageCountryMap: parseMultiDim(unwrap(pageCountry, 'page×country'), ['page', 'country']),
    pageDeviceMap: parseMultiDim(unwrap(pageDevice, 'page×device'), ['page', 'device']),
    pageDateSeries: parseMultiDim(unwrap(pageDate, 'page×date'), ['page', 'date']),
    searchAppearance: parseMultiDim(unwrap(searchAppearance, 'searchAppearance'), [
      'searchAppearance',
    ]),
    dailyTotals: parseDailyTotals(unwrap(dailyTotals, 'date')),

    // Image search queries (searchType=image)
    imageSearchQueries: parseQueryRows(unwrap(imageQueries, 'image')),

    // Extraction metadata
    errors: [],
  };

  // Collect any errors
  const names = [
    'query×page',
    'query×country',
    'query×device',
    'query×date',
    'page×country',
    'page×device',
    'page×date',
    'searchAppearance',
    'date',
  ];
  [
    queryPage,
    queryCountry,
    queryDevice,
    queryDate,
    pageCountry,
    pageDevice,
    pageDate,
    searchAppearance,
    dailyTotals,
  ].forEach((r, i) => {
    if (r.status === 'rejected') {
      result.errors.push({ source: names[i], error: r.reason?.message });
    }
  });

  console.log(
    `[GSC] ✓ Multi-dimensional extraction complete — ${result.queries.length} queries, ${result.pages.length} pages, ${result.dailyTotals.length} days, ${result.queryPageMap.length} query-page pairs`
  );

  return result;
}

// ─── Row Parsers ────────────────────────────────────────────────────────────

/**
 * Generic multi-dimension row parser.
 * Each GSC row has keys[] matching the dimensions array, plus clicks/impressions/ctr/position.
 */
function parseMultiDim(rows, dimensionNames) {
  return rows.map((row) => {
    const entry = {
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    };
    dimensionNames.forEach((dim, i) => {
      entry[dim] = row.keys[i];
    });
    return entry;
  });
}

/**
 * Backward-compatible query parser — aggregates across devices to produce
 * a flat list of queries with their totals.
 */
function parseQueryRows(deviceRows) {
  const queryMap = new Map();
  for (const row of deviceRows) {
    const query = row.keys[0];
    if (!queryMap.has(query)) {
      queryMap.set(query, { query, clicks: 0, impressions: 0, posWeightedSum: 0 });
    }
    const agg = queryMap.get(query);
    agg.clicks += row.clicks;
    agg.impressions += row.impressions;
    agg.posWeightedSum += row.position * (row.impressions || 0);
  }

  return Array.from(queryMap.values())
    .map((q) => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.impressions > 0 ? q.clicks / q.impressions : 0,
      position: q.impressions > 0 ? q.posWeightedSum / q.impressions : 0,
    }))
    .sort((a, b) => b.impressions - a.impressions);
}

/**
 * Backward-compatible page parser — aggregates across devices.
 */
function parsePageRows(deviceRows) {
  const pageMap = new Map();
  for (const row of deviceRows) {
    const page = row.keys[0];
    if (!pageMap.has(page)) {
      pageMap.set(page, { page, clicks: 0, impressions: 0, posWeightedSum: 0 });
    }
    const agg = pageMap.get(page);
    agg.clicks += row.clicks;
    agg.impressions += row.impressions;
    agg.posWeightedSum += row.position * (row.impressions || 0);
  }

  return Array.from(pageMap.values())
    .map((p) => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: p.impressions > 0 ? p.clicks / p.impressions : 0,
      position: p.impressions > 0 ? p.posWeightedSum / p.impressions : 0,
    }))
    .sort((a, b) => b.impressions - a.impressions);
}

/**
 * Parse daily totals for trend line.
 */
function parseDailyTotals(rows) {
  return rows
    .map((row) => ({
      date: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
