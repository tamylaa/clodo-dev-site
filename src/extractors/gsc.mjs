/**
 * Google Search Console Data Extractor
 * Fetches multi-dimensional data from GSC API using OAuth or Service Account authentication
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

/** GSC data has a ~2-day processing lag */
const GSC_DATA_LAG_MS = TTL_MS.TWO_DAYS;
/** Full GSC history window (~480 days / ~16 months) */
const GSC_FULL_HISTORY_MS = 480 * TTL_MS.ONE_DAY;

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
    siteUrl: env.SITE_URL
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
      endDate: options.endDate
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
      endDate: options.endDate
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
    exp: now + 3600
  };

  // Base64url encode helper
  const b64url = (obj) => {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };

  const headerB64 = b64url(header);
  const payloadB64 = b64url(payload);
  const signingInput = `${headerB64}.${payloadB64}`;

  // Import PEM private key into Web Crypto
  const pemBody = keyData.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  const binaryKey = Uint8Array.from(atob(pemBody), c => c.charCodeAt(0));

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
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const jwt = `${signingInput}.${signatureB64}`;

  // Exchange JWT for access token
  const response = await fetch(GOOGLE_OAUTH.TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Google token exchange failed: ${response.status} — ${errorText.slice(0, 300)}`);
  }

  const tokenData = await response.json();
  console.log('[GSC] ✓ Service account access token obtained');
  return tokenData.access_token;
}

async function getGoogleAccessToken(config) {
  try {
    const response = await fetch(GOOGLE_OAUTH.TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: 'refresh_token'
      })
    });

    if (!response || !response.ok) {
      throw new Error('Failed to get Google access token: ' + (response ? response.status : 'no response'));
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
  const endDate = explicitEnd
    ? new Date(explicitEnd)
    : new Date(Date.now() - GSC_DATA_LAG_MS); // 2-day lag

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
    endDate: endDate.toISOString().split('T')[0]
  };
}

// ─── Core GSC Query Function ────────────────────────────────────────────────

async function gscQuery(accessToken, siteUrl, { dimensions, rowLimit = 25000, startDate, endDate, dimensionFilterGroups }) {
  const body = {
    startDate,
    endDate,
    dimensions,
    rowLimit
  };
  if (dimensionFilterGroups) {
    body.dimensionFilterGroups = dimensionFilterGroups;
  }

  const response = await fetch(
    `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GSC API ${dimensions.join('×')} failed: ${response.status} — ${errorText.slice(0, 200)}`);
  }

  const data = await response.json();
  return data.rows || [];
}

// ─── Multi-Dimensional Extraction ───────────────────────────────────────────

async function fetchAllDimensions(accessToken, config) {
  const { siteUrl, since, startDate: explicitStart, endDate: explicitEnd } = config;
  const { startDate, endDate } = getDateRange(since, explicitStart, explicitEnd);
  const label = explicitStart ? 'Backfill' : since ? 'Incremental' : 'Full';

  console.log(`[GSC] ${label} multi-dimensional extraction: ${startDate} → ${endDate}`);

  // Run all 9 query sets in parallel (GSC rate limit is 200/min — we use 9)
  const [
    queryPage,
    queryCountry,
    queryDevice,
    queryDate,
    pageCountry,
    pageDevice,
    pageDate,
    searchAppearance,
    dailyTotals
  ] = await Promise.allSettled([
    // 1. query × page — keyword-to-page mapping
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'page'],
      rowLimit: 5000,
      startDate, endDate
    }),
    // 2. query × country — geo performance per keyword
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'country'],
      rowLimit: 5000,
      startDate, endDate
    }),
    // 3. query × device — device performance per keyword
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'device'],
      rowLimit: 10000,
      startDate, endDate
    }),
    // 4. query × date — keyword trends over time
    gscQuery(accessToken, siteUrl, {
      dimensions: ['query', 'date'],
      rowLimit: 10000,
      startDate, endDate
    }),
    // 5. page × country — page geo performance
    gscQuery(accessToken, siteUrl, {
      dimensions: ['page', 'country'],
      rowLimit: 5000,
      startDate, endDate
    }),
    // 6. page × device — page device performance
    gscQuery(accessToken, siteUrl, {
      dimensions: ['page', 'device'],
      rowLimit: 5000,
      startDate, endDate
    }),
    // 7. page × date — page trends over time
    gscQuery(accessToken, siteUrl, {
      dimensions: ['page', 'date'],
      rowLimit: 10000,
      startDate, endDate
    }),
    // 8. searchAppearance — rich results, AMP, video
    gscQuery(accessToken, siteUrl, {
      dimensions: ['searchAppearance'],
      rowLimit: 1000,
      startDate, endDate
    }),
    // 9. date — daily totals for trend line
    gscQuery(accessToken, siteUrl, {
      dimensions: ['date'],
      rowLimit: 500,
      startDate, endDate
    })
  ]);

  // Helper to extract value or log warning
  const unwrap = (result, name) => {
    if (result.status === 'fulfilled') return result.value;
    console.warn(`[GSC] ${name} query failed:`, result.reason?.message);
    return [];
  };

  // Parse raw rows into structured data
  const result = {
    timestamp: new Date().toISOString(),
    date: new Date().toISOString().split('T')[0],
    period: { startDate, endDate },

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
    searchAppearance: parseMultiDim(unwrap(searchAppearance, 'searchAppearance'), ['searchAppearance']),
    dailyTotals: parseDailyTotals(unwrap(dailyTotals, 'date')),

    // Extraction metadata
    errors: []
  };

  // Collect any errors
  const names = ['query×page', 'query×country', 'query×device', 'query×date', 'page×country', 'page×device', 'page×date', 'searchAppearance', 'date'];
  [queryPage, queryCountry, queryDevice, queryDate, pageCountry, pageDevice, pageDate, searchAppearance, dailyTotals].forEach((r, i) => {
    if (r.status === 'rejected') {
      result.errors.push({ source: names[i], error: r.reason?.message });
    }
  });

  console.log(`[GSC] ✓ Multi-dimensional extraction complete — ${result.queries.length} queries, ${result.pages.length} pages, ${result.dailyTotals.length} days, ${result.queryPageMap.length} query-page pairs`);

  return result;
}

// ─── Row Parsers ────────────────────────────────────────────────────────────

/**
 * Generic multi-dimension row parser.
 * Each GSC row has keys[] matching the dimensions array, plus clicks/impressions/ctr/position.
 */
function parseMultiDim(rows, dimensionNames) {
  return rows.map(row => {
    const entry = {
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position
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
    .map(q => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.impressions > 0 ? q.clicks / q.impressions : 0,
      position: q.impressions > 0 ? q.posWeightedSum / q.impressions : 0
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
    .map(p => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: p.impressions > 0 ? p.clicks / p.impressions : 0,
      position: p.impressions > 0 ? p.posWeightedSum / p.impressions : 0
    }))
    .sort((a, b) => b.impressions - a.impressions);
}

/**
 * Parse daily totals for trend line.
 */
function parseDailyTotals(rows) {
  return rows
    .map(row => ({
      date: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
