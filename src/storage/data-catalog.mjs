/**
 * Data Catalog Manager
 * 
 * Tracks what data exists across all sources — date ranges, gaps, completeness.
 * Uses KV for fast lookups and R2 for the master manifest.
 * 
 * KV Keys:
 *   catalog:{source}        → { earliest, latest, totalDays, gaps[], lastUpdated }
 *   extraction:last:{source} → ISO timestamp of last successful extraction
 *   backfill:status          → { state, progress, currentChunk, totalChunks, started }
 *   backfill:{source}        → { completedChunks[], nextStartDate, errors[] }
 */

import { TTL, TTL_MS } from '../config/ttl.mjs';

// ─── Constants ──────────────────────────────────────────────────────────────

const SOURCES = ['gsc', 'bing', 'cloudflare'];

const SOURCE_LIMITS = {
  gsc: { maxHistoryDays: 480, dataLagDays: 2 },       // ~16 months, 2-day lag
  bing: { maxHistoryDays: 180, dataLagDays: 1 },      // ~6 months
  cloudflare: { maxHistoryDays: 30, dataLagDays: 0 }   // 30 days max
};

const CATALOG_TTL = TTL.COUPON_USAGE; // 1 year

// ─── Catalog CRUD ───────────────────────────────────────────────────────────

// ─── Tenant-scoped KV helpers ───────────────────────────────────────────────

function _kvGet(env, tenant, key, type) {
  return tenant ? tenant.kvGet(key, type) : env.KV_ANALYTICS.get(key, type);
}

function _kvPut(env, tenant, key, value, options) {
  return tenant ? tenant.kvPut(key, value, options) : env.KV_ANALYTICS.put(key, value, options);
}

/**
 * Get the catalog entry for a source
 * @param {Object} env - Worker environment (KV_ANALYTICS binding)
 * @param {string} source - 'gsc' | 'bing' | 'cloudflare'
 * @param {Object} [tenant] - Optional TenantContext for multi-tenant scoping
 * @returns {Promise<Object|null>}
 */
export async function getCatalog(env, source, tenant = null) {
  try {
    return await _kvGet(env, tenant, `catalog:${source}`, 'json');
  } catch {
    return null;
  }
}

/**
 * Get catalogs for all sources
 */
export async function getAllCatalogs(env, tenant = null) {
  const results = {};
  for (const source of SOURCES) {
    results[source] = await getCatalog(env, source, tenant);
  }
  return results;
}

/**
 * Update the catalog for a source after storing new data
 * @param {Object} env
 * @param {string} source
 * @param {string[]} newDates - Array of YYYY-MM-DD dates that were stored
 */
export async function updateCatalog(env, source, newDates, tenant = null) {
  if (!newDates || newDates.length === 0) {return;}

  const existing = await getCatalog(env, source, tenant) || {
    earliest: null,
    latest: null,
    totalDays: 0,
    dates: [],
    gaps: [],
    lastUpdated: null
  };

  // Merge new dates with existing
  const allDates = new Set([...(existing.dates || []), ...newDates]);
  const sortedDates = [...allDates].sort();

  const earliest = sortedDates[0];
  const latest = sortedDates[sortedDates.length - 1];

  // Detect gaps (missing dates in the range)
  const gaps = detectGaps(sortedDates);

  const catalog = {
    earliest,
    latest,
    totalDays: sortedDates.length,
    dates: sortedDates,
    gaps,
    lastUpdated: new Date().toISOString()
  };

  await _kvPut(env, tenant, `catalog:${source}`, JSON.stringify(catalog), {
    expirationTtl: CATALOG_TTL
  });

  return catalog;
}

/**
 * Record a successful extraction timestamp for a source
 */
export async function recordExtraction(env, source, timestamp = new Date().toISOString(), tenant = null) {
  await _kvPut(env, tenant, `extraction:last:${source}`, timestamp, {
    expirationTtl: CATALOG_TTL
  });
}

/**
 * Get the last extraction timestamp for a source
 */
export async function getLastExtraction(env, source, tenant = null) {
  return await _kvGet(env, tenant, `extraction:last:${source}`);
}

/**
 * Get the last extraction dates for all sources
 */
export async function getAllLastExtractions(env, tenant = null) {
  const results = {};
  for (const source of SOURCES) {
    results[source] = await getLastExtraction(env, source, tenant);
  }
  return results;
}

// ─── Backfill State ─────────────────────────────────────────────────────────

/**
 * Get the overall backfill status
 * @returns {Promise<Object>} { state: 'idle'|'running'|'complete'|'error', progress, ... }
 */
export async function getBackfillStatus(env, tenant = null) {
  const status = await _kvGet(env, tenant, 'backfill:status', 'json');
  return status || { state: 'idle', progress: 0 };
}

/**
 * Update backfill status
 */
export async function updateBackfillStatus(env, updates, tenant = null) {
  const current = await getBackfillStatus(env, tenant);
  const newStatus = {
    ...current,
    ...updates,
    lastUpdated: new Date().toISOString()
  };
  await _kvPut(env, tenant, 'backfill:status', JSON.stringify(newStatus), {
    expirationTtl: CATALOG_TTL
  });
  return newStatus;
}

/**
 * Get source-specific backfill progress
 */
export async function getSourceBackfillProgress(env, source, tenant = null) {
  return await _kvGet(env, tenant, `backfill:${source}`, 'json') || {
    completedChunks: [],
    nextStartDate: null,
    totalChunks: 0,
    errors: []
  };
}

/**
 * Update source-specific backfill progress
 */
export async function updateSourceBackfillProgress(env, source, updates, tenant = null) {
  const current = await getSourceBackfillProgress(env, source, tenant);
  const newProgress = { ...current, ...updates, lastUpdated: new Date().toISOString() };
  await _kvPut(env, tenant, `backfill:${source}`, JSON.stringify(newProgress), {
    expirationTtl: CATALOG_TTL
  });
  return newProgress;
}

// ─── R2 Data Listing ────────────────────────────────────────────────────────

/**
 * List all daily data files for a source from R2
 * @param {Object} r2 - R2 bucket binding
 * @param {string} source - 'gsc' | 'bing' | 'cloudflare'
 * @param {string} type - 'daily' | 'queries' | 'pages' | 'indexing' etc.
 * @returns {Promise<string[]>} Array of YYYY-MM-DD dates that have data
 */
export async function listStoredDates(r2, source, type = 'daily') {
  const prefix = `${source}/${type}/`;
  const dates = [];

  let cursor;
  do {
    const list = await r2.list({ prefix, cursor, limit: 1000 });
    for (const obj of list.objects) {
      // Extract date from key like "gsc/daily/2025-01-15.json"
      const match = obj.key.match(/(\d{4}-\d{2}-\d{2})\.json$/);
      if (match) {dates.push(match[1]);}
    }
    cursor = list.truncated ? list.cursor : null;
  } while (cursor);

  return dates.sort();
}

/**
 * List all rollup files for a source
 */
export async function listRollups(r2, source, granularity = 'weekly') {
  const prefix = `${source}/rollups/${granularity}/`;
  const periods = [];

  let cursor;
  do {
    const list = await r2.list({ prefix, cursor, limit: 1000 });
    for (const obj of list.objects) {
      const match = obj.key.match(/([^/]+)\.json$/);
      if (match) {periods.push(match[1]);}
    }
    cursor = list.truncated ? list.cursor : null;
  } while (cursor);

  return periods.sort();
}

// ─── Data Completeness ──────────────────────────────────────────────────────

/**
 * Calculate data completeness for a source within a date range
 * @returns {{ completeness: number, missingDates: string[], totalExpected: number }}
 */
export async function checkCompleteness(env, r2, source, startDate, endDate) {
  const storedDates = new Set(await listStoredDates(r2, source));
  const expectedDates = generateDateRange(startDate, endDate);
  const lagDays = SOURCE_LIMITS[source]?.dataLagDays || 0;

  // Remove dates that are within the data lag window
  const today = new Date();
  const cutoff = new Date(today);
  cutoff.setDate(cutoff.getDate() - lagDays);
  const cutoffStr = cutoff.toISOString().split('T')[0];

  const applicableDates = expectedDates.filter(d => d <= cutoffStr);
  const missingDates = applicableDates.filter(d => !storedDates.has(d));

  return {
    completeness: applicableDates.length > 0
      ? ((applicableDates.length - missingDates.length) / applicableDates.length) * 100
      : 100,
    missingDates,
    totalExpected: applicableDates.length,
    totalStored: applicableDates.length - missingDates.length
  };
}

/**
 * Determine what date range needs to be fetched for a source
 * Returns { mode: 'backfill'|'delta'|'none', startDate, endDate, reason }
 */
export async function determineExtractionRange(env, source, tenant = null) {
  const catalog = await getCatalog(env, source, tenant);
  const limits = SOURCE_LIMITS[source];

  if (!limits) {return { mode: 'none', reason: `Unknown source: ${source}` };}

  const today = new Date();
  const lagDate = new Date(today);
  lagDate.setDate(lagDate.getDate() - limits.dataLagDays);
  const endDate = lagDate.toISOString().split('T')[0];

  // Maximum lookback
  const maxStart = new Date(today);
  maxStart.setDate(maxStart.getDate() - limits.maxHistoryDays);
  const maxStartDate = maxStart.toISOString().split('T')[0];

  if (!catalog || !catalog.latest) {
    // No data at all — full backfill
    return {
      mode: 'backfill',
      startDate: maxStartDate,
      endDate,
      reason: 'No existing data — full historical backfill'
    };
  }

  // We have data — check if we need delta or have gaps
  const lastDate = catalog.latest;
  const nextDay = addDays(lastDate, 1);

  if (nextDay > endDate) {
    return { mode: 'none', reason: 'Data is up to date' };
  }

  // Check for gaps that need filling
  const gaps = catalog.gaps || [];
  if (gaps.length > 0) {
    return {
      mode: 'backfill',
      startDate: gaps[0].start,
      endDate: gaps[gaps.length - 1].end,
      gaps,
      reason: `${gaps.length} gap(s) in historical data`
    };
  }

  // Normal delta — fetch from day after last data to lag-adjusted today
  return {
    mode: 'delta',
    startDate: nextDay,
    endDate,
    dayCount: daysBetween(nextDay, endDate),
    reason: `Incremental: ${nextDay} → ${endDate}`
  };
}

// ─── Catalog Rebuild (from R2 scan) ─────────────────────────────────────────

/**
 * Rebuild catalog from actual R2 data (disaster recovery or initial setup)
 */
export async function rebuildCatalog(env, r2, source, tenant = null) {
  console.log(`[Catalog] Rebuilding catalog for ${source} from R2...`);

  const dates = await listStoredDates(r2, source);
  if (dates.length === 0) {
    console.log(`[Catalog] No data found for ${source}`);
    return null;
  }

  const catalog = await updateCatalog(env, source, dates, tenant);
  console.log(`[Catalog] ✓ ${source}: ${dates.length} days (${catalog.earliest} → ${catalog.latest}), ${catalog.gaps.length} gaps`);
  return catalog;
}

/**
 * Rebuild all catalogs from R2
 */
export async function rebuildAllCatalogs(env, r2, tenant = null) {
  const results = {};
  for (const source of SOURCES) {
    results[source] = await rebuildCatalog(env, r2, source, tenant);
  }
  return results;
}

// ─── Summary / Status ───────────────────────────────────────────────────────

/**
 * Get a complete data status summary for all sources
 */
export async function getDataStatus(env, tenant = null) {
  const [catalogs, lastExtractions, backfillStatus] = await Promise.all([
    getAllCatalogs(env, tenant),
    getAllLastExtractions(env, tenant),
    getBackfillStatus(env, tenant)
  ]);

  return {
    sources: Object.fromEntries(
      SOURCES.map(s => [s, {
        catalog: catalogs[s],
        lastExtraction: lastExtractions[s],
        maxHistoryDays: SOURCE_LIMITS[s].maxHistoryDays
      }])
    ),
    backfill: backfillStatus,
    generatedAt: new Date().toISOString()
  };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Detect gaps in a sorted array of dates
 * @param {string[]} sortedDates - YYYY-MM-DD format, sorted ascending
 * @returns {Array<{start: string, end: string, days: number}>}
 */
function detectGaps(sortedDates) {
  if (sortedDates.length < 2) {return [];}

  const gaps = [];
  for (let i = 1; i < sortedDates.length; i++) {
    const prev = new Date(sortedDates[i - 1]);
    const curr = new Date(sortedDates[i]);
    const diffDays = Math.round((curr - prev) / TTL_MS.ONE_DAY);

    if (diffDays > 1) {
      const gapStart = addDays(sortedDates[i - 1], 1);
      const gapEnd = addDays(sortedDates[i], -1);
      gaps.push({
        start: gapStart,
        end: gapEnd,
        days: diffDays - 1
      });
    }
  }
  return gaps;
}

/**
 * Generate all dates between start and end (inclusive)
 */
function generateDateRange(startDate, endDate) {
  const dates = [];
  const current = new Date(startDate);
  const end = new Date(endDate);

  while (current <= end) {
    dates.push(current.toISOString().split('T')[0]);
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

/**
 * Add days to a date string, return YYYY-MM-DD
 */
function addDays(dateStr, days) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

/**
 * Count days between two YYYY-MM-DD dates
 */
function daysBetween(startStr, endStr) {
  const start = new Date(startStr);
  const end = new Date(endStr);
  return Math.round((end - start) / TTL_MS.ONE_DAY) + 1;
}

// ─── Exports ────────────────────────────────────────────────────────────────

export { SOURCES, SOURCE_LIMITS, generateDateRange, addDays, daysBetween, detectGaps };
