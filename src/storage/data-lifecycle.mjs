/**
 * Data Lifecycle Manager
 * 
 * Manages tiered data retention through rollups, compression, and purging:
 * 
 *   Tier 1 — Hot (0-90 days):   Full granular daily data
 *   Tier 2 — Warm (91-365 days): Weekly rollups (top 200 queries, 100 pages)
 *   Tier 3 — Cold (366d-3yr):    Monthly rollups (top 100 queries, 50 pages)
 *   Tier 4 — Archive (3yr+):     Yearly summaries (key metrics only)
 * 
 * Rollup process:
 *   1. Read N daily files → compute aggregated rollup
 *   2. Store rollup to R2 (rollups/weekly/ or rollups/monthly/)
 *   3. After rollup confirmed, delete individual daily files
 *   4. Track lifecycle actions in KV for audit trail
 */

import { listStoredDates, listRollups } from './data-catalog.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';

// ─── Configuration ──────────────────────────────────────────────────────────

const LIFECYCLE_CONFIG = {
  hotDays: 90,               // Keep full granular data for 90 days
  warmDays: 365,             // Weekly rollups for up to 1 year
  coldDays: 1095,            // Monthly rollups for up to 3 years
  archiveDays: Infinity,     // Yearly rollups kept indefinitely

  weeklyTopQueries: 200,     // Queries preserved in weekly rollup
  weeklyTopPages: 100,       // Pages preserved in weekly rollup
  monthlyTopQueries: 100,    // Queries preserved in monthly rollup
  monthlyTopPages: 50,       // Pages preserved in monthly rollup
  yearlyTopQueries: 50,      // Queries preserved in yearly rollup
  yearlyTopPages: 25         // Pages preserved in yearly rollup
};

const SOURCES = ['gsc', 'bing', 'cloudflare'];

// ─── Main Entry Point ───────────────────────────────────────────────────────

/**
 * Run the complete lifecycle management process.
 * Call this from a weekly/monthly cron trigger.
 * 
 * @param {Object} env - Worker environment
 * @param {Object} options - { dryRun?: boolean, force?: boolean }
 * @returns {Promise<Object>} Lifecycle execution report
 */
export async function runLifecycle(env, options = {}) {
  const { dryRun = false, force = false } = options;
  const r2 = env.R2_ANALYTICS;

  if (!r2) {
    return { error: 'No R2 bucket available', skipped: true };
  }

  console.log(`[Lifecycle] Starting${dryRun ? ' (DRY RUN)' : ''}...`);

  const report = {
    timestamp: new Date().toISOString(),
    dryRun,
    weeklyRollups: { created: 0, errors: 0 },
    monthlyRollups: { created: 0, errors: 0 },
    yearlyRollups: { created: 0, errors: 0 },
    purged: { files: 0, bytes: 0 },
    errors: []
  };

  const today = new Date();

  for (const source of SOURCES) {
    try {
      // 1. Create weekly rollups for data older than 90 days
      const weeklyResult = await createWeeklyRollups(r2, source, today, dryRun);
      report.weeklyRollups.created += weeklyResult.created;
      report.weeklyRollups.errors += weeklyResult.errors;

      // 2. Create monthly rollups for data older than 365 days
      const monthlyResult = await createMonthlyRollups(r2, source, today, dryRun);
      report.monthlyRollups.created += monthlyResult.created;
      report.monthlyRollups.errors += monthlyResult.errors;

      // 3. Create yearly rollups for data older than 3 years
      const yearlyResult = await createYearlyRollups(r2, source, today, dryRun);
      report.yearlyRollups.created += yearlyResult.created;
      report.yearlyRollups.errors += yearlyResult.errors;

      // 4. Purge granular data that has been rolled up
      if (!dryRun) {
        const purgeResult = await purgeRolledUpData(r2, source, today);
        report.purged.files += purgeResult.files;
      }

    } catch (error) {
      console.error(`[Lifecycle] Error processing ${source}:`, error.message);
      report.errors.push({ source, error: error.message });
    }
  }

  // Store lifecycle report
  if (!dryRun) {
    try {
      await env.KV_ANALYTICS.put('lifecycle:last-run', JSON.stringify(report), {
        expirationTtl: TTL.COUPON_USAGE
      });
    } catch { /* non-critical */ }
  }

  console.log(`[Lifecycle] ✓ Complete — ${report.weeklyRollups.created} weekly, ${report.monthlyRollups.created} monthly, ${report.yearlyRollups.created} yearly rollups. ${report.purged.files} files purged.`);

  return report;
}

// ─── Weekly Rollups ─────────────────────────────────────────────────────────

/**
 * Create weekly rollups from daily files older than 90 days
 */
async function createWeeklyRollups(r2, source, today, dryRun) {
  const result = { created: 0, errors: 0 };

  // Find daily files eligible for weekly rollup (older than hotDays)
  const cutoffDate = new Date(today);
  cutoffDate.setDate(cutoffDate.getDate() - LIFECYCLE_CONFIG.hotDays);
  const cutoffStr = cutoffDate.toISOString().split('T')[0];

  const allDates = await listStoredDates(r2, source);
  const eligibleDates = allDates.filter(d => d < cutoffStr);

  if (eligibleDates.length === 0) {return result;}

  // Group eligible dates by ISO week
  const weekGroups = groupByWeek(eligibleDates);

  // Check which weeks already have rollups
  const existingRollups = new Set(await listRollups(r2, source, 'weekly'));

  for (const [weekKey, dates] of Object.entries(weekGroups)) {
    if (existingRollups.has(weekKey)) {continue;} // Already rolled up

    // Need at least 5 days of a week to create a rollup (allows for gaps)
    if (dates.length < 5) {continue;}

    try {
      if (!dryRun) {
        const dailyData = await loadDailyFiles(r2, source, dates);

        // For GSC, also load query and page files to preserve in rollup
        let queryFiles = [], pageFiles = [];
        if (source === 'gsc') {
          [queryFiles, pageFiles] = await Promise.all([
            loadDimensionFiles(r2, 'gsc/queries', dates),
            loadDimensionFiles(r2, 'gsc/pages', dates),
          ]);
        }

        const rollup = computeWeeklyRollup(source, weekKey, dates, dailyData, { queryFiles, pageFiles });

        await r2.put(
          `${source}/rollups/weekly/${weekKey}.json`,
          JSON.stringify(rollup),
          { httpMetadata: { contentType: 'application/json' } }
        );
      }

      result.created++;
      console.log(`[Lifecycle] ${dryRun ? 'Would create' : 'Created'} weekly rollup: ${source}/${weekKey}`);
    } catch (error) {
      console.error(`[Lifecycle] Failed to create weekly rollup ${source}/${weekKey}:`, error.message);
      result.errors++;
    }
  }

  return result;
}

// ─── Monthly Rollups ────────────────────────────────────────────────────────

/**
 * Create monthly rollups from weekly rollups older than 365 days
 */
async function createMonthlyRollups(r2, source, today, dryRun) {
  const result = { created: 0, errors: 0 };

  const cutoffDate = new Date(today);
  cutoffDate.setDate(cutoffDate.getDate() - LIFECYCLE_CONFIG.warmDays);
  const cutoffStr = cutoffDate.toISOString().split('T')[0];

  // Get weekly rollups eligible for monthly aggregation
  const weeklyRollups = await listRollups(r2, source, 'weekly');

  // Group by month (YYYY-MM)
  const monthGroups = {};
  for (const weekKey of weeklyRollups) {
    // weekKey format: YYYY-Www — extract the approximate month
    const yearWeek = parseISOWeek(weekKey);
    if (!yearWeek) {continue;}

    const monthKey = yearWeek.toISOString().split('T')[0].slice(0, 7); // YYYY-MM
    if (monthKey >= cutoffStr.slice(0, 7)) {continue;} // Not old enough

    if (!monthGroups[monthKey]) {monthGroups[monthKey] = [];}
    monthGroups[monthKey].push(weekKey);
  }

  // Check which months already have rollups
  const existingMonthly = new Set(await listRollups(r2, source, 'monthly'));

  for (const [monthKey, weekKeys] of Object.entries(monthGroups)) {
    if (existingMonthly.has(monthKey)) {continue;}
    if (weekKeys.length < 3) {continue;} // Need at least 3 weeks of data

    try {
      if (!dryRun) {
        const weeklyData = [];
        for (const wk of weekKeys) {
          const data = await loadR2JSON(r2, `${source}/rollups/weekly/${wk}.json`);
          if (data) {weeklyData.push(data);}
        }

        const rollup = computeMonthlyRollup(source, monthKey, weeklyData);

        await r2.put(
          `${source}/rollups/monthly/${monthKey}.json`,
          JSON.stringify(rollup),
          { httpMetadata: { contentType: 'application/json' } }
        );
      }

      result.created++;
      console.log(`[Lifecycle] ${dryRun ? 'Would create' : 'Created'} monthly rollup: ${source}/${monthKey}`);
    } catch (error) {
      console.error(`[Lifecycle] Failed to create monthly rollup ${source}/${monthKey}:`, error.message);
      result.errors++;
    }
  }

  return result;
}

// ─── Yearly Rollups ─────────────────────────────────────────────────────────

async function createYearlyRollups(r2, source, today, dryRun) {
  const result = { created: 0, errors: 0 };

  const cutoffYear = today.getFullYear() - 3;
  const monthlyRollups = await listRollups(r2, source, 'monthly');

  // Group by year
  const yearGroups = {};
  for (const monthKey of monthlyRollups) {
    const year = monthKey.slice(0, 4);
    if (parseInt(year) > cutoffYear) {continue;}

    if (!yearGroups[year]) {yearGroups[year] = [];}
    yearGroups[year].push(monthKey);
  }

  const existingYearly = new Set(await listRollups(r2, source, 'yearly'));

  for (const [year, monthKeys] of Object.entries(yearGroups)) {
    if (existingYearly.has(year)) {continue;}
    if (monthKeys.length < 10) {continue;} // Need at least 10 months

    try {
      if (!dryRun) {
        const monthlyData = [];
        for (const mk of monthKeys) {
          const data = await loadR2JSON(r2, `${source}/rollups/monthly/${mk}.json`);
          if (data) {monthlyData.push(data);}
        }

        const rollup = computeYearlyRollup(source, year, monthlyData);

        await r2.put(
          `${source}/rollups/yearly/${year}.json`,
          JSON.stringify(rollup),
          { httpMetadata: { contentType: 'application/json' } }
        );
      }

      result.created++;
    } catch (error) {
      result.errors++;
    }
  }

  return result;
}

// ─── Purge Rolled-Up Granular Data ──────────────────────────────────────────

/**
 * Delete daily files that have been successfully rolled up into weekly rollups
 */
async function purgeRolledUpData(r2, source, today) {
  const result = { files: 0 };

  const cutoffDate = new Date(today);
  cutoffDate.setDate(cutoffDate.getDate() - LIFECYCLE_CONFIG.hotDays);
  const cutoffStr = cutoffDate.toISOString().split('T')[0];

  // Get all daily dates and existing weekly rollups
  const dailyDates = await listStoredDates(r2, source);
  const weeklyRollups = new Set(await listRollups(r2, source, 'weekly'));

  for (const date of dailyDates) {
    if (date >= cutoffStr) {continue;} // Still in hot tier

    // Check if this date's week has been rolled up
    const weekKey = getISOWeekKey(date);
    if (!weeklyRollups.has(weekKey)) {continue;} // Not yet rolled up — keep

    // Safe to delete the granular daily file (and associated query/page files)
    try {
      await r2.delete(`${source}/daily/${date}.json`);
      result.files++;
      // Also purge per-day query/page files that were preserved in the rollup
      if (source === 'gsc') {
        await Promise.allSettled([
          r2.delete(`gsc/queries/${date}.json`),
          r2.delete(`gsc/pages/${date}.json`),
          r2.delete(`gsc/query-page/${date}.json`),
          r2.delete(`gsc/query-country/${date}.json`),
          r2.delete(`gsc/query-device/${date}.json`),
          r2.delete(`gsc/page-country/${date}.json`),
          r2.delete(`gsc/page-device/${date}.json`),
          r2.delete(`gsc/search-appearance/${date}.json`),
        ]);
      }
    } catch { /* skip failures */ }
  }

  // Also purge weekly rollups that have been monthly-rolled
  const monthlyRollups = new Set(await listRollups(r2, source, 'monthly'));
  const warmCutoff = new Date(today);
  warmCutoff.setDate(warmCutoff.getDate() - LIFECYCLE_CONFIG.warmDays);

  for (const weekKey of weeklyRollups) {
    const weekDate = parseISOWeek(weekKey);
    if (!weekDate || weekDate > warmCutoff) {continue;}

    const monthKey = weekDate.toISOString().split('T')[0].slice(0, 7);
    if (!monthlyRollups.has(monthKey)) {continue;}

    try {
      await r2.delete(`${source}/rollups/weekly/${weekKey}.json`);
      result.files++;
    } catch { /* skip failures */ }
  }

  if (result.files > 0) {
    console.log(`[Lifecycle] Purged ${result.files} files for ${source}`);
  }

  return result;
}

// ─── Rollup Computation ────────────────────────────────────────────────────

function computeWeeklyRollup(source, weekKey, dates, dailyData, { queryFiles = [], pageFiles = [] } = {}) {
  const rollup = {
    type: 'weekly',
    period: weekKey,
    source,
    dates,
    daysIncluded: dailyData.length,
    createdAt: new Date().toISOString()
  };

  if (source === 'gsc') {
    rollup.metrics = aggregateGSCMetrics(dailyData, LIFECYCLE_CONFIG.weeklyTopQueries, LIFECYCLE_CONFIG.weeklyTopPages, { queryFiles, pageFiles });
  } else if (source === 'bing') {
    rollup.metrics = aggregateBingMetrics(dailyData, LIFECYCLE_CONFIG.weeklyTopQueries);
  } else if (source === 'cloudflare') {
    rollup.metrics = aggregateCFMetrics(dailyData);
  }

  return rollup;
}

function computeMonthlyRollup(source, monthKey, weeklyData) {
  const rollup = {
    type: 'monthly',
    period: monthKey,
    source,
    weeksIncluded: weeklyData.length,
    createdAt: new Date().toISOString()
  };

  // Aggregate from weekly rollup metrics
  const allMetrics = weeklyData.map(w => w.metrics).filter(Boolean);

  if (source === 'gsc') {
    rollup.metrics = mergeGSCRollupMetrics(allMetrics, LIFECYCLE_CONFIG.monthlyTopQueries, LIFECYCLE_CONFIG.monthlyTopPages);
  } else if (source === 'bing') {
    rollup.metrics = mergeBingRollupMetrics(allMetrics, LIFECYCLE_CONFIG.monthlyTopQueries);
  } else if (source === 'cloudflare') {
    rollup.metrics = mergeCFRollupMetrics(allMetrics);
  }

  return rollup;
}

function computeYearlyRollup(source, year, monthlyData) {
  const rollup = {
    type: 'yearly',
    period: year,
    source,
    monthsIncluded: monthlyData.length,
    createdAt: new Date().toISOString()
  };

  const allMetrics = monthlyData.map(m => m.metrics).filter(Boolean);

  if (source === 'gsc') {
    rollup.metrics = mergeGSCRollupMetrics(allMetrics, LIFECYCLE_CONFIG.yearlyTopQueries, LIFECYCLE_CONFIG.yearlyTopPages);
  } else if (source === 'bing') {
    rollup.metrics = mergeBingRollupMetrics(allMetrics, LIFECYCLE_CONFIG.yearlyTopQueries);
  } else if (source === 'cloudflare') {
    rollup.metrics = mergeCFRollupMetrics(allMetrics);
  }

  return rollup;
}

// ─── GSC Aggregation ────────────────────────────────────────────────────────

function aggregateGSCMetrics(dailyData, topQueryLimit, topPageLimit, { queryFiles = [], pageFiles = [] } = {}) {
  let totalClicks = 0, totalImpressions = 0;
  let dayCount = 0;

  for (const day of dailyData) {
    totalClicks += day.clicks || day.totalClicks || 0;
    totalImpressions += day.impressions || day.totalImpressions || 0;
    dayCount++;
  }

  // ── Merge queries from per-day query files ──
  // Each query file contains { queries: [{ query, clicks, impressions, ctr, position }] }
  const queryMap = new Map();
  for (const qFile of queryFiles) {
    const entries = qFile.queries || qFile.data || [];
    for (const q of entries) {
      const key = q.query || q.keyword;
      if (!key) {continue;}
      const existing = queryMap.get(key) || { query: key, clicks: 0, impressions: 0, posWeightedSum: 0 };
      existing.clicks += q.clicks || 0;
      existing.impressions += q.impressions || 0;
      existing.posWeightedSum += (q.position || 0) * (q.impressions || 1);
      queryMap.set(key, existing);
    }
  }
  const topQueries = [...queryMap.values()]
    .map(q => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.impressions > 0 ? q.clicks / q.impressions : 0,
      position: q.impressions > 0 ? q.posWeightedSum / q.impressions : 0,
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, topQueryLimit);

  // ── Merge pages from per-day page files ──
  // Each page file contains { pages: [{ page, clicks, impressions, ctr, position }] }
  const pageMap = new Map();
  for (const pFile of pageFiles) {
    const entries = pFile.pages || pFile.data || [];
    for (const p of entries) {
      const key = p.page || p.url;
      if (!key) {continue;}
      const existing = pageMap.get(key) || { page: key, clicks: 0, impressions: 0, posWeightedSum: 0 };
      existing.clicks += p.clicks || 0;
      existing.impressions += p.impressions || 0;
      existing.posWeightedSum += (p.position || 0) * (p.impressions || 1);
      pageMap.set(key, existing);
    }
  }
  const topPages = [...pageMap.values()]
    .map(p => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: p.impressions > 0 ? p.clicks / p.impressions : 0,
      position: p.impressions > 0 ? p.posWeightedSum / p.impressions : 0,
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, topPageLimit);

  return {
    totalClicks,
    totalImpressions,
    avgCTR: totalImpressions > 0 ? totalClicks / totalImpressions : 0,
    avgPosition: totalImpressions > 0
      ? dailyData.reduce((sum, day) => sum + (day.position || day.avgPosition || 0) * (day.impressions || day.totalImpressions || 1), 0) / totalImpressions
      : 0,
    daysWithData: dayCount,
    topQueries,
    topPages,
  };
}

function mergeGSCRollupMetrics(metrics, topQueryLimit, topPageLimit) {
  let totalClicks = 0, totalImpressions = 0;
  let posWeightedSum = 0;

  for (const m of metrics) {
    totalClicks += m.totalClicks || 0;
    totalImpressions += m.totalImpressions || 0;
    posWeightedSum += (m.avgPosition || 0) * (m.totalImpressions || 1);
  }

  // Merge top queries across periods
  const queryMap = new Map();
  for (const m of metrics) {
    for (const q of (m.topQueries || [])) {
      const key = q.query || q.keyword;
      if (!key) {continue;}
      const existing = queryMap.get(key) || { query: key, clicks: 0, impressions: 0, posWeightedSum: 0 };
      existing.clicks += q.clicks || 0;
      existing.impressions += q.impressions || 0;
      existing.posWeightedSum += (q.position || 0) * (q.impressions || 1);
      queryMap.set(key, existing);
    }
  }

  const topQueries = [...queryMap.values()]
    .map(q => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.impressions > 0 ? q.clicks / q.impressions : 0,
      position: q.impressions > 0 ? q.posWeightedSum / q.impressions : 0,
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, topQueryLimit);

  // Merge top pages across periods (fix: previously dropped from monthly/yearly rollups)
  const pageMap = new Map();
  for (const m of metrics) {
    for (const p of (m.topPages || [])) {
      const key = p.page || p.url;
      if (!key) {continue;}
      const existing = pageMap.get(key) || { page: key, clicks: 0, impressions: 0, posWeightedSum: 0 };
      existing.clicks += p.clicks || 0;
      existing.impressions += p.impressions || 0;
      existing.posWeightedSum += (p.position || 0) * (p.impressions || 1);
      pageMap.set(key, existing);
    }
  }

  const topPages = [...pageMap.values()]
    .map(p => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: p.impressions > 0 ? p.clicks / p.impressions : 0,
      position: p.impressions > 0 ? p.posWeightedSum / p.impressions : 0,
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, topPageLimit);

  return {
    totalClicks,
    totalImpressions,
    avgCTR: totalImpressions > 0 ? totalClicks / totalImpressions : 0,
    avgPosition: totalImpressions > 0 ? posWeightedSum / totalImpressions : 0,
    topQueries,
    topPages,
    periodsIncluded: metrics.length
  };
}

// ─── Bing Aggregation ───────────────────────────────────────────────────────

function aggregateBingMetrics(dailyData, topQueryLimit) {
  let totalClicks = 0, totalImpressions = 0;

  // Bing daily files may contain full snapshot data
  const queryMap = new Map();

  for (const day of dailyData) {
    // Aggregate from dateSeries if available
    if (day.dateSeries) {
      for (const ds of day.dateSeries) {
        totalClicks += ds.clicks || 0;
        totalImpressions += ds.impressions || 0;
      }
    }

    // Merge queries
    for (const q of (day.queries || [])) {
      const key = q.query;
      if (!key) {continue;}
      const existing = queryMap.get(key) || { query: key, clicks: 0, impressions: 0 };
      existing.clicks += q.clicks || 0;
      existing.impressions += q.impressions || 0;
      queryMap.set(key, existing);
    }
  }

  return {
    totalClicks,
    totalImpressions,
    topQueries: [...queryMap.values()]
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, topQueryLimit)
  };
}

function mergeBingRollupMetrics(metrics, topQueryLimit) {
  let totalClicks = 0, totalImpressions = 0;
  const queryMap = new Map();

  for (const m of metrics) {
    totalClicks += m.totalClicks || 0;
    totalImpressions += m.totalImpressions || 0;
    for (const q of (m.topQueries || [])) {
      const existing = queryMap.get(q.query) || { query: q.query, clicks: 0, impressions: 0 };
      existing.clicks += q.clicks || 0;
      existing.impressions += q.impressions || 0;
      queryMap.set(q.query, existing);
    }
  }

  return {
    totalClicks,
    totalImpressions,
    topQueries: [...queryMap.values()]
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, topQueryLimit)
  };
}

// ─── Cloudflare Aggregation ─────────────────────────────────────────────────

function aggregateCFMetrics(dailyData) {
  let totalRequests = 0, totalBytes = 0;
  let cachedBytes = 0, uncachedBytes = 0;

  for (const day of dailyData) {
    totalRequests += day.traffic?.requests || 0;
    totalBytes += day.traffic?.dataTransferred || 0;
    cachedBytes += day.cacheStats?.cachedBytes || 0;
    uncachedBytes += day.cacheStats?.uncachedBytes || 0;

    // Also sum from dailyTraffic array
    if (day.dailyTraffic) {
      for (const dt of day.dailyTraffic) {
        totalRequests += dt.requests || 0;
        totalBytes += dt.bytes || 0;
      }
    }
  }

  const total = cachedBytes + uncachedBytes;
  return {
    totalRequests,
    totalBytes,
    cacheHitRate: total > 0 ? cachedBytes / total : 0
  };
}

function mergeCFRollupMetrics(metrics) {
  let totalRequests = 0, totalBytes = 0;
  let cacheRateSum = 0, count = 0;

  for (const m of metrics) {
    totalRequests += m.totalRequests || 0;
    totalBytes += m.totalBytes || 0;
    cacheRateSum += m.cacheHitRate || 0;
    count++;
  }

  return {
    totalRequests,
    totalBytes,
    cacheHitRate: count > 0 ? cacheRateSum / count : 0
  };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Load daily files from R2 for a set of specific dates
 */
async function loadDailyFiles(r2, source, dates) {
  const files = [];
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
 * Load dimension-specific files (e.g. gsc/queries, gsc/pages) for rollup preservation.
 * Each is stored as `{prefix}/{YYYY-MM-DD}.json` by storeRawDataToR2.
 */
async function loadDimensionFiles(r2, prefix, dates) {
  const files = [];
  const batchSize = 10;

  for (let i = 0; i < dates.length; i += batchSize) {
    const batch = dates.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(date => loadR2JSON(r2, `${prefix}/${date}.json`))
    );
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        files.push(result.value);
      }
    }
  }

  return files;
}

async function loadR2JSON(r2, key) {
  try {
    const obj = await r2.get(key);
    if (!obj) {return null;}
    return await obj.json();
  } catch {
    return null;
  }
}

/**
 * Group an array of YYYY-MM-DD dates by ISO week (YYYY-Www)
 */
function groupByWeek(dates) {
  const groups = {};
  for (const dateStr of dates) {
    const weekKey = getISOWeekKey(dateStr);
    if (!groups[weekKey]) {groups[weekKey] = [];}
    groups[weekKey].push(dateStr);
  }
  return groups;
}

/**
 * Get ISO week key (YYYY-Www) for a YYYY-MM-DD date
 */
function getISOWeekKey(dateStr) {
  const d = new Date(dateStr);
  d.setUTCHours(0, 0, 0, 0);
  // Set to nearest Thursday: current date + 4 - dayOfWeek (Mon=1..Sun=7)
  const dayOfWeek = d.getUTCDay() || 7; // Convert Sunday from 0 to 7
  d.setUTCDate(d.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((d - yearStart) / TTL_MS.ONE_DAY + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

/**
 * Parse ISO week key back to a Date (approximate — Monday of that week)
 */
function parseISOWeek(weekKey) {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) {return null;}
  const year = parseInt(match[1]);
  const week = parseInt(match[2]);
  const d = new Date(year, 0, 4); // Jan 4 is always in week 1
  d.setDate(d.getDate() - d.getDay() + 1 + (week - 1) * 7); // Monday of target week
  return d;
}

// ─── Status / Reporting ─────────────────────────────────────────────────────

/**
 * Get a storage usage report across all sources and tiers
 */
export async function getStorageReport(env) {
  const r2 = env.R2_ANALYTICS;
  if (!r2) {return null;}

  const report = {};

  for (const source of SOURCES) {
    const daily = await listStoredDates(r2, source);
    const weekly = await listRollups(r2, source, 'weekly');
    const monthly = await listRollups(r2, source, 'monthly');
    const yearly = await listRollups(r2, source, 'yearly');

    report[source] = {
      hotTier: { files: daily.length, dateRange: daily.length > 0 ? { from: daily[0], to: daily[daily.length - 1] } : null },
      warmTier: { rollups: weekly.length },
      coldTier: { rollups: monthly.length },
      archiveTier: { rollups: yearly.length }
    };
  }

  return {
    timestamp: new Date().toISOString(),
    sources: report,
    lastLifecycleRun: await env.KV_ANALYTICS.get('lifecycle:last-run', 'json')
  };
}

export { LIFECYCLE_CONFIG, getISOWeekKey, parseISOWeek, groupByWeek, mergeGSCRollupMetrics, aggregateGSCMetrics };
