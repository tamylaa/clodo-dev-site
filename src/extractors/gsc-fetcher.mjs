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

import { DeadlineBudget } from '../utils/deadline.mjs';
import { resilientFetch } from '../utils/resilient-fetch.mjs';
import { TIMEOUTS } from '../config/ttl.mjs';
import { getCircuitBreaker } from '../utils/circuit-breaker.mjs';
import { sli } from '../observability/sli-slo.mjs';
import { GSC_API, CIRCUIT_BREAKER_DEFAULTS, RETRY_DEFAULTS } from '../config/api-constants.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'gsc-fetcher' });

function buildGscBreakerScope(siteUrl) {
  const raw = String(siteUrl || '').trim().toLowerCase();
  return raw.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown-site';
}

// ── Row Parsers ──────────────────────────────────────────────────────────

function parseQueryRows(rows) {
  const agg = new Map();
  for (const row of rows) {
    const q = row.keys[0];
    if (!agg.has(q)) {
      agg.set(q, { query: q, clicks: 0, impressions: 0, ctrSum: 0, posSum: 0, count: 0 });
    }
    const a = agg.get(q);
    a.clicks += row.clicks;
    a.impressions += row.impressions;
    a.ctrSum += row.ctr;
    a.posSum += row.position;
    a.count++;
  }
  return [...agg.values()].map((a) => ({
    query: a.query,
    clicks: a.clicks,
    impressions: a.impressions,
    ctr: a.count > 0 ? a.ctrSum / a.count : 0,
    position: a.count > 0 ? a.posSum / a.count : 0,
  }));
}

function parsePageRows(rows) {
  const agg = new Map();
  for (const row of rows) {
    const p = row.keys[0];
    if (!agg.has(p)) {
      agg.set(p, { page: p, clicks: 0, impressions: 0, ctrSum: 0, posSum: 0, count: 0 });
    }
    const a = agg.get(p);
    a.clicks += row.clicks;
    a.impressions += row.impressions;
    a.ctrSum += row.ctr;
    a.posSum += row.position;
    a.count++;
  }
  return [...agg.values()].map((a) => ({
    page: a.page,
    clicks: a.clicks,
    impressions: a.impressions,
    ctr: a.count > 0 ? a.ctrSum / a.count : 0,
    position: a.count > 0 ? a.posSum / a.count : 0,
  }));
}

function parseMultiDim(rows, dimNames) {
  return rows.map((row) => {
    const obj = {
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    };
    dimNames.forEach((name, i) => {
      obj[name] = row.keys[i];
    });
    return obj;
  });
}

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

// ── Main Fetcher ─────────────────────────────────────────────────────────

/**
 * Fetch GSC data and consolidate into the standard analytics format.
 *
 * @param {string} siteUrl     - The GSC site URL (e.g. "sc-domain:example.com")
 * @param {string} accessToken - Valid Google OAuth2 access token
 * @param {number} days        - Number of days to query (default 90)
 * @param {object} env         - Cloudflare Worker env bindings
 * @param {object} [options]   - Additional options
 * @param {number|DeadlineBudget} [options.timeoutMs] - Timeout or DeadlineBudget (default: TIMEOUTS.GSC_QUERY)
 * @returns {Promise<object>}  - Consolidated analytics data with _meta
 */
export async function fetchGSCData(siteUrl, accessToken, days = 90, env = {}, options = {}) {
  const budget = DeadlineBudget.from(options.timeoutMs || TIMEOUTS.GSC_QUERY, {
    safetyMarginMs: 1000,
  });
  const signal = budget.createSignal();
  const breakerScope = buildGscBreakerScope(siteUrl);
  const breakerOptions = {
    failureThreshold: CIRCUIT_BREAKER_DEFAULTS.FAILURE_THRESHOLD,
    resetTimeout: CIRCUIT_BREAKER_DEFAULTS.RESET_TIMEOUT_MS,
    halfOpenMax: CIRCUIT_BREAKER_DEFAULTS.HALF_OPEN_MAX,
    isFailure: (err) => {
      // 4xx errors are client-side (bad token, bad request) — don't trip breaker
      if (err.message?.startsWith('HTTP 4')) {
        return false;
      }
      return true;
    },
  };

  const endDate = new Date();
  endDate.setDate(endDate.getDate() - 3);
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - days);
  const startStr = startDate.toISOString().split('T')[0];
  const endStr = endDate.toISOString().split('T')[0];

  logger.info(
    `[GSC-Fetcher] Fetching ${siteUrl}: ${startStr} → ${endStr} (${days}d, budget: ${budget.remainingMs}ms)`
  );

  const gscQuery = async (dimensions, rowLimit = 5000) => {
    const start = performance.now();
    const dimensionKey = dimensions.join('x');
    const breaker = getCircuitBreaker(`gsc-api:${breakerScope}:${dimensionKey}`, breakerOptions);
    const endpoint = `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
    const requestOptions = {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ startDate: startStr, endDate: endStr, dimensions, rowLimit }),
      signal,
    };
    try {
      const resp = await breaker.execute(async () => {
        const r = await resilientFetch(
          endpoint,
          requestOptions,
          {
            maxAttempts: RETRY_DEFAULTS.GSC_FETCH.maxAttempts,
            baseDelayMs: RETRY_DEFAULTS.GSC_FETCH.baseDelayMs,
            label: `GSC:${dimensions.join('×')}`,
            quiet: false,
          }
        );
        if (!r.ok) {
          throw new Error(`HTTP ${r.status}`);
        }
        return r;
      });
      sli.recordServiceLatency('gsc-api', performance.now() - start);
      return (await resp.json()).rows || [];
    } catch (err) {
      if (err.name === 'CircuitOpenError' && budget.remainingMs > 1500) {
        try {
          // Probe once outside the breaker. If upstream recovered, reset stale OPEN state.
          const probeResp = await resilientFetch(
            endpoint,
            requestOptions,
            {
              maxAttempts: 1,
              baseDelayMs: 250,
              label: `GSC:probe:${dimensions.join('×')}`,
              quiet: true,
            }
          );
          if (probeResp.ok) {
            if (typeof breaker.reset === 'function') {
              breaker.reset();
            }
            sli.recordServiceLatency('gsc-api', performance.now() - start);
            return (await probeResp.json()).rows || [];
          }
        } catch {
          // Fall through to the standard failure path below.
        }
      }

      sli.recordServiceLatency('gsc-api', performance.now() - start);
      if (err.name === 'CircuitOpenError') {
        sli.recordCircuitTrip();
      }
      logger.warn(`[GSC-Fetcher] Query ${dimensions.join('×')} failed: ${err.message}`);
      // Re-throw so Promise.allSettled captures as 'rejected' for _meta tracking
      throw err;
    }
  };

  // ── 9 parallel queries — each with named tracking ─────────────────
  const queryNames = [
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

  const results = await Promise.allSettled([
    gscQuery(['query', 'page'], GSC_API.ROW_LIMITS.QUERIES),
    gscQuery(['query', 'country'], GSC_API.ROW_LIMITS.QUERIES),
    gscQuery(['query', 'device'], GSC_API.ROW_LIMITS.DATE_SERIES),
    gscQuery(['query', 'date'], GSC_API.ROW_LIMITS.DATE_SERIES),
    gscQuery(['page', 'country'], GSC_API.ROW_LIMITS.PAGES),
    gscQuery(['page', 'device'], GSC_API.ROW_LIMITS.PAGES),
    gscQuery(['page', 'date'], GSC_API.ROW_LIMITS.DATE_SERIES),
    gscQuery(['searchAppearance'], GSC_API.ROW_LIMITS.SEARCH_APPEARANCE),
    gscQuery(['date'], GSC_API.ROW_LIMITS.DAILY_TOTALS),
  ]);

  // ── Per-query observability — log failures, track partial data ────
  const _meta = {
    complete: true,
    missingDimensions: [],
    fetchedAt: new Date().toISOString(),
    budgetRemainingMs: budget.remainingMs,
    queryCount: queryNames.length,
    queryDiagnostics: [],
  };

  const _httpStatusFromReason = (reason) => {
    const match = String(reason || '').match(/HTTP\s+(\d{3})/i);
    if (!match) {
      return null;
    }
    const status = Number.parseInt(match[1], 10);
    return Number.isFinite(status) ? status : null;
  };

  const _classifyFailure = (reason, status) => {
    const normalized = String(reason || '').toLowerCase();
    if (
      normalized.includes('timeout') ||
      normalized.includes('abort') ||
      normalized.includes('deadline')
    ) {
      return 'timeout';
    }
    if (normalized.includes('circuit')) {
      return 'circuit-open';
    }
    if (status === 401 || status === 403) {
      return 'auth';
    }
    if (status === 404) {
      return 'site-not-found';
    }
    if (status === 429) {
      return 'quota';
    }
    if (typeof status === 'number' && status >= 500) {
      return 'upstream-5xx';
    }
    if (typeof status === 'number' && status >= 400) {
      return 'upstream-4xx';
    }
    return 'unknown';
  };

  const unwrap = (r, idx) => {
    if (r.status === 'fulfilled') {
      _meta.queryDiagnostics.push({
        dimension: queryNames[idx],
        status: 'ok',
        rows: Array.isArray(r.value) ? r.value.length : 0,
      });
      return r.value;
    }
    // Log every failed query; avoid silent drops.
    const reason = r.reason?.message || String(r.reason);
    const httpStatus = _httpStatusFromReason(reason);
    const failureClass = _classifyFailure(reason, httpStatus);
    const isAbort =
      reason.includes('abort') || reason.includes('timeout') || reason.includes('Timeout');
    const tag = isAbort ? 'TIMEOUT' : 'ERROR';
    logger.warn(`[GSC-Fetcher] Query "${queryNames[idx]}" ${tag}: ${reason}`);
    _meta.complete = false;
    _meta.missingDimensions.push(queryNames[idx]);
    _meta.queryDiagnostics.push({
      dimension: queryNames[idx],
      status: 'error',
      rows: 0,
      httpStatus,
      failureClass,
      reason,
    });
    return [];
  };

  const [
    queryPage,
    queryCountry,
    queryDevice,
    queryDate,
    pageCountry,
    pageDevice,
    pageDate,
    searchAppearance,
    dailyTotals,
  ] = results.map((r, i) => unwrap(r, i));

  if (!_meta.complete) {
    logger.warn(
      `[GSC-Fetcher] Partial data: ${_meta.missingDimensions.length}/${queryNames.length} queries failed: [${_meta.missingDimensions.join(', ')}]`
    );
  }
  _meta.failureCount = _meta.missingDimensions.length;
  _meta.successCount = queryNames.length - _meta.failureCount;
  _meta.allDimensionsFailed = _meta.failureCount === queryNames.length;

  // ── Shape into standard GSC data structure ─────────────────────────
  const gscData = {
    timestamp: new Date().toISOString(),
    date: new Date().toISOString().split('T')[0],
    period: { startDate: startStr, endDate: endStr },
    queries: parseQueryRows(queryDevice),
    pages: parsePageRows(pageDevice),
    queryPageMap: parseMultiDim(queryPage, ['query', 'page']),
    queryCountryMap: parseMultiDim(queryCountry, ['query', 'country']),
    queryDeviceMap: parseMultiDim(queryDevice, ['query', 'device']),
    queryDateSeries: parseMultiDim(queryDate, ['query', 'date']),
    pageCountryMap: parseMultiDim(pageCountry, ['page', 'country']),
    pageDeviceMap: parseMultiDim(pageDevice, ['page', 'device']),
    pageDateSeries: parseMultiDim(pageDate, ['page', 'date']),
    searchAppearance: parseMultiDim(searchAppearance, ['searchAppearance']),
    dailyTotals: parseDailyTotals(dailyTotals),
    errors: [],
    _meta,
  };

  // ── Consolidate ────────────────────────────────────────────────────
  const { consolidateData } = await import('../consolidation/consolidator.mjs');
  return consolidateData({ gsc: gscData }, env);
}
