/** Extract a plain string from an AI field that may be a nested object */
function _rwStr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || '';
  return String(v);
}

/** Normalize a URL for duplicate detection */
function normalizeUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    // Remove protocol and www
    let normalized = url.replace(/^https?:\/\/(www\.)?/, '').toLowerCase();
    // Remove trailing slash
    normalized = normalized.replace(/\/$/, '');
    // Remove query strings and fragments
    normalized = normalized.split(/[?#]/)[0];
    return normalized;
  } catch (e) {
    return url.toLowerCase();
  }
}

/**
 * Retry a function with exponential backoff.
 * @param {Function} fn - async function to retry
 * @param {number} maxAttempts - max retry attempts (default 3)
 * @param {number} baseDelay - base delay in ms (default 2000)
 * @returns {Promise<*>}
 */
async function withRetry(fn, { maxAttempts = 3, baseDelay = 2000, label = 'operation' } = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt === maxAttempts) {
        console.error(`[Retry] ${label} failed after ${maxAttempts} attempts:`, error.message);
        throw error;
      }
      const delay = baseDelay * Math.pow(2, attempt - 1) + Math.random() * 500;
      console.warn(`[Retry] ${label} attempt ${attempt}/${maxAttempts} failed: ${error.message}. Retrying in ${Math.round(delay)}ms...`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
}

export class AnalyticsOrchestrator {

  /**
   * Append a slim PSI snapshot to rolling history.
   * Keeps last 30 entries in a single KV key (90-day TTL).
   * Only stores scores + CWV values â€” no opportunities/diagnostics.
   */
  static async appendHistory(env, result, tenant = null) {
    const historyKey = 'pagespeed-history';
    // Use tenant-scoped KV if available, else direct env access
    const _get = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
    const _put = tenant ? (k, v, o) => tenant.kvPut(k, v, o) : (k, v, o) => env.KV_ANALYTICS.put(k, v, o);
    const existing = await _get(historyKey, 'json') || [];
    const snapshot = {
      auditedAt: result.auditedAt,
      strategy: result.strategy,
      avgScore: result.summary?.avgPerformanceScore || 0,
      pages: (result.pages || []).map(p => ({
        url: p.url,
        score: p.performanceScore,
        lcp: p.cwv?.lcp?.value ?? null,
        inp: p.cwv?.inp?.value ?? null,
        cls: p.cwv?.cls?.value ?? null,
        fcp: p.cwv?.fcp?.value ?? null
      }))
    };
    existing.push(snapshot);
    // Keep last 30 entries
    const trimmed = existing.slice(-30);
    await _put(historyKey, JSON.stringify(trimmed), {
      expirationTtl: 86400 * 90
    });
  }

  constructor(env, customerConfig = null, tenant = null) {
    this.env = env;
    this.aiEngine = null; // Lazy-loaded AI engine client
    // Use explicit customerConfig, or fall back to tenant.config if available
    this._customerConfig = customerConfig || tenant?.config || null;
    this._tenant = tenant; // TenantContext for multi-tenant scoped storage
  }

  /**
   * Get the site URL for this tenant.
   * Uses tenant context if available, falls back to env.
   */
  _getSiteUrl() {
    return this._tenant?.getSiteUrl() || this.env.SITE_URL || '';
  }

  /**
   * Tenant-scoped KV get. Uses tenant prefix if available, else raw env.
   */
  async _kvGet(key, type) {
    if (this._tenant) return this._tenant.kvGet(key, type);
    return this.env.KV_ANALYTICS.get(key, type);
  }

  /**
   * Tenant-scoped KV put. Uses tenant prefix if available, else raw env.
   */
  async _kvPut(key, value, options) {
    if (this._tenant) return this._tenant.kvPut(key, value, options);
    return this.env.KV_ANALYTICS.put(key, value, options);
  }

  /**
   * Tenant-scoped KV_HISTORY get.
   */
  async _historyGet(key, type) {
    if (this._tenant) return this._tenant.historyGet(key, type);
    return this.env.KV_HISTORY.get(key, type);
  }

  /**
   * Tenant-scoped KV_HISTORY put.
   */
  async _historyPut(key, value, options) {
    if (this._tenant) return this._tenant.historyPut(key, value, options);
    return this.env.KV_HISTORY.put(key, value, options);
  }

  /**
   * Tenant-scoped KV_HISTORY list.
   */
  async _historyList(options) {
    if (this._tenant) return this._tenant.historyList(options);
    return this.env.KV_HISTORY.list(options);
  }
   /* Get AI Engine client (lazy-loaded)
   */
  async getAiEngineClient() {
    if (this.aiEngine === null) {
      const { createAiEngineClient } = await import('./ai-engine-client.mjs');
      this.aiEngine = createAiEngineClient(this.env);
    }
    return this.aiEngine;
  }

  async executeWorkflow(workflowName, params) {
    try {
      const result = {};

      if (workflowName === 'full-analytics') {
        // Extraction with retry (GSC/Cloudflare APIs can be flaky)
        try {
          result.extract = await withRetry(() => this.runExtraction(params), { label: 'extraction' });
          result.consolidate = await this.runConsolidation(result.extract);
        } catch (extractErr) {
          console.error('[Orchestrator] Extraction failed after retries:', extractErr.message);
          result.extractionError = extractErr.message;
          // Load last known data so downstream steps can still run
          try {
            result.consolidate = await this._kvGet('latest-consolidated', 'json') || {};
            console.log('[Orchestrator] Using cached consolidated data for downstream steps');
          } catch { result.consolidate = {}; }
        }
        // Independent steps: run even if extraction failed (they use R2/KV data)
        result.intelligence = await this.runDeepAnalysis(result.consolidate);
        result.predictions = await this.runPredictiveAnalysis();
        result.anomalies = await this.runAnomalyDetection(result.consolidate);
        result.indexing = await this.runIndexingInspection(result.consolidate);
        result.intentAnalysis = await this.runIntentClassification(result.consolidate);
        result.serpAnalysis = await this.runSERPAnalysis(result.consolidate, result.intentAnalysis);
        result.pageSpeed = await this.runPageSpeedAudit(result.consolidate);
        result.backlinks = await this.runBacklinkAnalysis(result.consolidate);
        try {
          result.analyze = await this.runAnalysis(result.consolidate, result.predictions, result.intelligence, {
            indexing: result.indexing,
            anomalies: result.anomalies,
            intentAnalysis: result.intentAnalysis,
            serpAnalysis: result.serpAnalysis,
            pageSpeed: result.pageSpeed,
            backlinks: result.backlinks
          });
        } catch (analysisErr) {
          console.error('[Orchestrator] Full-analytics AI step failed:', analysisErr.message);
          result.analysisError = analysisErr.message;
        }
        result.contentBriefs = await this.runContentBriefGeneration(result.consolidate, result.intelligence, result.intentAnalysis, result.serpAnalysis);
        result.contentRewrites = await this.runContentRewrites(result.consolidate);
        result.improvements = await this.runImprovementTracking(result.extract, result.consolidate);
        result.feedback = await this.runFeedbackLoop(result.consolidate);
        result.notify = await this.runNotifications(result.analyze, result.consolidate, params.contacts);
        // Alert on extraction failure (after notifications are set up)
        if (result.extractionError) {
          console.error(`[Orchestrator] âš  Pipeline completed with extraction error: ${result.extractionError}`);
        }
      } else if (workflowName === 'lifecycle') {
        result.lifecycle = await this.runLifecycle(params);
      } else if (workflowName === 'backfill') {
        result.backfill = await this.runBackfill(params);
      } else if (workflowName === 'refresh-only') {
        // Ultra-light refresh: extract + consolidate ONLY — no AI, no analysis.
        // Designed to complete within Cloudflare waitUntil budget (~30s).
        try {
          result.extract = await withRetry(() => this.runQuickExtraction(params), { maxAttempts: 2, label: 'refresh-extraction' });
          result.consolidate = await this.runConsolidation(result.extract);
          console.log('[Orchestrator] ✓ Refresh-only workflow complete — data consolidated');
        } catch (extractErr) {
          console.error('[Orchestrator] Refresh-only extraction failed:', extractErr.message);
          result.extractionError = extractErr.message;
        }
      } else if (workflowName === 'quick-analysis') {
        // Lightweight refresh: extract + consolidate + basic analysis only
        // Heavy steps (PageSpeed, SERP, backlinks, content briefs, etc.) are left to the daily cron.
        try {
          result.extract = await withRetry(() => this.runQuickExtraction(params), { maxAttempts: 2, label: 'quick-extraction' });
          result.consolidate = await this.runConsolidation(result.extract);
        } catch (extractErr) {
          console.error('[Orchestrator] Quick extraction failed after retries:', extractErr.message);
          result.extractionError = extractErr.message;
          try {
            result.consolidate = await this._kvGet('latest-consolidated', 'json') || {};
          } catch { result.consolidate = {}; }
        }
        // Only run fast, KV-only steps â€” skip external API calls (PageSpeed, SERP, backlinks)
        result.intelligence = await this.runDeepAnalysis(result.consolidate);
        result.anomalies = await this.runAnomalyDetection(result.consolidate);
        try {
          result.analyze = await this.runAnalysis(result.consolidate, null, result.intelligence, {
            anomalies: result.anomalies,
          });
        } catch (analysisErr) {
          console.error('[Orchestrator] Quick-analysis AI step failed:', analysisErr.message);
          result.analysisError = analysisErr.message;
        }
        result.improvements = await this.runImprovementTracking(result.extract, result.consolidate);
      } else if (workflowName === 'analysis-only') {
        // AI analysis phase only — runs on already-extracted data from KV.
        // Designed to run via waitUntil() after a fast 'refresh-only' response.
        try {
          result.consolidate = await this._kvGet('latest-consolidated', 'json') || {};
        } catch { result.consolidate = {}; }
        if (Object.keys(result.consolidate).length === 0) {
          console.warn('[Orchestrator] analysis-only: no consolidated data found, skipping');
          return result;
        }
        result.intelligence = await this.runDeepAnalysis(result.consolidate);
        result.anomalies = await this.runAnomalyDetection(result.consolidate);
        try {
          result.analyze = await this.runAnalysis(result.consolidate, null, result.intelligence, {
            anomalies: result.anomalies,
          });
        } catch (analysisErr) {
          console.error('[Orchestrator] analysis-only AI step failed:', analysisErr.message);
          result.analysisError = analysisErr.message;
        }
        result.improvements = await this.runImprovementTracking(null, result.consolidate);
        console.log('[Orchestrator] ✓ analysis-only workflow complete');
      } else if (workflowName === 'notification-only') {
        result.notify = await this.runNotifications(params.analysis, params.contacts);
      }

      return result;
    } catch (error) {
      console.error(`Workflow execution failed: ${workflowName}`, error);
      throw error;
    }
  }

  async runExtraction(params) {
    const { determineExtractionRange, recordExtraction, updateCatalog } = await import('../storage/data-catalog.mjs');
    const { extractData } = await import('../workers/extract.mjs');
    const { mergeWithHistory } = await import('../storage/delta-merger.mjs');

    // Determine if we need backfill (for per-day R2 granularity) or normal extraction
    const gscRange = await determineExtractionRange(this.env, 'gsc');
    console.log(`[Orchestrator] GSC range: ${gscRange.mode} â€” ${gscRange.reason}`);

    if (gscRange.mode === 'backfill') {
      // First run or gaps â€” run backfill iteration for per-day R2 storage
      const { runBackfillIteration } = await import('../extractors/backfill-manager.mjs');
      const backfillResult = await runBackfillIteration(this.env);
      console.log(`[Orchestrator] Backfill: ${backfillResult.progress}% â€” ${backfillResult.message}`);
    }

    // Always extract full GSC window (up to 16 months).
    // GSC API efficiently returns aggregate data over any date range.
    // Run Shopify extraction in parallel when configured.
    const [rawData, shopifyResult] = await Promise.all([
      extractData(this.env),
      this.runShopifyExtraction(),
    ]);

    // Attach Shopify result to raw data for downstream consumption
    if (shopifyResult) {
      rawData.shopify = shopifyResult.shopifyData;
      rawData.shopifySnapshot = shopifyResult.snapshot;
      rawData.shopifyContentDiff = shopifyResult.contentDiff;
    }

    // Record extraction + update catalog with all days from dailyTotals
    const gscDates = (rawData.gsc?.dailyTotals || []).map(d => d.date).filter(Boolean);
    const today = new Date().toISOString().split('T')[0];
    await Promise.allSettled([
      recordExtraction(this.env, 'gsc'),
      recordExtraction(this.env, 'bing'),
      recordExtraction(this.env, 'cloudflare'),
      rawData.shopify ? recordExtraction(this.env, 'shopify') : Promise.resolve(),
      updateCatalog(this.env, 'gsc', gscDates.length > 0 ? gscDates : [today]),
      updateCatalog(this.env, 'bing', [today]),
      updateCatalog(this.env, 'cloudflare', [today])
    ]);

    // Merge with R2 historical data (primarily for Bing/CF daily accumulation)
    return await mergeWithHistory(this.env, rawData);
  }

  async runQuickExtraction(params) {
    const { extractData } = await import('../workers/extract.mjs');
    const { mergeWithHistory } = await import('../storage/delta-merger.mjs');
    const { recordExtraction, updateCatalog } = await import('../storage/data-catalog.mjs');

    // Full window extraction (same as daily cron, but skips backfill iteration)
    const rawData = await extractData(this.env);

    const gscDates = (rawData.gsc?.dailyTotals || []).map(d => d.date).filter(Boolean);
    const today = new Date().toISOString().split('T')[0];
    await Promise.allSettled([
      recordExtraction(this.env, 'gsc'),
      recordExtraction(this.env, 'bing'),
      recordExtraction(this.env, 'cloudflare'),
      updateCatalog(this.env, 'gsc', gscDates.length > 0 ? gscDates : [today]),
    ]);

    return await mergeWithHistory(this.env, rawData);
  }

  /**
   * Run URL Inspection to check indexing status of key pages
   */
  async runIndexingInspection(consolidatedData) {
    try {
      const { inspectURLs } = await import('../extractors/gsc-indexing.mjs');
      const report = await inspectURLs(this.env, {
        consolidatedData,
        budget: 50 // Inspect up to 50 URLs per daily run
      });

      if (report && report.inspected > 0) {
        console.log(`[Orchestrator] âœ“ Indexing inspection: ${report.summary.indexed} indexed, ${report.summary.notIndexed} not indexed`);

        // Check for indexing changes (newly deindexed pages)
        const { loadIndexingHistory, detectIndexingChanges } = await import('../extractors/gsc-indexing.mjs');
        const history = await loadIndexingHistory(this.env, 7);
        if (history.length > 0) {
          const changes = detectIndexingChanges(report, history);
          if (changes.length > 0) {
            console.warn(`[Orchestrator] âš  ${changes.length} indexing changes detected`);
            report.changes = changes;
          }
        }
      }

      return report;
    } catch (error) {
      console.warn('[Orchestrator] Indexing inspection failed:', error.message);
      return null;
    }
  }

  /**
   * Run data lifecycle management (rollups + purging)
   */
  async runLifecycle(params) {
    try {
      const { runLifecycle } = await import('../storage/data-lifecycle.mjs');
      return await runLifecycle(this.env, params);
    } catch (error) {
      console.warn('[Orchestrator] Lifecycle failed:', error.message);
      return null;
    }
  }

  /**
   * Run a backfill iteration
   */
  async runBackfill(params) {
    try {
      const { runBackfillIteration } = await import('../extractors/backfill-manager.mjs');
      return await runBackfillIteration(this.env, params);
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
  async runShopifyExtraction() {
    try {
      const { extractShopifyData } = await import('../extractors/shopify.mjs');
      const { captureSnapshot, getPreviousSnapshot } = await import('../storage/shopify-snapshots.mjs');
      const { diffSnapshots } = await import('../analysis/content-differ.mjs');

      const shopifyData = await extractShopifyData(this.env);
      if (!shopifyData) {
        console.log('[Orchestrator] âŠ˜ Shopify not configured, skipped');
        return null;
      }

      // Capture today's snapshot
      const today = new Date().toISOString().split('T')[0];
      const snapshotMeta = await captureSnapshot(shopifyData, this.env, { date: today });

      // Diff against previous snapshot for change detection
      let contentDiff = null;
      if (snapshotMeta) {
        const { getSnapshot } = await import('../storage/shopify-snapshots.mjs');
        const currentSnapshot = await getSnapshot(today, this.env);
        const previousSnapshot = await getPreviousSnapshot(today, this.env);

        if (previousSnapshot && currentSnapshot) {
          contentDiff = diffSnapshots(previousSnapshot, currentSnapshot);
          if (contentDiff.summary.totalChanges > 0) {
            console.log(`[Orchestrator] ðŸ“ Shopify content changes: ${contentDiff.summary.totalChanges} (${contentDiff.summary.highSeverityCount} high severity)`);
          }
        }
      }

      // Record extraction status
      if (this.env.KV_ANALYTICS) {
        await this._kvPut('extraction:last:shopify', JSON.stringify({
          timestamp: new Date().toISOString(),
          products: shopifyData.products?.length || 0,
          collections: shopifyData.collections?.length || 0,
          pages: shopifyData.pages?.length || 0,
          blogPosts: shopifyData.blogPosts?.length || 0,
          changesDetected: contentDiff?.summary?.totalChanges || 0,
        }));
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
  async runImprovementTracking(extractedData, consolidatedData) {
    try {
      const contentDiff = extractedData?.shopifyContentDiff;
      if (!contentDiff?.changes?.length) return null;

      const { processContentChanges } = await import('../feedback/improvement-records.mjs');

      // Load recently completed recommendations for URL matching
      let completedRecs = [];
      try {
        const { createActionTracker } = await import('./action-tracker.mjs');
        const tracker = createActionTracker(this.env);
        const active = await tracker.getActiveRecommendations();
        completedRecs = (active || []).filter(r => r.status === 'completed');
      } catch { /* no-op â€” recs linking is optional */ }

      const result = await processContentChanges(contentDiff, consolidatedData, this.env, {
        completedRecommendations: completedRecs,
      });

      if (result.created > 0) {
        console.log(`[Orchestrator] âœ“ Created ${result.created} improvement records (${result.skipped} low-severity skipped)`);
      }

      return result;
    } catch (error) {
      console.warn('[Orchestrator] Improvement tracking failed:', error.message);
      return null;
    }
  }

  async runConsolidation(extractedData) {
    const { consolidateData } = await import('../consolidation/consolidator.mjs');
    return consolidateData(extractedData);
  }

  async runDeepAnalysis(consolidatedData) {
    try {
      const [clusterModule, scorerModule, trendModule] = await Promise.all([
        import('../analysis/keyword-clusters.mjs'),
        import('../analysis/opportunity-scorer.mjs'),
        import('../analysis/trend-detector.mjs')
      ]);

      // Get basic clusters using existing logic
      const clusters = clusterModule.clusterKeywords(consolidatedData);
      const opportunities = scorerModule.scoreOpportunities(consolidatedData);
      const trends = trendModule.detectTrends(consolidatedData);

      // Try AI Engine for enhanced semantic clustering
      const aiEngine = await this.getAiEngineClient();
      const aiClusters = await aiEngine.clusterKeywords(
        consolidatedData.queries?.map(q => q.query) || [],
        {
          maxClusters: 10,
          minClusterSize: 3,
          context: {
            siteUrl: this._getSiteUrl(),
            industry: consolidatedData.metadata?.industry
          }
        }
      );

      if (aiClusters) {
        // Merge AI clusters with existing clusters
        clusters.aiEnhanced = true;
        clusters.semanticClusters = aiClusters;
        console.log(`[Orchestrator] âœ“ AI-enhanced semantic clustering: ${aiClusters.length} semantic clusters`);
      }

      console.log(`[Orchestrator] âœ“ Deep analysis complete â€” ${clusters.stats.clusterCount} clusters, ${opportunities.stats.scoredKeywords} scored keywords, ${trends.stats.alertCount} alerts`);

      // Store intelligence for dashboard visualization (Phase 4)
      await this.storeIntelligenceForDashboard(consolidatedData, clusters, opportunities, trends);

      return { clusters, opportunities, trends };
    } catch (error) {
      console.error('[Orchestrator] Deep analysis failed:', error);
      return null; // Don't break the workflow
    }
  }

  async runPredictiveAnalysis() {
    try {
      const { createPredictiveAnalyticsService } = await import('./predictive-analytics.mjs');
      const predictiveService = createPredictiveAnalyticsService(this.env);
      const result = await predictiveService.analyzeTrends({ days: 30, forecastDays: 7 });

      if (result.error) {
        console.warn('[Orchestrator] Predictive analysis skipped:', result.error);
        return null;
      }

      // Store predictions for historical tracking
      try {
        await predictiveService.storePredictions(result, { workflow: 'full-analytics' });
      } catch (storeError) {
        console.warn('[Orchestrator] Failed to store predictions:', storeError.message);
      }

      // Store to well-known KV key so the cockpit can read forecasts
      try {
        const toStore = {
          ...result,
          generatedAt: new Date().toISOString()
        };
        await this._kvPut(
          'latest-predictions',
          JSON.stringify(toStore),
          { expirationTtl: 86400 * 7 }
        );
      } catch (kvErr) {
        console.warn('[Orchestrator] Failed to store predictions to KV:', kvErr.message);
      }

      console.log(`[Orchestrator] âœ“ Predictive analysis complete â€” ${result.opportunities?.length || 0} opportunities identified`);
      return result;
    } catch (error) {
      console.error('[Orchestrator] Predictive analysis failed:', error);
      return null; // Don't break the workflow
    }
  }

  async runAnalysis(consolidatedData, predictions = null, intelligence = null, extras = {}) {
    const { generateRecommendations, createTrackedRecommendations } = await import('./recommendation-engine-v2.mjs');
    const { deduplicateRecommendations } = await import('./recommendation-dedup.mjs');
    const { loadLearningMemory } = await import('../feedback/quality-scorer.mjs');
    const { enrichWithLearningContext } = await import('../feedback/learning-context.mjs');

    // Enrich consolidated data with all analysis intelligence
    let enrichedData = { ...consolidatedData };

    if (predictions) {
      enrichedData.predictions = predictions.predictions;
      enrichedData.predictedTrends = predictions.trends;
      enrichedData.predictedOpportunities = predictions.opportunities;
    }

    if (intelligence) {
      enrichedData.keywordClusters = intelligence.clusters;
      enrichedData.scoredOpportunities = intelligence.opportunities;
      enrichedData.trendAnalysis = intelligence.trends;
    }

    // Phase 17: Inject indexing inspection data
    if (extras.indexing) {
      enrichedData.indexingResults = extras.indexing;
      console.log(`[Orchestrator] âœ“ Indexing data injected (${extras.indexing.inspected || 0} URLs inspected)`);
    }

    // Phase 17: Inject anomaly detection data
    if (extras.anomalies?.anomalies?.length > 0) {
      enrichedData.anomalyResults = extras.anomalies;
      console.log(`[Orchestrator] âœ“ Anomaly data injected (${extras.anomalies.stats?.total || 0} anomalies)`);
    }

    // Phase 17: Inject keyword intent classification
    if (extras.intentAnalysis) {
      enrichedData.keywordIntents = extras.intentAnalysis;
      console.log(`[Orchestrator] âœ“ Keyword intent data injected (${extras.intentAnalysis.totalClassified || 0} queries classified)`);
    }

    // Phase 17: Inject SERP competitive analysis
    if (extras.serpAnalysis) {
      enrichedData.serpCompetition = extras.serpAnalysis;
      console.log(`[Orchestrator] âœ“ SERP competitive data injected (mode: ${extras.serpAnalysis.mode})`);
    }

    // Inject PageSpeed / Core Web Vitals data
    if (extras.pageSpeed?.pages?.length) {
      enrichedData.pageSpeedResults = extras.pageSpeed;
      console.log(`[Orchestrator] âœ“ PageSpeed data injected (${extras.pageSpeed.pages.length} pages, avg score ${extras.pageSpeed.summary.avgPerformanceScore}/100)`);
    } else {
      // Try loading from KV if not freshly run
      try {
        const cached = await this._kvGet('latest-pagespeed', 'json');
        if (cached?.pages?.length) {
          enrichedData.pageSpeedResults = cached;
          console.log(`[Orchestrator] âœ“ PageSpeed data loaded from cache (${cached.pages.length} pages)`);
        }
      } catch { /* non-critical */ }
    }

    // Inject backlink/authority analysis
    if (extras.backlinks && !extras.backlinks.error) {
      enrichedData.backlinkAnalysis = extras.backlinks;
      console.log(`[Orchestrator] âœ“ Backlink data injected (mode: ${extras.backlinks.mode}, authority: ${extras.backlinks.estimatedAuthority})`);
    }

    // Phase 5: Inject learning memory into prompt context
    try {
      const learningMemory = await loadLearningMemory(this.env);
      if (learningMemory) {
        enrichedData = enrichWithLearningContext(enrichedData, learningMemory);
        console.log('[Orchestrator] âœ“ Learning memory injected into AI prompt context');
      }
    } catch (err) {
      console.warn('[Orchestrator] Learning memory load failed:', err.message);
    }

    // WS3: Inject improvement patterns into prompt context
    try {
      const { enrichWithImprovementPatterns } = await import('../feedback/learning-context.mjs');
      const { buildPatternPromptSection } = await import('../feedback/improvement-patterns.mjs');
      const patternsData = await this._kvGet('improvement-patterns', 'json');
      if (patternsData?.patterns?.length) {
        const section = buildPatternPromptSection(patternsData);
        enrichedData = enrichWithImprovementPatterns(enrichedData, section);
        console.log(`[Orchestrator] âœ“ Improvement patterns injected (${patternsData.patterns.length} patterns)`);
      }
    } catch (err) {
      console.warn('[Orchestrator] Improvement patterns load failed:', err.message);
    }

    // Phase 11: Inject content audit for page-specific title/description recommendations
    try {
      const contentAudit = await this._kvGet('latest-content-audit', 'json');
      if (contentAudit?.pages?.length) {
        enrichedData.contentAudit = contentAudit;
        console.log(`[Orchestrator] âœ“ Content audit injected (${contentAudit.pages.length} pages)`);
      }
    } catch (err) {
      console.warn('[Orchestrator] Content audit load failed:', err.message);
    }

    // Generate structured recommendations via AI
    const aiResult = await generateRecommendations(enrichedData, this.env);

    // Load prior recommendation batches for dedup
    const priorBatches = await this.loadPriorBatches();

    // Deduplicate: skip acted-on, escalate ignored, merge overlapping
    const { recommendations: dedupedRecs, stats: dedupStats } = deduplicateRecommendations(
      aiResult.recommendations,
      priorBatches
    );

    console.log(`[Orchestrator] Dedup: ${dedupStats.total} â†’ ${dedupStats.kept} kept, ${dedupStats.escalated} escalated, ${dedupStats.skipped} skipped, ${dedupStats.merged} merged`);

    // Add tracking metadata
    const trackedRecommendations = createTrackedRecommendations(
      { recommendations: dedupedRecs },
      consolidatedData
    );

    // Store recommendations for tracking
    await this.storeRecommendations(trackedRecommendations, consolidatedData);

    const analysisResult = {
      recommendations: trackedRecommendations,
      predictions: predictions || null,
      model: aiResult.model || this.env.AI_PROVIDER || 'openai',
      provider: aiResult.provider,
      generatedAt: aiResult.timestamp || new Date().toISOString(),
      dataPeriod: consolidatedData.period,
      aiMetadata: aiResult.metadata,
      dedupStats
    };

    // Store AI result for dashboard visualization (Phase 4)
    await this.storeAIResultForDashboard(analysisResult);

    // Phase 17: Store intent + SERP data for dashboard visualization
    await this.storePhase17DataForDashboard(extras);

    return analysisResult;
  }

  /**
   * Phase 17: Classify keyword intent for all queries (zero API cost)
   */
  async runIntentClassification(consolidatedData) {
    try {
      // Try AI Engine first for enhanced classification
      const aiEngine = await this.getAiEngineClient();
      const queries = consolidatedData?.gsc?.queries || consolidatedData?.queries || [];
      const aiResult = await aiEngine.classifyIntents(
        queries.map(q => q.query),
        {
          siteUrl: this._getSiteUrl(),
          industry: consolidatedData.metadata?.industry,
          targetAudience: consolidatedData.metadata?.audience
        }
      );

      if (aiResult && aiResult.length > 0) {
        console.log(`[Orchestrator] âœ“ AI Engine intent classification: ${aiResult.length} queries enhanced`);
        // Merge AI results with existing data structure
        return this.mergeIntentResults(consolidatedData, aiResult);
      }

      // Fallback to existing classification logic
      const { classifyAllQueries } = await import('./keyword-intent.mjs');
      const result = classifyAllQueries(consolidatedData);

      console.log(`[Orchestrator] âœ“ Keyword intent classification: ${result.totalClassified} queries â€” ` +
        `${result.distribution.transactional}T/${result.distribution.commercial}C/${result.distribution.informational}I/${result.distribution.navigational}N`);

      return result;
    } catch (error) {
      console.warn('[Orchestrator] Keyword intent classification failed:', error.message);
      return null;
    }
  }

  /**
   * Phase 17: Run SERP competitive analysis
   */
  async runSERPAnalysis(consolidatedData, intentAnalysis) {
    try {
      const { analyzeSERPCompetition } = await import('../extractors/serp-analyzer.mjs');
      const result = await analyzeSERPCompetition(consolidatedData, intentAnalysis, this.env);

      const featureCount = result.serpFeatures?.length || 0;
      const gapCount = result.contentGaps?.length || 0;
      console.log(`[Orchestrator] âœ“ SERP analysis (${result.mode}): ${featureCount} feature opportunities, ${gapCount} content gaps`);

      return result;
    } catch (error) {
      console.warn('[Orchestrator] SERP analysis failed:', error.message);
      return null;
    }
  }

  /**
   * AI Engine: Generate content rewrites for audited pages
   * Uses AI Engine to produce AI-powered title, description, and H2 improvements
   * for top pages, stored to KV for dashboard display.
   */
  async runContentRewrites(consolidatedData) {
    try {
      const aiEngine = await this.getAiEngineClient();
      if (!aiEngine.enabled) {
        console.log('[Orchestrator] Content rewrites skipped â€” AI Engine not available');
        return null;
      }

      // Load content audit
      const contentAudit = await this._kvGet('latest-content-audit', 'json');
      if (!contentAudit?.pages?.length) {
        console.log('[Orchestrator] Content rewrites skipped â€” no content audit data');
        return null;
      }

      const gsc = consolidatedData.gsc || consolidatedData.gscData || {};
      const qpMap = gsc.queryPageMap || gsc.queryPages || [];

      // Build page payloads for the top pages (by GSC data volume)
      const pages = contentAudit.pages
        .map(p => {
          const url = p.url || '';
          const matchingQueries = qpMap.filter(r => r.page === url)
            .sort((a, b) => b.impressions - a.impressions);
          const score = matchingQueries.reduce((s, r) => s + (r.impressions || 0) + (r.clicks || 0) * 10, 0);
          return {
            url,
            title: p.elements?.title || p.title || '',
            description: p.elements?.metaDescription || p.description || '',
            h1: p.elements?.h1s?.[0] || p.h1 || '',
            wordCount: p.elements?.wordCount || 0,
            h2s: (p.elements?.h2s || []).slice(0, 5),
            targetKeywords: matchingQueries.slice(0, 5).map(q => q.query),
            score
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 15); // Top 15 pages

      if (pages.length === 0) {
        console.log('[Orchestrator] Content rewrites skipped â€” no pages with enough data');
        return null;
      }

      const result = await aiEngine.rewriteContent(pages, {
        siteUrl: this._getSiteUrl() || '',
        mode: 'production'
      });

      if (result) {
        // Normalize rewrite fields to plain strings BEFORE storing to KV
        // AI Engine may return { suggested: "...", reasoning: "..." } objects
        const rawRewrites = result.rewrites || result.pages || (Array.isArray(result) ? result : []);
        
        // CRITICAL FIX: Pair each rewrite with original page data by INDEX
        // AI Engine should return rewrites in same order as pages sent
        const normalizedRewrites = Array.isArray(rawRewrites)
          ? rawRewrites.map((rw, idx) => {
              const originalPage = pages[idx]; // Get page by same index
              
              return {
                ...rw,
                // ALWAYS use original page title/description (most reliable)
                originalTitle: (originalPage?.title) || _rwStr(rw.originalTitle) || _rwStr(rw.currentTitle) || '',
                currentTitle: (originalPage?.title) || _rwStr(rw.currentTitle) || _rwStr(rw.originalTitle) || '',
                originalDescription: (originalPage?.description) || _rwStr(rw.originalDescription) || _rwStr(rw.currentDescription) || '',
                currentDescription: (originalPage?.description) || _rwStr(rw.currentDescription) || _rwStr(rw.originalDescription) || '',
                title: _rwStr(rw.title) || _rwStr(rw.suggested) || _rwStr(rw.rewrite),
                description: _rwStr(rw.description) || _rwStr(rw.suggestedDescription) || _rwStr(rw.suggestedMeta) || '',
                reasoning: _rwStr(rw.reasoning) || _rwStr(rw.reason) || '',
                url: rw.url || (originalPage?.url) || ''
              };
            })
          : [];

        // Store pages reference for fallback
        const simplifiedPages = pages.map(p => ({
          url: p.url,
          title: p.title,
          description: p.description
        }));

        // Store rewrites for dashboard
        await this._kvPut('latest-content-rewrites', JSON.stringify({
          rewrites: normalizedRewrites,
          pages: simplifiedPages,
          generatedAt: new Date().toISOString(),
          pagesProcessed: pages.length,
          aiEnhanced: true
        }), { expirationTtl: 86400 * 7 });

        console.log(`[Orchestrator] âœ“ AI content rewrites: ${normalizedRewrites.length} pages enhanced`);
      }

      return result;
    } catch (error) {
      console.warn('[Orchestrator] Content rewrites failed:', error.message);
      return null;
    }
  }

  /**
   * Run PageSpeed Insights audit for top pages.
   * Uses Google's free PSI API to get Core Web Vitals + performance scores.
   */
  async runPageSpeedAudit(consolidatedData) {
    let result;
    try {
      const { runPageSpeedAudit } = await import('../extractors/pagespeed.mjs');

      // Pick top pages by clicks OR impressions (pages that appear in search need optimization too)
      const pages = consolidatedData?.gsc?.pages || [];
      let topUrls = pages
        .filter(p => p.page && (p.clicks || 0) > 0)
        .sort((a, b) => (b.clicks || 0) - (a.clicks || 0))
        .slice(0, 5)
        .map(p => p.page);

      // If no clicked pages, include pages with impressions (they still need optimization)
      if (topUrls.length === 0) {
        topUrls = pages
          .filter(p => p.page && (p.impressions || 0) > 0)
          .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
          .slice(0, 5)
          .map(p => p.page);
      }

      if (topUrls.length === 0) {
        // No pages with clicks or impressions â€” try cached data
        const cached = await this._kvGet('latest-consolidated', 'json');
        const cachedPages = cached?.gsc?.pages || cached?.gscData?.pages || cached?.pages || [];
        if (cachedPages.length > 0) {
          topUrls = cachedPages
            .filter(p => p.page && (p.impressions || 0) > 0)
            .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
            .slice(0, 5)
            .map(p => p.page || p.url);
          console.log(`[Orchestrator] PageSpeed: using ${topUrls.length} pages from cached data`);
        }
      }

      if (topUrls.length === 0) {
        // No pages with clicks or impressions â€” fall back to site URL homepage
        let siteUrl = this._getSiteUrl() || '';
        // Convert GSC property identifiers to real URLs
        // sc-domain:example.com â†’ https://example.com
        if (siteUrl.startsWith('sc-domain:')) {
          siteUrl = 'https://' + siteUrl.replace('sc-domain:', '');
        }
        if (siteUrl && siteUrl.startsWith('http')) {
          console.log(`[Orchestrator] PageSpeed: no pages with clicks/impressions â€” auditing site homepage: ${siteUrl}`);
          topUrls.push(siteUrl);
        } else {
          // No SITE_URL available â€” skip PageSpeed audit
          console.warn('[Orchestrator] PageSpeed: no SITE_URL available â€” cannot determine homepage URL. Skipping.');
        }
      }

      result = await runPageSpeedAudit(topUrls, {
        apiKey: this.env.PAGESPEED_API_KEY || null,
        strategy: 'mobile',
        concurrency: 2,
        timeout: 30000
      });

      if (result.successfulPages > 0) {
        console.log(`[Orchestrator] âœ“ PageSpeed audit: ${result.successfulPages} pages â€” avg score ${result.summary.avgPerformanceScore}/100, CWV: ${result.summary.cwvPassing} pass / ${result.summary.cwvFailing} fail`);
      } else {
        console.warn(`[Orchestrator] PageSpeed audit returned 0 successful pages. Errors: ${JSON.stringify(result.errors)}`);
      }

    } catch (error) {
      console.warn('[Orchestrator] PageSpeed audit failed:', error.message);
      // Return error result instead of null so the system knows the audit was attempted
      result = {
        pages: [],
        errors: [{ url: 'system', error: error.message }],
        summary: { avgPerformanceScore: 0, cwvPassing: 0, cwvFailing: 0, topIssues: [] },
        auditedAt: new Date().toISOString(),
        strategy: 'mobile',
        totalPages: 0,
        successfulPages: 0,
        failedPages: 1,
        apiError: error.message
      };
    }

    // Always store the result, whether success or error
    try {
      await this._kvPut('latest-pagespeed', JSON.stringify(result), {
        expirationTtl: result.successfulPages > 0 ? 86400 * 3 : 86400 * 1
      });
    } catch (kvErr) {
      console.error('[Orchestrator] PageSpeed KV write failed:', kvErr.message);
    }

    // Append slim snapshot to rolling history (30 entries, 90-day TTL)
    if (result.successfulPages > 0) {
      try {
        await AnalyticsOrchestrator.appendHistory(this.env, result, this._tenant);
      } catch (histErr) {
        console.warn('[Orchestrator] PageSpeed history append failed:', histErr.message);
      }
    }

    return result;
  }

  /**
   * Run backlink/authority analysis.
   * Uses Ahrefs/Moz if configured, otherwise estimates from GSC data.
   */
  async runBacklinkAnalysis(consolidatedData) {
    try {
      const { analyzeBacklinks } = await import('../extractors/backlinks.mjs');
      const result = await analyzeBacklinks(consolidatedData, this.env);

      if (result && !result.error) {
        // Store latest backlinks
        await this._kvPut('latest-backlinks', JSON.stringify(result), {
          expirationTtl: 86400 * 7
        });

        // Store backlink trend data for sparkline
        await this.storeBacklinkTrend(result);

        console.log(`[Orchestrator] âœ“ Backlink analysis (${result.mode}): authority=${result.estimatedAuthority}, score=${result.authorityScore || result.domainRating || 'N/A'}`);
      }

      return result;
    } catch (error) {
      console.warn('[Orchestrator] Backlink analysis failed:', error.message);
      return null;
    }
  }

  /**
   * Store backlink trend data for historical sparkline visualization.
   * Maintains 90 days of referring domain counts.
   */
  async storeBacklinkTrend(backlinksResult) {
    try {
      const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
      const referringDomains = backlinksResult.referringDomains || 0;

      // Get existing trend data
      const existingTrend = await this._kvGet('backlink-trends', 'json') || {
        dataPoints: [],
        lastUpdated: null
      };

      // Add today's data point
      const newDataPoint = {
        date: today,
        referringDomains: referringDomains,
        authorityScore: backlinksResult.authorityScore || backlinksResult.domainRating || 0
      };

      // Remove old data points (keep only last 90 days)
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - 90);
      const cutoffString = cutoffDate.toISOString().split('T')[0];

      existingTrend.dataPoints = existingTrend.dataPoints.filter(point => point.date >= cutoffString);

      // Add new data point (avoid duplicates for same day)
      const existingIndex = existingTrend.dataPoints.findIndex(point => point.date === today);
      if (existingIndex >= 0) {
        existingTrend.dataPoints[existingIndex] = newDataPoint;
      } else {
        existingTrend.dataPoints.push(newDataPoint);
      }

      // Sort by date
      existingTrend.dataPoints.sort((a, b) => a.date.localeCompare(b.date));
      existingTrend.lastUpdated = new Date().toISOString();

      // Store updated trend data
      await this._kvPut('backlink-trends', JSON.stringify(existingTrend), {
        expirationTtl: 86400 * 100 // Keep for ~100 days
      });

    } catch (error) {
      console.warn('[Orchestrator] Failed to store backlink trend:', error.message);
    }
  }

  /**
   * Generate content briefs from identified gaps and opportunities.
   */
  async runContentBriefGeneration(consolidatedData, intelligence, intentAnalysis, serpAnalysis) {
    try {
      const { generateContentBriefs } = await import('../analysis/content-briefs.mjs');

      // Load content audit if available
      let contentAudit = null;
      try {
        contentAudit = await this._kvGet('latest-content-audit', 'json');
      } catch { /* not critical */ }

      const result = generateContentBriefs(
        consolidatedData,
        intelligence,
        intentAnalysis,
        serpAnalysis,
        contentAudit,
        { maxBriefs: 10, siteUrl: this._getSiteUrl() || '' }
      );

      if (result.briefs.length > 0) {
        await this._kvPut('latest-content-briefs', JSON.stringify(result), {
          expirationTtl: 86400 * 7
        });
        console.log(`[Orchestrator] âœ“ Content briefs: ${result.briefs.length} briefs generated (traffic potential: +${result.summary.estimatedTotalTrafficPotential} clicks)`);
      }

      return result;
    } catch (error) {
      console.warn('[Orchestrator] Content brief generation failed:', error.message);
      return null;
    }
  }

  /**
   * Phase 17: Store intent, SERP, indexing, anomaly data for dashboard
   */
  async storePhase17DataForDashboard(extras) {
    try {
      const ttl = { expirationTtl: 86400 * 7 };
      const stores = [];
      if (extras.intentAnalysis) {
        stores.push(this._kvPut('latest-intent-analysis', JSON.stringify(extras.intentAnalysis), ttl));
      }
      if (extras.serpAnalysis) {
        stores.push(this._kvPut('latest-serp-analysis', JSON.stringify(extras.serpAnalysis), ttl));
      }
      if (extras.indexing) {
        stores.push(this._kvPut('latest-indexing', JSON.stringify(extras.indexing), ttl));
      }
      if (extras.anomalies) {
        stores.push(this._kvPut('latest-anomalies', JSON.stringify(extras.anomalies), ttl));
      }
      if (stores.length > 0) await Promise.allSettled(stores);
    } catch (error) {
      console.warn('[Orchestrator] Phase 17 data storage failed:', error.message);
    }
  }

  /**
   * Phase 5: Detect anomalies by comparing current data to previous cycle
   */
  async runAnomalyDetection(consolidatedData) {
    try {
      const { detectAnomalies, storeAnomalies } = await import('../feedback/anomaly-detector.mjs');

      // Load previous cycle's consolidated data for comparison
      let previousData = null;
      try {
        previousData = await this._kvGet('previous-consolidated', 'json');
      } catch { /* first run â€” no previous data */ }

      const result = detectAnomalies(consolidatedData, previousData);

      // Enhance anomalies with AI-powered root-cause analysis
      if (result.anomalies.length > 0) {
        console.log(`[Orchestrator] âš  ${result.stats.total} anomalies detected (${result.stats.critical} critical, ${result.stats.warning} warning)`);

        // Try AI Engine for enhanced diagnosis
        const aiEngine = await this.getAiEngineClient();
        const aiDiagnosis = await aiEngine.diagnoseAnomalies(
          result.anomalies,
          {
            currentClicks: consolidatedData.totalClicks,
            currentImpressions: consolidatedData.totalImpressions,
            previousClicks: previousData?.totalClicks,
            previousImpressions: previousData?.totalImpressions
          }
        );

        if (aiDiagnosis) {
          // Merge AI diagnosis into anomalies
          result.anomalies = result.anomalies.map((anomaly, index) => ({
            ...anomaly,
            aiDiagnosis: aiDiagnosis[index] || null,
            aiEnhanced: true
          }));
          console.log(`[Orchestrator] âœ“ AI-enhanced anomaly diagnosis completed`);
        }

        await storeAnomalies(result.anomalies, this.env);
      }

      // Rotate: current becomes previous for next cycle
      try {
        await this._kvPut(
          'previous-consolidated',
          JSON.stringify(consolidatedData),
          { expirationTtl: 86400 * 14 }
        );
      } catch { /* non-critical */ }

      return result;
    } catch (error) {
      console.warn('[Orchestrator] Anomaly detection failed:', error.message);
      return { anomalies: [], stats: { total: 0 } };
    }
  }

  /**
   * Phase 5: Run the feedback loop â€” impact measurements + quality scoring + learning memory
   */
  async runFeedbackLoop(consolidatedData) {
    try {
      const { runScheduledMeasurements } = await import('../feedback/impact-tracker.mjs');
      const { computeQualityScores, storeLearningMemory } = await import('../feedback/quality-scorer.mjs');
      const { createActionTracker } = await import('./action-tracker.mjs');

      // 0. Auto-expire stale recommendations (21 days without action)
      const tracker = createActionTracker(this.env);
      const expiry = await tracker.autoExpireStale(21);
      if (expiry.expired > 0) {
        console.log(`[Orchestrator] âœ“ Auto-expired ${expiry.expired} stale recommendations`);
      }

      // 1. Run any pending impact measurements (recommendations)
      const measurements = await runScheduledMeasurements(consolidatedData, this.env);
      if (measurements.measured > 0) {
        console.log(`[Orchestrator] âœ“ Measured impact for ${measurements.measured} recommendations`);
      }

      // 1b. Run pending improvement record measurements (content changes)
      let improvementMeasurements = { measured: 0 };
      try {
        const { measureImprovementRecords } = await import('../feedback/improvement-records.mjs');
        improvementMeasurements = await measureImprovementRecords(consolidatedData, this.env);
        if (improvementMeasurements.measured > 0) {
          console.log(`[Orchestrator] âœ“ Measured impact for ${improvementMeasurements.measured} content changes`);
        }
      } catch (err) {
        console.warn('[Orchestrator] Improvement measurement failed:', err.message);
      }

      // 1c. Run pattern detection on measured improvement records
      let patterns = null;
      try {
        const { loadImpactSummaries, detectImprovementPatterns } = await import('../feedback/improvement-patterns.mjs');
        const summaries = await loadImpactSummaries(this.env, { days: 90 });
        if (summaries.length > 0) {
          patterns = detectImprovementPatterns(summaries);
          if (patterns.patterns.length > 0) {
            console.log(`[Orchestrator] âœ“ Detected ${patterns.patterns.length} improvement patterns`);
          }
          // Store patterns for dashboard + prompt injection
          await this._kvPut('improvement-patterns', JSON.stringify(patterns), {
            expirationTtl: 86400 * 7
          });
        }
      } catch (err) {
        console.warn('[Orchestrator] Pattern detection failed:', err.message);
      }

      // 2. Compute quality scores and update learning memory
      const quality = await computeQualityScores(this.env, { days: 90 });
      await storeLearningMemory(quality.learningMemory, this.env);
      console.log('[Orchestrator] âœ“ Learning memory updated');

      return { measurements, improvementMeasurements, patterns, quality, expiry };
    } catch (error) {
      console.warn('[Orchestrator] Feedback loop failed:', error.message);
      return null;
    }
  }

  async loadPriorBatches() {
    try {
      const list = await this._historyList({ prefix: 'recommendations:', limit: 10 });
      const batches = [];
      for (const key of list.keys) {
        const batch = await this._historyGet(key.name, 'json');
        if (batch) batches.push(batch);
      }
      return batches;
    } catch (error) {
      console.warn('[Orchestrator] Failed to load prior batches for dedup:', error.message);
      return [];
    }
  }

  async storeRecommendations(recommendations, consolidatedData) {
    try {
      const recommendationBatch = {
        id: `batch-${Date.now()}`,
        recommendations,
        consolidatedDataId: consolidatedData.id || `data-${Date.now()}`,
        createdAt: new Date().toISOString(),
        status: 'active'
      };

      await this._historyPut(
        `recommendations:${recommendationBatch.id}`,
        JSON.stringify(recommendationBatch),
        { expirationTtl: 86400 * 90 } // 90 days
      );

      console.log(`[Orchestrator] Stored ${recommendations.length} recommendations for tracking`);
    } catch (error) {
      console.error('[Orchestrator] Failed to store recommendations:', error);
    }
  }

  /**
   * Store intelligence results in KV_ANALYTICS for dashboard visualization (Phase 4)
   */
  async storeIntelligenceForDashboard(consolidatedData, clusters, opportunities, trends) {
    try {
      const ttl = { expirationTtl: 86400 * 7 }; // 7 days
      await Promise.all([
        this._kvPut('latest-consolidated', JSON.stringify(consolidatedData), ttl),
        this._kvPut('latest-clusters', JSON.stringify(clusters), ttl),
        this._kvPut('latest-opportunities', JSON.stringify(opportunities), ttl),
        this._kvPut('latest-trends', JSON.stringify(trends), ttl)
      ]);
    } catch (error) {
      console.warn('[Orchestrator] Failed to store intelligence for dashboard:', error.message);
    }
  }

  /**
   * Store AI analysis result in KV_ANALYTICS for dashboard visualization (Phase 4)
   */
  async storeAIResultForDashboard(analysisResult) {
    try {
      await this._kvPut(
        'latest-ai-result',
        JSON.stringify(analysisResult),
        { expirationTtl: 86400 * 7 } // 7 days
      );
    } catch (error) {
      console.warn('[Orchestrator] Failed to store AI result for dashboard:', error.message);
    }
  }

  async runNotifications(analysis, consolidatedData, contacts) {
    if (!analysis && !consolidatedData) {
      console.warn('[Orchestrator] No analysis or data available for notifications, skipping');
      return null;
    }

    const { dispatchNotifications, parseContactsFromEnv } = await import('../notifications/index.js');

    const notificationContacts = contacts || parseContactsFromEnv(this.env);
    const contactConfig = {
      email: {
        enabled: this.env.NOTIFY_EMAIL === 'true',
        recipient: this.env.WEBMASTER_EMAIL
      },
      whatsapp: {
        enabled: this.env.NOTIFY_WHATSAPP === 'true',
        phoneNumber: this.env.WEBMASTER_WHATSAPP
      },
      slack: {
        enabled: this.env.NOTIFY_SLACK === 'true',
        webhookUrl: this.env.SLACK_WEBHOOK_URL,
        channel: this.env.SLACK_CHANNEL
      },
      // Thread branding + email identity from customer config (if available)
      branding: this._customerConfig?.branding || {},
      emailIdentity: this._customerConfig?.email || {},
    };

    const recommendations = analysis?.recommendations || [];
    return await dispatchNotifications(this.env, recommendations, consolidatedData || {}, contactConfig);
  }

  async getWorkflowStatus(workflowId) {
    // Simple implementation - in a real system this would track running workflows
    return { status: 'unknown', workflowId };
  }

  async cancelWorkflow(workflowId) {
    // Simple implementation
    return { cancelled: true, workflowId };
  }

  /**
   * Merge AI Engine intent results with existing data structure
   */
  mergeIntentResults(consolidatedData, aiClassifications) {
    // Create enhanced result structure
    const result = {
      totalClassified: aiClassifications.length,
      distribution: {
        transactional: 0,
        commercial: 0,
        informational: 0,
        navigational: 0
      },
      classifications: [],
      aiEnhanced: true
    };

    // Map AI classifications to our expected format
    aiClassifications.forEach((classification, index) => {
      const intent = classification.intent || classification.category || 'informational';
      const confidence = classification.confidence || classification.score || 0.8;

      // Count distribution
      if (intent.toLowerCase().includes('transactional')) result.distribution.transactional++;
      else if (intent.toLowerCase().includes('commercial')) result.distribution.commercial++;
      else if (intent.toLowerCase().includes('navigational')) result.distribution.navigational++;
      else result.distribution.informational++;

      result.classifications.push({
        query: consolidatedData.queries?.[index]?.query || classification.query,
        intent: intent,
        confidence: confidence,
        reasoning: classification.reasoning || classification.explanation,
        aiEnhanced: true
      });
    });

    return result;
  }
}

export function createAnalyticsOrchestrator(env, customerConfig, tenant) {
  return new AnalyticsOrchestrator(env, customerConfig, tenant);
}