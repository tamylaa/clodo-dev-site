/**
 * Historical Backfill Manager
 * 
 * Handles first-time data loading by pulling maximum available history
 * from each source in resumable chunks. Designed for Cloudflare Workers
 * where each execution has a CPU time budget.
 * 
 * Strategy:
 *   - GSC: 16 months ÷ 30-day chunks = ~16 chunks (9 API calls per chunk)
 *   - Bing: Single pass (API returns full available history)
 *   - Cloudflare: 30-day single pass (API limit)
 *   - Each execution processes 1-2 chunks then yields
 *   - Progress saved to KV → next invocation resumes
 */

import {
  getBackfillStatus,
  updateBackfillStatus,
  getSourceBackfillProgress,
  updateSourceBackfillProgress,
  updateCatalog,
  recordExtraction,
  SOURCE_LIMITS,
  addDays
} from '../storage/data-catalog.mjs';

// ─── Configuration ──────────────────────────────────────────────────────────

const CHUNK_DAYS = 30;            // Days per GSC chunk
const CHUNKS_PER_EXECUTION = 2;   // How many chunks to process before yielding
const MAX_RETRIES = 2;            // Retries per chunk on failure

// ─── Main Entry Point ───────────────────────────────────────────────────────

/**
 * Run one iteration of the backfill process.
 * Returns { done, progress, message } — call repeatedly until done=true.
 * 
 * @param {Object} env - Worker environment
 * @param {Object} options - { sources?: string[], force?: boolean }
 * @returns {Promise<Object>}
 */
export async function runBackfillIteration(env, options = {}) {
  const { sources = ['gsc', 'bing', 'cloudflare'], force = false } = options;
  const status = await getBackfillStatus(env);

  // If already complete and not forcing, skip
  if (status.state === 'complete' && !force) {
    return { done: true, progress: 100, message: 'Backfill already complete' };
  }

  // Mark as running
  await updateBackfillStatus(env, {
    state: 'running',
    started: status.started || new Date().toISOString()
  });

  const results = {};
  let allComplete = true;

  try {
    for (const source of sources) {
      const sourceResult = await runSourceBackfill(env, source);
      results[source] = sourceResult;
      if (!sourceResult.done) {allComplete = false;}
    }

    // Calculate overall progress
    const progressValues = Object.values(results).map(r => r.progress || 0);
    const overallProgress = progressValues.length > 0
      ? Math.round(progressValues.reduce((a, b) => a + b, 0) / progressValues.length)
      : 100;

    if (allComplete) {
      await updateBackfillStatus(env, {
        state: 'complete',
        progress: 100,
        completedAt: new Date().toISOString()
      });
      return { done: true, progress: 100, message: 'Backfill complete for all sources', results };
    }

    await updateBackfillStatus(env, { progress: overallProgress });
    return { done: false, progress: overallProgress, message: 'Backfill in progress', results };

  } catch (error) {
    console.error('[Backfill] Iteration failed:', error);
    await updateBackfillStatus(env, { state: 'error', lastError: error.message });
    return { done: false, progress: status.progress || 0, error: error.message };
  }
}

// ─── Per-Source Backfill ────────────────────────────────────────────────────

async function runSourceBackfill(env, source) {
  const progress = await getSourceBackfillProgress(env, source);

  switch (source) {
    case 'gsc':
      return await backfillGSC(env, progress);
    case 'bing':
      return await backfillBing(env, progress);
    case 'cloudflare':
      return await backfillCloudflare(env, progress);
    default:
      return { done: true, progress: 100, message: `Unknown source: ${source}` };
  }
}

// ─── GSC Backfill (Chunked) ────────────────────────────────────────────────

async function backfillGSC(env, progress) {
  // If already completed all chunks, we're done
  if (progress.completed) {
    return { done: true, progress: 100, message: 'GSC backfill complete' };
  }

  // Calculate chunks needed
  const limits = SOURCE_LIMITS.gsc;
  const today = new Date();
  const lagDate = new Date(today);
  lagDate.setDate(lagDate.getDate() - limits.dataLagDays);
  const endDate = lagDate.toISOString().split('T')[0];

  const maxStart = new Date(today);
  maxStart.setDate(maxStart.getDate() - limits.maxHistoryDays);
  const startDate = maxStart.toISOString().split('T')[0];

  // Build chunk plan (from oldest to newest)
  const chunks = buildChunkPlan(startDate, endDate, CHUNK_DAYS);
  const totalChunks = chunks.length;
  const completedSet = new Set(progress.completedChunks || []);

  // Find next chunks to process
  const pendingChunks = chunks.filter(c => !completedSet.has(c.id));

  if (pendingChunks.length === 0) {
    await updateSourceBackfillProgress(env, 'gsc', { completed: true });
    return { done: true, progress: 100, message: 'GSC backfill complete' };
  }

  // Process up to CHUNKS_PER_EXECUTION chunks this iteration
  const toProcess = pendingChunks.slice(0, CHUNKS_PER_EXECUTION);
  const newlyCompleted = [];
  const errors = [];

  for (const chunk of toProcess) {
    try {
      console.log(`[Backfill/GSC] Processing chunk ${chunk.id}: ${chunk.start} → ${chunk.end}`);
      await extractAndStoreGSCChunk(env, chunk.start, chunk.end);
      newlyCompleted.push(chunk.id);
      console.log(`[Backfill/GSC] ✓ Chunk ${chunk.id} complete`);
    } catch (error) {
      console.error(`[Backfill/GSC] ✗ Chunk ${chunk.id} failed:`, error.message);
      errors.push({ chunk: chunk.id, error: error.message });

      // If retries exhausted, mark chunk with error and continue
      const chunkErrors = (progress.errors || []).filter(e => e.chunk === chunk.id);
      if (chunkErrors.length >= MAX_RETRIES) {
        console.warn(`[Backfill/GSC] Skipping chunk ${chunk.id} after ${MAX_RETRIES} failures`);
        newlyCompleted.push(chunk.id); // Mark as "done" to move on
      }
    }
  }

  // Update progress
  const allCompleted = [...(progress.completedChunks || []), ...newlyCompleted];
  const progressPct = Math.round((allCompleted.length / totalChunks) * 100);

  await updateSourceBackfillProgress(env, 'gsc', {
    completedChunks: allCompleted,
    totalChunks,
    errors: [...(progress.errors || []), ...errors],
    completed: allCompleted.length >= totalChunks
  });

  return {
    done: allCompleted.length >= totalChunks,
    progress: progressPct,
    chunksProcessed: newlyCompleted.length,
    totalChunks,
    errors
  };
}

/**
 * Extract one GSC chunk and store to R2
 */
async function extractAndStoreGSCChunk(env, startDate, endDate) {
  const { extractGoogleSearchConsole } = await import('../extractors/gsc.mjs');

  // Use a custom date range by setting `since` to startDate and relying on the
  // extractor to respect it. We also need an explicit end date override.
  const data = await extractGoogleSearchConsole(env, {
    startDate,
    endDate
  });

  if (!data || data.error) {
    throw new Error(data?.error || 'GSC extraction returned no data');
  }

  // Store each day's data from the date-series dimension
  const storedDates = [];

  if (env.R2_ANALYTICS) {
    const timestamp = new Date().toISOString();

    // Store the chunk's aggregated data keyed by the extraction date range
    // The chunk covers multiple days — store daily totals individually
    if (data.dailyTotals && data.dailyTotals.length > 0) {
      for (const day of data.dailyTotals) {
        const dateKey = day.date;
        if (!dateKey) {continue;}

        const dailyMetrics = {
          date: dateKey,
          clicks: day.clicks || 0,
          impressions: day.impressions || 0,
          ctr: day.ctr || 0,
          position: day.position || 0,
          extractedAt: timestamp,
          backfillChunk: `${startDate}_${endDate}`
        };

        await env.R2_ANALYTICS.put(
          `gsc/daily/${dateKey}.json`,
          JSON.stringify(dailyMetrics),
          { httpMetadata: { contentType: 'application/json' } }
        );
        storedDates.push(dateKey);
      }
    }

    // Store multi-dimensional data for the chunk period
    // These are aggregates over the chunk's date range
    const chunkKey = `${startDate}_to_${endDate}`;
    const multiDimSets = [
      { key: 'queries', data: data.queries },
      { key: 'pages', data: data.pages },
      { key: 'query-page', data: data.queryPageMap },
      { key: 'query-country', data: data.queryCountryMap },
      { key: 'query-device', data: data.queryDeviceMap },
      { key: 'page-country', data: data.pageCountryMap },
      { key: 'page-device', data: data.pageDeviceMap },
      { key: 'search-appearance', data: data.searchAppearance }
    ];

    for (const { key, data: dimData } of multiDimSets) {
      if (dimData && dimData.length > 0) {
        await env.R2_ANALYTICS.put(
          `gsc/${key}/${chunkKey}.json`,
          JSON.stringify({
            period: { start: startDate, end: endDate },
            data: dimData,
            extractedAt: timestamp
          }),
          { httpMetadata: { contentType: 'application/json' } }
        );
      }
    }
  }

  // Update catalog with new dates
  if (storedDates.length > 0) {
    await updateCatalog(env, 'gsc', storedDates);
  }

  console.log(`[Backfill/GSC] Stored ${storedDates.length} days of data for ${startDate} → ${endDate}`);
}

// ─── Bing Backfill (Single Pass) ────────────────────────────────────────────

async function backfillBing(env, progress) {
  if (progress.completed) {
    return { done: true, progress: 100, message: 'Bing backfill complete' };
  }

  try {
    console.log('[Backfill/Bing] Extracting full available Bing history...');
    const { extractBingWebmaster } = await import('../extractors/bing.mjs');
    const data = await extractBingWebmaster(env);

    if (!data || data.error) {
      throw new Error(data?.error || 'Bing extraction returned no data');
    }

    // Store to R2
    if (env.R2_ANALYTICS) {
      const dateKey = new Date().toISOString().split('T')[0];
      const timestamp = new Date().toISOString();

      // Store main data
      await env.R2_ANALYTICS.put(
        `bing/daily/${dateKey}.json`,
        JSON.stringify({ ...data, extractedAt: timestamp }),
        { httpMetadata: { contentType: 'application/json' } }
      );

      // Store page stats (indexing info) separately
      if (data.pageStats && data.pageStats.length > 0) {
        await env.R2_ANALYTICS.put(
          `bing/indexing/${dateKey}.json`,
          JSON.stringify({
            date: dateKey,
            pages: data.pageStats,
            extractedAt: timestamp
          }),
          { httpMetadata: { contentType: 'application/json' } }
        );
      }

      // Store individual date-series entries
      const storedDates = [dateKey];
      if (data.dateSeries) {
        for (const day of data.dateSeries) {
          if (day.date) {storedDates.push(day.date);}
        }
      }

      await updateCatalog(env, 'bing', [...new Set(storedDates)]);
    }

    await recordExtraction(env, 'bing');
    await updateSourceBackfillProgress(env, 'bing', { completed: true });

    console.log('[Backfill/Bing] ✓ Complete');
    return { done: true, progress: 100, message: 'Bing backfill complete' };

  } catch (error) {
    console.error('[Backfill/Bing] Failed:', error.message);
    return { done: false, progress: 0, error: error.message };
  }
}

// ─── Cloudflare Backfill (Single Pass — 30 day max) ────────────────────────

async function backfillCloudflare(env, progress) {
  if (progress.completed) {
    return { done: true, progress: 100, message: 'Cloudflare backfill complete' };
  }

  try {
    console.log('[Backfill/CF] Extracting Cloudflare analytics (30-day max)...');
    const { extractCloudflareAnalytics } = await import('../extractors/cloudflare.mjs');
    const data = await extractCloudflareAnalytics(env);

    if (!data || data.error) {
      throw new Error(data?.error || 'Cloudflare extraction returned no data');
    }

    // Store to R2
    if (env.R2_ANALYTICS) {
      const dateKey = new Date().toISOString().split('T')[0];
      const timestamp = new Date().toISOString();

      await env.R2_ANALYTICS.put(
        `cloudflare/daily/${dateKey}.json`,
        JSON.stringify({ ...data, extractedAt: timestamp }),
        { httpMetadata: { contentType: 'application/json' } }
      );

      // Store daily traffic entries individually
      const storedDates = [dateKey];
      if (data.dailyTraffic) {
        for (const day of data.dailyTraffic) {
          if (day.date) {storedDates.push(day.date);}
        }
      }

      await updateCatalog(env, 'cloudflare', [...new Set(storedDates)]);
    }

    // Also extract error data if the expanded extractor is available
    try {
      const { extractCloudflareErrors } = await import('../extractors/cloudflare-errors.mjs');
      const errors = await extractCloudflareErrors(env);
      if (errors && env.R2_ANALYTICS) {
        const dateKey = new Date().toISOString().split('T')[0];
        await env.R2_ANALYTICS.put(
          `cloudflare/errors/${dateKey}.json`,
          JSON.stringify(errors),
          { httpMetadata: { contentType: 'application/json' } }
        );
      }
    } catch {
      // Expanded extractor not available yet — that's fine
    }

    await recordExtraction(env, 'cloudflare');
    await updateSourceBackfillProgress(env, 'cloudflare', { completed: true });

    console.log('[Backfill/CF] ✓ Complete');
    return { done: true, progress: 100, message: 'Cloudflare backfill complete' };

  } catch (error) {
    console.error('[Backfill/CF] Failed:', error.message);
    return { done: false, progress: 0, error: error.message };
  }
}

// ─── Chunk Helpers ──────────────────────────────────────────────────────────

/**
 * Build a plan of date chunks from startDate to endDate
 * @returns {Array<{id: string, start: string, end: string}>}
 */
function buildChunkPlan(startDate, endDate, chunkSize) {
  const chunks = [];
  let chunkStart = startDate;
  let chunkIndex = 0;

  while (chunkStart <= endDate) {
    const chunkEndDate = new Date(chunkStart);
    chunkEndDate.setDate(chunkEndDate.getDate() + chunkSize - 1);
    let chunkEnd = chunkEndDate.toISOString().split('T')[0];

    // Don't overshoot the end date
    if (chunkEnd > endDate) {chunkEnd = endDate;}

    chunks.push({
      id: `chunk-${chunkIndex}`,
      start: chunkStart,
      end: chunkEnd,
      index: chunkIndex
    });

    chunkIndex++;
    chunkStart = addDays(chunkEnd, 1);
  }

  return chunks;
}

// ─── Exports ────────────────────────────────────────────────────────────────

export { buildChunkPlan };
