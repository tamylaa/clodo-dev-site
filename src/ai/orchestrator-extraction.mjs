/**
 * Extraction workflow helpers for AnalyticsOrchestrator.
 *
 * Each function receives a `ctx` object produced by `AnalyticsOrchestrator._ctx()`:
 *   { env, siteUrl, tenant, customerConfig, kvGet, kvPut, historyGet, historyPut, historyList, getAiEngineClient }
 *
 * @module orchestrator-extraction
 */

import { TTL } from '../config/ttl.mjs';
import { recordTenantUsageEvent, USAGE_EVENT_TYPE } from '../config/billing-reseller.mjs';

/**
 * Run GSC data extraction with optional backfill and parallel Shopify extraction.
 */
export async function runExtraction(ctx, params) {
  const { determineExtractionRange, recordExtraction, updateCatalog } =
    await import('../storage/data-catalog.mjs');
  const { extractData } = await import('../workers/extract.mjs');
  const { mergeWithHistory } = await import('../storage/delta-merger.mjs');

  // Determine if we need backfill (for per-day R2 granularity) or normal extraction
  const gscRange = await determineExtractionRange(ctx.env, 'gsc');
  console.log(`[Orchestrator] GSC range: ${gscRange.mode} – ${gscRange.reason}`);

  if (gscRange.mode === 'backfill') {
    // First run or gaps — run backfill iteration for per-day R2 storage
    const { runBackfillIteration } = await import('../extractors/backfill-manager.mjs');
    const backfillResult = await runBackfillIteration(ctx.env);
    console.log(`[Orchestrator] Backfill: ${backfillResult.progress}% – ${backfillResult.message}`);
  }

  // Extract with incremental date-series (7-day delta) for daily efficiency,
  // unless the caller explicitly requests full extraction (e.g., forceFullPipeline
  // due to data staleness >48h). Aggregate queries always use full window regardless.
  // The merge-with-history step fills in historical daily totals from R2.
  // Run Shopify extraction in parallel when configured.
  const incremental = params.incremental !== false; // default true, override with false
  const [rawData, shopifyResult] = await Promise.all([
    extractData(ctx.env, { incremental }),
    runShopifyExtraction(ctx),
  ]);

  // Attach Shopify result to raw data for downstream consumption
  if (shopifyResult) {
    rawData.shopify = shopifyResult.shopifyData;
    rawData.shopifySnapshot = shopifyResult.snapshot;
    rawData.shopifyContentDiff = shopifyResult.contentDiff;
  }

  // Record extraction + update catalog with all days from dailyTotals
  const gscDates = (rawData.gsc?.dailyTotals || []).map((d) => d.date).filter(Boolean);
  const today = new Date().toISOString().split('T')[0];
  await Promise.allSettled([
    recordExtraction(ctx.env, 'gsc'),
    recordExtraction(ctx.env, 'bing'),
    recordExtraction(ctx.env, 'cloudflare'),
    rawData.shopify ? recordExtraction(ctx.env, 'shopify') : Promise.resolve(),
    rawData.firebase ? recordExtraction(ctx.env, 'firebase') : Promise.resolve(),
    rawData.vercel ? recordExtraction(ctx.env, 'vercel') : Promise.resolve(),
    rawData.netlify ? recordExtraction(ctx.env, 'netlify') : Promise.resolve(),
    updateCatalog(ctx.env, 'gsc', gscDates.length > 0 ? gscDates : [today]),
    updateCatalog(ctx.env, 'bing', [today]),
    updateCatalog(ctx.env, 'cloudflare', [today]),
  ]);

  // Merge with R2 historical data (primarily for Bing/CF daily accumulation)
  return await mergeWithHistory(ctx.env, rawData);
}

/**
 * Quick extraction — full window but skips backfill iteration.
 */
export async function runQuickExtraction(ctx, params) {
  const { extractData } = await import('../workers/extract.mjs');
  const { mergeWithHistory } = await import('../storage/delta-merger.mjs');
  const { recordExtraction, updateCatalog } = await import('../storage/data-catalog.mjs');

  // Quick extraction uses incremental mode (same as daily) but skips backfill.
  // Caller can override with params.incremental = false for full extraction.
  const incremental = params.incremental !== false;
  const rawData = await extractData(ctx.env, { incremental });

  const gscDates = (rawData.gsc?.dailyTotals || []).map((d) => d.date).filter(Boolean);
  const today = new Date().toISOString().split('T')[0];
  await Promise.allSettled([
    recordExtraction(ctx.env, 'gsc'),
    recordExtraction(ctx.env, 'bing'),
    recordExtraction(ctx.env, 'cloudflare'),
    updateCatalog(ctx.env, 'gsc', gscDates.length > 0 ? gscDates : [today]),
  ]);

  return await mergeWithHistory(ctx.env, rawData);
}

/**
 * Run URL Inspection to check indexing status of key pages.
 */
export async function runIndexingInspection(ctx, consolidatedData) {
  try {
    const { inspectURLs } = await import('../extractors/gsc-indexing.mjs');
    const report = await inspectURLs(ctx.env, {
      consolidatedData,
      budget: 50, // Inspect up to 50 URLs per daily run
    });

    if (report && report.inspected > 0) {
      console.log(
        `[Orchestrator] ✓ Indexing inspection: ${report.summary.indexed} indexed, ${report.summary.notIndexed} not indexed`
      );

      if (ctx?.tenant?.siteId) {
        await recordTenantUsageEvent(ctx.env, ctx.tenant.siteId, {
          type: USAGE_EVENT_TYPE.URL_INSPECTION,
          quantity: Number(report.inspected) || 0,
          meta: {
            source: 'orchestrator',
          },
        }).catch(() => {
          // Non-fatal metering write.
        });
      }

      // Check for indexing changes (newly deindexed pages)
      const { loadIndexingHistory, detectIndexingChanges } =
        await import('../extractors/gsc-indexing.mjs');
      const history = await loadIndexingHistory(ctx.env, 7);
      if (history.length > 0) {
        const changes = detectIndexingChanges(report, history);
        if (changes.length > 0) {
          console.warn(`[Orchestrator] ⚠ ${changes.length} indexing changes detected`);
          report.changes = changes;
        }
      }

      await ctx
        .kvPut('latest-indexing', JSON.stringify(report), { expirationTtl: TTL.CONSOLIDATED_DATA })
        .catch(() => { });
    }

    return report;
  } catch (error) {
    console.warn('[Orchestrator] Indexing inspection failed:', error.message);
    return null;
  }
}

/**
 * Run data lifecycle management (rollups + purging).
 */
export async function runLifecycle(ctx, params) {
  try {
    const { runLifecycle: runLifecycleFn } = await import('../storage/data-lifecycle.mjs');
    return await runLifecycleFn(ctx.env, params);
  } catch (error) {
    console.warn('[Orchestrator] Lifecycle failed:', error.message);
    return null;
  }
}

/**
 * Run a backfill iteration.
 */
export async function runBackfill(ctx, params) {
  try {
    const { runBackfillIteration } = await import('../extractors/backfill-manager.mjs');
    return await runBackfillIteration(ctx.env, params);
  } catch (error) {
    console.warn('[Orchestrator] Backfill failed:', error.message);
    return null;
  }
}

/**
 * Run Shopify extraction, capture snapshot, and compute content diff.
 * Designed to run in parallel with GSC extraction.
 * Returns null gracefully when Shopify is not configured.
 */
export async function runShopifyExtraction(ctx) {
  try {
    const { extractShopifyData } = await import('../extractors/shopify.mjs');
    const { captureSnapshot, getPreviousSnapshot } =
      await import('../storage/shopify-snapshots.mjs');
    const { diffSnapshots } = await import('../analysis/content-differ.mjs');

    const shopifyData = await extractShopifyData(ctx.env);
    if (!shopifyData) {
      console.log('[Orchestrator] ⊘ Shopify not configured, skipped');
      return null;
    }

    // Capture today's snapshot
    const today = new Date().toISOString().split('T')[0];
    const snapshotMeta = await captureSnapshot(shopifyData, ctx.env, { date: today });

    // Diff against previous snapshot for change detection
    let contentDiff = null;
    if (snapshotMeta) {
      const { getSnapshot } = await import('../storage/shopify-snapshots.mjs');
      const currentSnapshot = await getSnapshot(today, ctx.env);
      const previousSnapshot = await getPreviousSnapshot(today, ctx.env);

      if (previousSnapshot && currentSnapshot) {
        contentDiff = diffSnapshots(previousSnapshot, currentSnapshot);
        if (contentDiff.summary.totalChanges > 0) {
          console.log(
            `[Orchestrator] 🔍 Shopify content changes: ${contentDiff.summary.totalChanges} (${contentDiff.summary.highSeverityCount} high severity)`
          );
        }
      }
    }

    // Record extraction status
    if (ctx.env.KV_ANALYTICS) {
      await ctx.kvPut(
        'extraction:last:shopify',
        JSON.stringify({
          timestamp: new Date().toISOString(),
          products: shopifyData.products?.length || 0,
          collections: shopifyData.collections?.length || 0,
          pages: shopifyData.pages?.length || 0,
          blogPosts: shopifyData.blogPosts?.length || 0,
          changesDetected: contentDiff?.summary?.totalChanges || 0,
        })
      );
    }

    return {
      shopifyData,
      snapshot: snapshotMeta,
      contentDiff,
    };
  } catch (error) {
    console.warn('[Orchestrator] Shopify extraction failed:', error.message);
    return null;
  }
}

/**
 * Process content changes from Shopify diff and create improvement records.
 * Runs after extraction + consolidation so GSC baselines are available.
 * Returns null gracefully if no content diff exists.
 */
export async function runImprovementTracking(ctx, extractedData, consolidatedData) {
  try {
    // Source 1: Shopify content diff (from extraction)
    let contentDiff = extractedData?.shopifyContentDiff;

    // Source 2: Content audit diff (for non-Shopify sites)
    // Compare previous content audit with current to detect page-level changes
    if (!contentDiff?.changes?.length) {
      try {
        const currentAudit = await ctx.kvGet('latest-content-audit', 'json');
        const previousAudit = await ctx.kvGet('previous-content-audit', 'json');
        if (currentAudit?.pages?.length && previousAudit?.pages?.length) {
          contentDiff = _diffContentAudits(previousAudit, currentAudit);
        }
        // Store current as previous for next cycle's diff
        if (currentAudit?.pages?.length) {
          await ctx.kvPut('previous-content-audit', JSON.stringify(currentAudit), {
            expirationTtl: 60 * 60 * 24 * 30,
          });
        }
      } catch (err) {
        console.warn('[Orchestrator] Content audit diff failed:', err.message);
      }
    }

    if (!contentDiff?.changes?.length) {
      return null;
    }

    const { processContentChanges } = await import('../feedback/improvement-records.mjs');

    // Load recently completed recommendations for URL matching
    let completedRecs = [];
    try {
      const { createActionTracker } = await import('./action-tracker.mjs');
      const { RECOMMENDATION_STATUS } = await import('../config/recommendation-lifecycle.mjs');
      const tracker = createActionTracker(ctx.env);
      const active = await tracker.getActiveRecommendations();
      completedRecs = (active || []).filter(
        (r) =>
          r.status === RECOMMENDATION_STATUS.COMPLETED ||
          r.status === RECOMMENDATION_STATUS.VERIFIED
      );
    } catch {
      /* no-op — recs linking is optional */
    }

    const result = await processContentChanges(contentDiff, consolidatedData, ctx.env, {
      completedRecommendations: completedRecs,
    });

    if (result.created > 0) {
      console.log(
        `[Orchestrator] ✓ Created ${result.created} improvement records (${result.skipped} low-severity skipped)`
      );
    }

    return result;
  } catch (error) {
    console.warn('[Orchestrator] Improvement tracking failed:', error.message);
    return null;
  }
}

/**
 * Diff two content audit snapshots to detect page-level changes.
 * Produces a change list compatible with processContentChanges().
 */
function _diffContentAudits(previous, current) {
  const prevByUrl = new Map((previous.pages || []).map((p) => [p.url, p]));
  const currByUrl = new Map((current.pages || []).map((p) => [p.url, p]));
  const changes = [];

  for (const [url, curr] of currByUrl) {
    const prev = prevByUrl.get(url);
    if (!prev) {
      changes.push({
        changeType: 'added',
        url,
        title: curr.elements?.title || '',
        details: { wordCount: curr.elements?.wordCount || 0 },
      });
      continue;
    }
    const ce = curr.elements || {};
    const pe = prev.elements || {};
    const mods = [];

    if (ce.title && pe.title && ce.title !== pe.title) {
      mods.push({ field: 'title', from: pe.title, to: ce.title });
    }
    if (ce.metaDescription && pe.metaDescription && ce.metaDescription !== pe.metaDescription) {
      mods.push({ field: 'metaDescription', from: pe.metaDescription, to: ce.metaDescription });
    }
    const wcDelta = (ce.wordCount || 0) - (pe.wordCount || 0);
    if (Math.abs(wcDelta) > 50 || (pe.wordCount > 0 && Math.abs(wcDelta / pe.wordCount) > 0.1)) {
      mods.push({ field: 'wordCount', from: pe.wordCount, to: ce.wordCount });
    }
    const h1Prev = (pe.h1s || []).join('|');
    const h1Curr = (ce.h1s || []).join('|');
    if (h1Prev && h1Curr && h1Prev !== h1Curr) {
      mods.push({ field: 'h1', from: h1Prev, to: h1Curr });
    }

    if (mods.length > 0) {
      changes.push({
        changeType: 'modified',
        url,
        title: ce.title || pe.title || '',
        details: { modifications: mods, wordCount: ce.wordCount || 0, wordCountDelta: wcDelta },
      });
    }
  }

  for (const [url, prev] of prevByUrl) {
    if (!currByUrl.has(url)) {
      changes.push({ changeType: 'deleted', url, title: prev.elements?.title || '', details: {} });
    }
  }

  return { changes, summary: { totalChanges: changes.length } };
}
