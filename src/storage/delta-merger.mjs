/**
 * Delta Merger
 * 
 * Loads historical data from R2 and merges with newly extracted delta data
 * to produce a complete dataset for the analysis window.
 * 
 * For the daily cron pipeline:
 *   1. Fetch the last N days of daily data from R2
 *   2. Merge with the new delta extraction (1-2 days of fresh data)
 *   3. Return a unified dataset shaped like a full extraction result
 *   4. Pass to consolidator as if it were a full extraction
 */

import { listStoredDates, getCatalog, addDays } from './data-catalog.mjs';
import { TTL_MS } from '../config/ttl.mjs';

// ─── Main Entry Point ───────────────────────────────────────────────────────

/**
 * Load historical data from R2 and merge with fresh delta extraction results.
 * Returns data in the same shape as extractData() so the consolidator can consume it.
 * 
 * @param {Object} env - Worker environment
 * @param {Object} deltaResults - Fresh extraction results { gsc, bing, cloudflare }
 * @param {Object} options - { windowDays: number (default 28) }
 * @returns {Promise<Object>} Merged extraction results
 */
export async function mergeWithHistory(env, deltaResults, options = {}) {
  if (!env.R2_ANALYTICS) {
    console.warn('[DeltaMerger] No R2 bucket available, using delta-only data');
    return deltaResults;
  }

  // Determine merge window from catalog (full available history) instead of fixed days.
  // This ensures ALL accumulated R2 data is included in the merge.
  const today = new Date();
  const endDate = today.toISOString().split('T')[0];
  let startDate;

  try {
    const gscCatalog = await getCatalog(env, 'gsc');
    if (gscCatalog?.earliest) {
      startDate = gscCatalog.earliest;
    }
  } catch { /* catalog unavailable */ }

  if (!startDate) {
    // Fallback: use the extraction's own period, or 90 days
    const gscPeriod = deltaResults.gsc?.period;
    startDate = gscPeriod?.startDate
      || new Date(today.getTime() - TTL_MS.NINETY_DAYS).toISOString().split('T')[0];
  }

  console.log(`[DeltaMerger] Merging with full R2 history (${startDate} → ${endDate})`);

  const merged = { ...deltaResults };

  try {
    // Merge GSC data
    if (deltaResults.gsc && !deltaResults.gsc.error) {
      merged.gsc = await mergeGSCData(env.R2_ANALYTICS, deltaResults.gsc, startDate, endDate);
    }

    // Merge Bing data
    if (deltaResults.bing && !deltaResults.bing.error) {
      merged.bing = await mergeBingData(env.R2_ANALYTICS, deltaResults.bing, startDate, endDate);
    }

    // Merge Cloudflare data
    if (deltaResults.cloudflare && !deltaResults.cloudflare.error) {
      merged.cloudflare = await mergeCFData(env.R2_ANALYTICS, deltaResults.cloudflare, startDate, endDate);
    }

    console.log('[DeltaMerger] ✓ Merge complete');
  } catch (error) {
    console.error('[DeltaMerger] Merge failed, using delta-only data:', error.message);
    return deltaResults;
  }

  return merged;
}

// ─── GSC Merge ──────────────────────────────────────────────────────────────

async function mergeGSCData(r2, freshData, startDate, endDate) {
  // Load historical daily totals from R2
  const historicalDays = await loadDailyFiles(r2, 'gsc', startDate, endDate);

  // Merge daily totals: historical + fresh
  const dailyTotalsMap = new Map();

  // Add historical data
  for (const day of historicalDays) {
    if (day.date) {
      dailyTotalsMap.set(day.date, {
        date: day.date,
        clicks: day.clicks || 0,
        impressions: day.impressions || 0,
        ctr: day.ctr || 0,
        position: day.position || 0
      });
    }
  }

  // Overlay fresh data (overwrites historical for same dates — fresh is newer)
  if (freshData.dailyTotals) {
    for (const day of freshData.dailyTotals) {
      if (day.date) {
        dailyTotalsMap.set(day.date, {
          date: day.date,
          clicks: day.clicks || 0,
          impressions: day.impressions || 0,
          ctr: day.ctr || 0,
          position: day.position || 0
        });
      }
    }
  }

  // Load historical query data and merge
  const historicalQueries = await loadLatestQueryData(r2, 'gsc', startDate, endDate);
  const mergedQueries = mergeQueryArrays(historicalQueries, freshData.queries || []);

  // Load historical page data and merge
  const historicalPages = await loadLatestPageData(r2, 'gsc', startDate, endDate);
  const mergedPages = mergePageArrays(historicalPages, freshData.pages || []);

  // Build the merged result in the same shape as extractGoogleSearchConsole() returns
  const sortedDays = [...dailyTotalsMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  return {
    ...freshData,
    queries: mergedQueries,
    pages: mergedPages,
    dailyTotals: sortedDays,
    period: {
      startDate: sortedDays.length > 0 ? sortedDays[0].date : startDate,
      endDate: sortedDays.length > 0 ? sortedDays[sortedDays.length - 1].date : endDate
    },
    mergedFromHistory: true,
    historicalDays: historicalDays.length,
    freshDays: (freshData.dailyTotals || []).length
  };
}

// ─── Bing Merge ─────────────────────────────────────────────────────────────

async function mergeBingData(r2, freshData, startDate, endDate) {
  const historicalDays = await loadDailyFiles(r2, 'bing', startDate, endDate);

  // Bing data is snapshot-based — use the latest snapshot's queries/pages
  // but merge date-series from history
  const dateSeriesMap = new Map();

  for (const dayFile of historicalDays) {
    if (dayFile.dateSeries) {
      for (const ds of dayFile.dateSeries) {
        if (ds.date) {dateSeriesMap.set(ds.date, ds);}
      }
    }
  }

  // Overlay fresh date series
  if (freshData.dateSeries) {
    for (const ds of freshData.dateSeries) {
      if (ds.date) {dateSeriesMap.set(ds.date, ds);}
    }
  }

  return {
    ...freshData,
    dateSeries: [...dateSeriesMap.values()].sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    mergedFromHistory: true
  };
}

// ─── Cloudflare Merge ───────────────────────────────────────────────────────

async function mergeCFData(r2, freshData, startDate, endDate) {
  const historicalDays = await loadDailyFiles(r2, 'cloudflare', startDate, endDate);

  // Merge daily traffic from history
  const dailyMap = new Map();

  for (const dayFile of historicalDays) {
    if (dayFile.dailyTraffic) {
      for (const dt of dayFile.dailyTraffic) {
        if (dt.date) {dailyMap.set(dt.date, dt);}
      }
    }
  }

  // Overlay fresh daily traffic
  if (freshData.dailyTraffic) {
    for (const dt of freshData.dailyTraffic) {
      if (dt.date) {dailyMap.set(dt.date, dt);}
    }
  }

  return {
    ...freshData,
    dailyTraffic: [...dailyMap.values()].sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    mergedFromHistory: true
  };
}

// ─── R2 Loading Helpers ─────────────────────────────────────────────────────

/**
 * Load all daily files for a source within a date range
 */
async function loadDailyFiles(r2, source, startDate, endDate) {
  const files = [];
  const dates = generateDateList(startDate, endDate);

  // Batch load — fetch up to 10 in parallel to respect Worker limits
  const batchSize = 10;
  for (let i = 0; i < dates.length; i += batchSize) {
    const batch = dates.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(date => loadR2JSON(r2, `${source}/daily/${date}.json`))
    );

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        files.push(result.value);
      }
    }
  }

  return files;
}

/**
 * Load the latest query data from R2 (aggregated from stored query files)
 */
async function loadLatestQueryData(r2, source, startDate, endDate) {
  // Try loading the most recent query file within the window
  const dates = generateDateList(startDate, endDate).reverse(); // newest first

  for (const date of dates) {
    const data = await loadR2JSON(r2, `${source}/queries/${date}.json`);
    if (data?.queries && data.queries.length > 0) {
      return data.queries;
    }
  }
  return [];
}

/**
 * Load the latest page data from R2
 */
async function loadLatestPageData(r2, source, startDate, endDate) {
  const dates = generateDateList(startDate, endDate).reverse();

  for (const date of dates) {
    const data = await loadR2JSON(r2, `${source}/pages/${date}.json`);
    if (data?.pages && data.pages.length > 0) {
      return data.pages;
    }
  }
  return [];
}

/**
 * Load and parse a JSON file from R2
 */
async function loadR2JSON(r2, key) {
  try {
    const obj = await r2.get(key);
    if (!obj) {return null;}
    return await obj.json();
  } catch {
    return null;
  }
}

// ─── Array Merge Helpers ────────────────────────────────────────────────────

/**
 * Merge two query arrays — keep the entry with MORE data for each key.
 * When fresh extraction covers the full platform window, fresh naturally wins
 * (higher impressions from wider range). When fresh is just a 1-day delta,
 * historical wins (preserving multi-month aggregates).
 */
function mergeQueryArrays(historical, fresh) {
  const map = new Map();

  for (const q of historical) {
    const key = q.query || q.keyword;
    if (key) {map.set(key, q);}
  }

  for (const q of fresh) {
    const key = q.query || q.keyword;
    if (!key) {continue;}
    const existing = map.get(key);
    // Keep whichever entry has more impressions (proxy for wider date range)
    if (!existing || (q.impressions || 0) >= (existing.impressions || 0)) {
      map.set(key, q);
    }
  }

  return [...map.values()].sort((a, b) => (b.impressions || 0) - (a.impressions || 0));
}

/**
 * Merge two page arrays — keep the entry with more data for each key.
 */
function mergePageArrays(historical, fresh) {
  const map = new Map();

  for (const p of historical) {
    if (p.page) {map.set(p.page, p);}
  }

  for (const p of fresh) {
    if (!p.page) {continue;}
    const existing = map.get(p.page);
    if (!existing || (p.impressions || 0) >= (existing.impressions || 0)) {
      map.set(p.page, p);
    }
  }

  return [...map.values()].sort((a, b) => (b.impressions || 0) - (a.impressions || 0));
}

// ─── Load Historical Window ─────────────────────────────────────────────────

/**
 * Load a complete historical window from R2 for the consolidator.
 * Used when no new extraction is needed (data is up to date).
 * 
 * @param {Object} env
 * @param {number} windowDays
 * @returns {Promise<Object>} Same shape as extractData() results
 */
export async function loadHistoricalWindow(env, windowDays = 90) {
  if (!env.R2_ANALYTICS) {return null;}

  const today = new Date();
  const windowStart = new Date(today);
  windowStart.setDate(windowStart.getDate() - windowDays);
  const startDate = windowStart.toISOString().split('T')[0];
  const endDate = today.toISOString().split('T')[0];

  console.log(`[DeltaMerger] Loading historical window: ${startDate} → ${endDate}`);

  const [gscDays, bingDays, cfDays] = await Promise.all([
    loadDailyFiles(env.R2_ANALYTICS, 'gsc', startDate, endDate),
    loadDailyFiles(env.R2_ANALYTICS, 'bing', startDate, endDate),
    loadDailyFiles(env.R2_ANALYTICS, 'cloudflare', startDate, endDate)
  ]);

  // Reconstruct extraction-shaped results from historical files
  const gsc = gscDays.length > 0 ? reconstructGSCFromHistory(gscDays, startDate, endDate) : null;
  const bing = bingDays.length > 0 ? reconstructBingFromHistory(bingDays) : null;
  const cloudflare = cfDays.length > 0 ? reconstructCFFromHistory(cfDays) : null;

  return { gsc, bing, cloudflare };
}

/**
 * Reconstruct a GSC-shaped result from daily R2 files
 */
function reconstructGSCFromHistory(dailyFiles, startDate, endDate) {
  const dailyTotals = dailyFiles
    .filter(d => d.date)
    .map(d => ({
      date: d.date,
      clicks: d.clicks || 0,
      impressions: d.impressions || 0,
      ctr: d.ctr || 0,
      position: d.position || 0
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const totalClicks = dailyTotals.reduce((s, d) => s + d.clicks, 0);
  const totalImpressions = dailyTotals.reduce((s, d) => s + d.impressions, 0);

  return {
    timestamp: new Date().toISOString(),
    date: new Date().toISOString().split('T')[0],
    period: { startDate, endDate },
    queries: [], // Would need to load from queries/ files
    pages: [],   // Would need to load from pages/ files
    dailyTotals,
    queryPageMap: [],
    queryCountryMap: [],
    queryDeviceMap: [],
    queryDateSeries: [],
    pageCountryMap: [],
    pageDeviceMap: [],
    pageDateSeries: [],
    searchAppearance: [],
    errors: [],
    fromHistory: true,
    summary: { totalClicks, totalImpressions }
  };
}

function reconstructBingFromHistory(dailyFiles) {
  // Use the most recent file's data
  const latest = dailyFiles[dailyFiles.length - 1] || {};
  return {
    ...latest,
    fromHistory: true
  };
}

function reconstructCFFromHistory(dailyFiles) {
  const latest = dailyFiles[dailyFiles.length - 1] || {};
  return {
    ...latest,
    fromHistory: true
  };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function generateDateList(startDate, endDate) {
  const dates = [];
  const current = new Date(startDate);
  const end = new Date(endDate);

  while (current <= end) {
    dates.push(current.toISOString().split('T')[0]);
    current.setDate(current.getDate() + 1);
  }
  return dates;
}
