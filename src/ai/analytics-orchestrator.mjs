import { TTL } from '../config/ttl.mjs';
import { stampConsolidatedPayload } from '../config/consolidated-cache.mjs';
import {
  runExtraction as _runExtraction,
  runQuickExtraction as _runQuickExtraction,
  runIndexingInspection as _runIndexingInspection,
  runLifecycle as _runLifecycle,
  runBackfill as _runBackfill,
  runShopifyExtraction as _runShopifyExtraction,
  runImprovementTracking as _runImprovementTracking,
} from './orchestrator-extraction.mjs';
import {
  runContentRewrites as _runContentRewrites,
  runPageSpeedAudit as _runPageSpeedAudit,
  runBacklinkAnalysis as _runBacklinkAnalysis,
  storeBacklinkTrend as _storeBacklinkTrend,
  runContentBriefGeneration as _runContentBriefGeneration,
} from './orchestrator-content.mjs';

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
    const _put = tenant
      ? (k, v, o) => tenant.kvPut(k, v, o)
      : (k, v, o) => env.KV_ANALYTICS.put(k, v, o);
    const existing = (await _get(historyKey, 'json')) || [];
    const snapshot = {
      auditedAt: result.auditedAt,
      strategy: result.strategy,
      avgScore: result.summary?.avgPerformanceScore || 0,
      pages: (result.pages || []).map((p) => ({
        url: p.url,
        score: p.performanceScore,
        lcp: p.cwv?.lcp?.value ?? null,
        inp: p.cwv?.inp?.value ?? null,
        cls: p.cwv?.cls?.value ?? null,
        fcp: p.cwv?.fcp?.value ?? null,
      })),
    };
    existing.push(snapshot);
    // Keep last 30 entries
    const trimmed = existing.slice(-30);
    await _put(historyKey, JSON.stringify(trimmed), {
      expirationTtl: TTL.PROGRESS_HISTORY,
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
    if (this._tenant) {
      return this._tenant.kvGet(key, type);
    }
    return this.env.KV_ANALYTICS.get(key, type);
  }

  /**
   * Tenant-scoped KV put. Uses tenant prefix if available, else raw env.
   */
  async _kvPut(key, value, options) {
    if (this._tenant) {
      return this._tenant.kvPut(key, value, options);
    }
    return this.env.KV_ANALYTICS.put(key, value, options);
  }

  /**
   * Tenant-scoped KV_HISTORY get.
   */
  async _historyGet(key, type) {
    if (this._tenant) {
      return this._tenant.historyGet(key, type);
    }
    return this.env.KV_HISTORY.get(key, type);
  }

  /**
   * Tenant-scoped KV_HISTORY put.
   */
  async _historyPut(key, value, options) {
    if (this._tenant) {
      return this._tenant.historyPut(key, value, options);
    }
    return this.env.KV_HISTORY.put(key, value, options);
  }

  /**
   * Tenant-scoped KV_HISTORY list.
   */
  async _historyList(options) {
    if (this._tenant) {
      return this._tenant.historyList(options);
    }
    return this.env.KV_HISTORY.list(options);
  }

  /**
   * Build the context object passed to extracted helper modules.
   * Contains everything the helpers need without coupling to `this`.
   */
  _ctx() {
    return {
      env: this.env,
      siteUrl: this._getSiteUrl(),
      tenant: this._tenant,
      customerConfig: this._customerConfig,
      kvGet: (key, type) => this._kvGet(key, type),
      kvPut: (key, value, options) => this._kvPut(key, value, options),
      historyGet: (key, type) => this._historyGet(key, type),
      historyPut: (key, value, options) => this._historyPut(key, value, options),
      historyList: (options) => this._historyList(options),
      getAiEngineClient: () => this.getAiEngineClient(),
    };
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
      const rawParams = params || {};
      const skipPolicyGate = rawParams._skipPolicyGate === true;
      let workflowParams = rawParams;
      if (skipPolicyGate) {
        const { _skipPolicyGate: _ignored, ...rest } = rawParams;
        workflowParams = rest;
      }

      // ── Specialized workflows — direct execution (not enrichment DAGs) ──
      if (workflowName === 'lifecycle') {
        return { lifecycle: await this.runLifecycle(workflowParams) };
      }
      if (workflowName === 'backfill') {
        return { backfill: await this.runBackfill(workflowParams) };
      }
      if (workflowName === 'notification-only') {
        return {
          notify: await this.runNotifications(workflowParams.analysis, workflowParams.contacts),
        };
      }

      // ── Analytics workflows — delegate to modular workflow runner ───────
      // Profiles: full-analytics, quick-analysis, refresh-only, analysis-only,
      //           user-enrichment, intelligence, content (and custom profiles)
      const { executeWorkflow: runWorkflow } = await import('../workflows/workflow-runner.mjs');
      const workflowResult = await runWorkflow(workflowName, {
        env: this.env,
        tenant: this._tenant,
        params: workflowParams,
        customerConfig: this.config,
        _orchestrator: this, // Reuse this instance in step executors
        skipPolicyGate,
      });

      // Map runner result to legacy flat format for backward compatibility.
      // Existing call sites (scheduled-handler, admin-routes, dashboard-actions)
      // expect result.extract, result.consolidate, result.intelligence, etc.
      const mapped = this._mapWorkflowResult(workflowResult);

      // ── Structured pipeline summary ────────────────────────────────
      const failedSteps = workflowResult.steps.filter((s) => s.status === 'error');
      if (failedSteps.length > 0) {
        console.warn(
          `[Orchestrator] ${workflowName} completed with ${failedSteps.length} failed steps in ${workflowResult.totalDurationMs}ms`,
          JSON.stringify(failedSteps.map((s) => ({ id: s.id, error: s.error, ms: s.durationMs })))
        );
      }

      return mapped;
    } catch (error) {
      console.error(`Workflow execution failed: ${workflowName}`, error);
      throw error;
    }
  }

  /**
   * Map a WorkflowResult from the modular runner back to the legacy
   * flat result format that existing call sites expect.
   *
   * @param {import('../workflows/workflow-runner.mjs').WorkflowResult} workflowResult
   * @returns {Object} Legacy flat result with _workflow metadata attached
   */
  _mapWorkflowResult(workflowResult) {
    /** Step ID → legacy result key */
    const STEP_TO_LEGACY = {
      extract: 'extract',
      'extract-quick': 'extract',
      consolidate: 'consolidate',
      'deep-analysis': 'intelligence',
      'anomaly-detection': 'anomalies',
      'predictive-analysis': 'predictions',
      'intent-classification': 'intentAnalysis',
      'serp-analysis': 'serpAnalysis',
      'indexing-inspection': 'indexing',
      'pagespeed-audit': 'pageSpeed',
      'backlink-analysis': 'backlinks',
      'ai-recommendations': 'analyze',
      'content-briefs': 'contentBriefs',
      'content-rewrites': 'contentRewrites',
      'improvement-tracking': 'improvements',
      'feedback-loop': 'feedback',
      notifications: 'notify',
    };

    const result = {};

    // Map step results to legacy keys
    for (const [stepId, data] of Object.entries(workflowResult.data)) {
      const legacyKey = STEP_TO_LEGACY[stepId] || stepId;
      // Include null (step ran but failed) — only exclude undefined (step didn't run)
      if (data !== undefined) {
        result[legacyKey] = data;
      }
    }

    // Extraction errors for legacy consumers
    const extractErrors = workflowResult.errors.filter(
      (e) => e.startsWith('extract:') || e.startsWith('extract-quick:')
    );
    if (extractErrors.length > 0) {
      result.extractionError = extractErrors[0];
    }

    // Analysis errors for legacy consumers
    const analysisErrors = workflowResult.errors.filter((e) => e.startsWith('ai-recommendations:'));
    if (analysisErrors.length > 0) {
      result.analysisError = analysisErrors[0];
    }

    // Attach workflow metadata for callers wanting richer execution info
    result._workflow = {
      profileId: workflowResult.profileId,
      status: workflowResult.status,
      totalDurationMs: workflowResult.totalDurationMs,
      steps: workflowResult.steps,
      errors: workflowResult.errors,
    };

    return result;
  }

  async runExtraction(params) {
    return _runExtraction(this._ctx(), params);
  }

  async runQuickExtraction(params) {
    return _runQuickExtraction(this._ctx(), params);
  }

  /**
   * Run URL Inspection to check indexing status of key pages
   */
  async runIndexingInspection(consolidatedData) {
    return _runIndexingInspection(this._ctx(), consolidatedData);
  }

  /**
   * Run data lifecycle management (rollups + purging)
   */
  async runLifecycle(params) {
    return _runLifecycle(this._ctx(), params);
  }

  /**
   * Run a backfill iteration
   */
  async runBackfill(params) {
    return _runBackfill(this._ctx(), params);
  }

  /**
   * Run Shopify extraction, capture snapshot, and compute content diff.
   * Designed to run in parallel with GSC extraction.
   * Returns null gracefully when Shopify is not configured.
   */
  async runShopifyExtraction() {
    return _runShopifyExtraction(this._ctx());
  }

  /**
   * Process content changes from Shopify diff and create improvement records.
   * Runs after extraction + consolidation so GSC baselines are available.
   * Returns null gracefully if no content diff exists.
   */
  async runImprovementTracking(extractedData, consolidatedData) {
    return _runImprovementTracking(this._ctx(), extractedData, consolidatedData);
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
        import('../analysis/trend-detector.mjs'),
      ]);

      // Get basic clusters using existing logic
      const clusters = clusterModule.clusterKeywords(consolidatedData);

      // Fetch outcome history so the scorer can weight proven quick-wins higher
      const { getOutcomeSummary } = await import('../database/recommendation-outcomes-store.mjs');
      const _ositeid =
        this._getSiteUrl()
          .replace(/^(sc-domain:|https?:\/\/)/, '')
          .replace(/\/$/, '') || null;
      const siteId = _ositeid || this._customerConfig?.email || null;
      const outcomeSummary = (siteId && this.env?.DB)
        ? await getOutcomeSummary(this.env.DB, siteId).catch(() => null)
        : null;

      const opportunities = scorerModule.scoreOpportunities(consolidatedData, outcomeSummary);
      const trends = trendModule.detectTrends(consolidatedData);

      // Try AI Engine for enhanced semantic clustering
      const aiEngine = await this.getAiEngineClient();
      const aiClusters = await aiEngine.clusterKeywords(
        consolidatedData.queries?.map((q) => q.query) || [],
        {
          maxClusters: 10,
          minClusterSize: 3,
          context: {
            siteUrl: this._getSiteUrl(),
            industry: consolidatedData.metadata?.industry,
          },
        }
      );

      if (aiClusters) {
        // Merge AI clusters with existing clusters
        clusters.aiEnhanced = true;
        clusters.semanticClusters = aiClusters;
        console.log(
          `[Orchestrator] âœ“ AI-enhanced semantic clustering: ${aiClusters.length} semantic clusters`
        );
      }

      console.log(
        `[Orchestrator] âœ“ Deep analysis complete â€” ${clusters.stats.clusterCount} clusters, ${opportunities.stats.scoredKeywords} scored keywords, ${trends.stats.alertCount} alerts`
      );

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
          generatedAt: new Date().toISOString(),
        };
        await this._kvPut('latest-predictions', JSON.stringify(toStore), {
          expirationTtl: TTL.AI_RECOMMENDATIONS,
        });
      } catch (kvErr) {
        console.warn('[Orchestrator] Failed to store predictions to KV:', kvErr.message);
      }

      console.log(
        `[Orchestrator] âœ“ Predictive analysis complete â€” ${result.opportunities?.length || 0} opportunities identified`
      );
      return result;
    } catch (error) {
      console.error('[Orchestrator] Predictive analysis failed:', error);
      return null; // Don't break the workflow
    }
  }

  async runAnalysis(consolidatedData, predictions = null, intelligence = null, extras = {}) {
    const { generateRecommendations, createTrackedRecommendations } =
      await import('./recommendation-engine-v2.mjs');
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
      console.log(
        `[Orchestrator] âœ“ Indexing data injected (${extras.indexing.inspected || 0} URLs inspected)`
      );
    }

    // Phase 17: Inject anomaly detection data
    if (extras.anomalies?.anomalies?.length > 0) {
      enrichedData.anomalyResults = extras.anomalies;
      console.log(
        `[Orchestrator] âœ“ Anomaly data injected (${extras.anomalies.stats?.total || 0} anomalies)`
      );
    }

    // Phase 17: Inject keyword intent classification
    if (extras.intentAnalysis) {
      enrichedData.keywordIntents = extras.intentAnalysis;
      console.log(
        `[Orchestrator] âœ“ Keyword intent data injected (${extras.intentAnalysis.totalClassified || 0} queries classified)`
      );
    }

    // Phase 17: Inject SERP competitive analysis
    if (extras.serpAnalysis) {
      enrichedData.serpCompetition = extras.serpAnalysis;
      console.log(
        `[Orchestrator] âœ“ SERP competitive data injected (mode: ${extras.serpAnalysis.mode})`
      );
    }

    // Inject PageSpeed / Core Web Vitals data
    if (extras.pageSpeed?.pages?.length) {
      enrichedData.pageSpeedResults = extras.pageSpeed;
      console.log(
        `[Orchestrator] âœ“ PageSpeed data injected (${extras.pageSpeed.pages.length} pages, avg score ${extras.pageSpeed.summary.avgPerformanceScore}/100)`
      );
    } else {
      // Try loading from KV if not freshly run
      try {
        const cached = await this._kvGet('latest-pagespeed', 'json');
        if (cached?.pages?.length) {
          enrichedData.pageSpeedResults = cached;
          console.log(
            `[Orchestrator] âœ“ PageSpeed data loaded from cache (${cached.pages.length} pages)`
          );
        }
      } catch {
        /* non-critical */
      }
    }

    // Inject backlink/authority analysis
    if (extras.backlinks && !extras.backlinks.error) {
      enrichedData.backlinkAnalysis = extras.backlinks;
      console.log(
        `[Orchestrator] âœ“ Backlink data injected (mode: ${extras.backlinks.mode}, authority: ${extras.backlinks.estimatedAuthority})`
      );
    }

    // Phase 5: Inject learning memory into prompt context
    // Phase C10: for new users (no learning memory in KV yet), still attach
    // an empty `historicalEffectiveness` marker so the prompt builder's
    // "first analysis cycle" branch fires deterministically instead of
    // silently omitting the section.
    try {
      const learningMemory = await loadLearningMemory(this.env);
      enrichedData = enrichWithLearningContext(
        enrichedData,
        learningMemory || { totalRecommendationsAnalyzed: 0, firstRun: true }
      );
      if (learningMemory) {
        console.log('[Orchestrator] ✓ Learning memory injected into AI prompt context');
      } else {
        console.log('[Orchestrator] ✓ Learning memory first-run marker injected');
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
        console.log(
          `[Orchestrator] âœ“ Improvement patterns injected (${patternsData.patterns.length} patterns)`
        );
      }
    } catch (err) {
      console.warn('[Orchestrator] Improvement patterns load failed:', err.message);
    }

    // Phase 11: Inject content audit for page-specific title/description recommendations
    try {
      const contentAudit = await this._kvGet('latest-content-audit', 'json');
      if (contentAudit?.pages?.length) {
        enrichedData.contentAudit = contentAudit;
        console.log(
          `[Orchestrator] âœ“ Content audit injected (${contentAudit.pages.length} pages)`
        );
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

    console.log(
      `[Orchestrator] Dedup: ${dedupStats.total} â†’ ${dedupStats.kept} kept, ${dedupStats.escalated} escalated, ${dedupStats.skipped} skipped, ${dedupStats.merged} merged`
    );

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
      dedupStats,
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
        queries.map((q) => q.query),
        {
          siteUrl: this._getSiteUrl(),
          industry: consolidatedData.metadata?.industry,
          targetAudience: consolidatedData.metadata?.audience,
        }
      );

      if (aiResult && aiResult.length > 0) {
        console.log(
          `[Orchestrator] âœ“ AI Engine intent classification: ${aiResult.length} queries enhanced`
        );
        // Merge AI results with existing data structure
        const merged = this.mergeIntentResults(consolidatedData, aiResult);
        await this._kvPut('latest-intent-analysis', JSON.stringify(merged), {
          expirationTtl: TTL.AI_RECOMMENDATIONS,
        }).catch(() => { });
        return merged;
      }

      // Fallback to existing classification logic
      const { classifyAllQueries } = await import('./keyword-intent.mjs');
      const result = classifyAllQueries(consolidatedData);

      console.log(
        `[Orchestrator] âœ" Keyword intent classification: ${result.totalClassified} queries â€" ` +
        `${result.distribution.transactional}T/${result.distribution.commercial}C/${result.distribution.informational}I/${result.distribution.navigational}N`
      );

      await this._kvPut('latest-intent-analysis', JSON.stringify(result), {
        expirationTtl: TTL.AI_RECOMMENDATIONS,
      }).catch(() => { });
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
      console.log(
        `[Orchestrator] âœ“ SERP analysis (${result.mode}): ${featureCount} feature opportunities, ${gapCount} content gaps`
      );
      await this._kvPut('latest-serp-analysis', JSON.stringify(result), {
        expirationTtl: TTL.AI_RECOMMENDATIONS,
      }).catch(() => { });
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
    return _runContentRewrites(this._ctx(), consolidatedData);
  }

  /**
   * Run PageSpeed Insights audit for top pages.
   * Uses Google's free PSI API to get Core Web Vitals + performance scores.
   */
  async runPageSpeedAudit(consolidatedData) {
    return _runPageSpeedAudit(this._ctx(), consolidatedData, AnalyticsOrchestrator.appendHistory);
  }

  /**
   * Run backlink/authority analysis.
   * Uses Ahrefs/Moz if configured, otherwise estimates from GSC data.
   */
  async runBacklinkAnalysis(consolidatedData) {
    return _runBacklinkAnalysis(this._ctx(), consolidatedData);
  }

  /**
   * Store backlink trend data for historical sparkline visualization.
   * Maintains 90 days of referring domain counts.
   */
  async storeBacklinkTrend(backlinksResult) {
    return _storeBacklinkTrend(this._ctx(), backlinksResult);
  }

  /**
   * Generate content briefs from identified gaps and opportunities.
   */
  async runContentBriefGeneration(consolidatedData, intelligence, intentAnalysis, serpAnalysis) {
    return _runContentBriefGeneration(
      this._ctx(),
      consolidatedData,
      intelligence,
      intentAnalysis,
      serpAnalysis
    );
  }

  /**
   * Phase 17: Store intent, SERP, indexing, anomaly data for dashboard
   */
  async storePhase17DataForDashboard(extras) {
    try {
      const ttl = { expirationTtl: TTL.AI_RECOMMENDATIONS };
      const stores = [];
      if (extras.intentAnalysis) {
        stores.push(
          this._kvPut('latest-intent-analysis', JSON.stringify(extras.intentAnalysis), ttl)
        );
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
      if (stores.length > 0) {
        await Promise.allSettled(stores);
      }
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
      } catch {
        /* first run - no previous data */
      }

      const result = detectAnomalies(consolidatedData, previousData);

      // Enhance anomalies with AI-powered root-cause analysis
      if (result.anomalies.length > 0) {
        console.log(
          `[Orchestrator] WARNING ${result.stats.total} anomalies detected (${result.stats.critical} critical, ${result.stats.warning} warning)`
        );

        // Try AI Engine for enhanced diagnosis
        const aiEngine = await this.getAiEngineClient();
        const aiDiagnosis = await aiEngine.diagnoseAnomalies(result.anomalies, {
          currentClicks: consolidatedData.totalClicks,
          currentImpressions: consolidatedData.totalImpressions,
          previousClicks: previousData?.totalClicks,
          previousImpressions: previousData?.totalImpressions,
        });

        if (aiDiagnosis) {
          // Merge AI diagnosis into anomalies
          result.anomalies = result.anomalies.map((anomaly, index) => ({
            ...anomaly,
            aiDiagnosis: aiDiagnosis[index] || null,
            aiEnhanced: true,
          }));
          console.log(`[Orchestrator] âœ“ AI-enhanced anomaly diagnosis completed`);
        }

        await storeAnomalies(result.anomalies, this.env);
      }

      // Rotate: current becomes previous for next cycle
      try {
        await this._kvPut('previous-consolidated', JSON.stringify(consolidatedData), {
          expirationTtl: TTL.NOTIFICATION_HISTORY,
        });
      } catch {
        /* non-critical */
      }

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
      const { computeQualityScores, storeLearningMemory } =
        await import('../feedback/quality-scorer.mjs');
      const { createActionTracker } = await import('./action-tracker.mjs');

      // 0. Auto-expire stale recommendations (21 days without action)
      const tracker = createActionTracker(this.env);
      const expiry = await tracker.autoExpireStale(21);
      if (expiry.expired > 0) {
        console.log(`[Orchestrator] âœ“ Auto-expired ${expiry.expired} stale recommendations`);
      }

      // 1. Run any pending impact measurements (recommendations)
      const _siteId =
        this._getSiteUrl()
          .replace(/^(sc-domain:|https?:\/\/)/, '')
          .replace(/\/$/, '') || 'default';
      const measurements = await runScheduledMeasurements(consolidatedData, this.env, _siteId);
      if (measurements.measured > 0) {
        console.log(
          `[Orchestrator] âœ“ Measured impact for ${measurements.measured} recommendations`
        );
      }

      // 1b. Run pending improvement record measurements (content changes)
      let improvementMeasurements = { measured: 0 };
      try {
        const { measureImprovementRecords } = await import('../feedback/improvement-records.mjs');
        improvementMeasurements = await measureImprovementRecords(consolidatedData, this.env);
        if (improvementMeasurements.measured > 0) {
          console.log(
            `[Orchestrator] âœ“ Measured impact for ${improvementMeasurements.measured} content changes`
          );
        }
      } catch (err) {
        console.warn('[Orchestrator] Improvement measurement failed:', err.message);
      }

      // 1c. Run pattern detection on measured improvement records
      let patterns = null;
      try {
        const { loadImpactSummaries, detectImprovementPatterns } =
          await import('../feedback/improvement-patterns.mjs');
        const summaries = await loadImpactSummaries(this.env, { days: 90 });
        if (summaries.length > 0) {
          patterns = detectImprovementPatterns(summaries);
          if (patterns.patterns.length > 0) {
            console.log(
              `[Orchestrator] âœ“ Detected ${patterns.patterns.length} improvement patterns`
            );
          }
          // Store patterns for dashboard + prompt injection
          await this._kvPut('improvement-patterns', JSON.stringify(patterns), {
            expirationTtl: TTL.AI_RECOMMENDATIONS,
          });
        }
      } catch (err) {
        console.warn('[Orchestrator] Pattern detection failed:', err.message);
      }

      // 2. Compute quality scores and update learning memory
      const quality = await computeQualityScores(this.env, { days: 90 });
      await storeLearningMemory(quality.learningMemory, this.env);
      console.log('[Orchestrator] âœ“ Learning memory updated');

      // 3. Run agent execution orchestrator (insights -> queue -> execute)
      let agentRun = null;
      try {
        const { runOrchestrator } = await import('../agent/orchestrator.mjs');
        const scope = this.tenant?.siteId || this.scope || 'default';
        agentRun = await runOrchestrator(this.env, {
          scope,
          siteUrl: this.tenant?.config?.siteUrl || '',
          siteName: this.tenant?.config?.siteName || '',
        });
        if (agentRun.proposed > 0 || agentRun.executed > 0) {
          console.log(
            `[Orchestrator] Agent: ${agentRun.proposed} proposed, ` +
            `${agentRun.executed} executed, ${agentRun.pendingApproval} pending`
          );
        }
      } catch (err) {
        console.warn('[Orchestrator] Agent execution run failed (non-critical):', err.message);
      }

      return { measurements, improvementMeasurements, patterns, quality, expiry, agentRun };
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
        if (batch) {
          batches.push(batch);
        }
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
        status: 'active',
      };

      await this._historyPut(
        `recommendations:${recommendationBatch.id}`,
        JSON.stringify(recommendationBatch),
        { expirationTtl: TTL.INTENT_ANALYSIS }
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
      const ttl = { expirationTtl: TTL.AI_RECOMMENDATIONS }; // 7 days
      // Phase C2/C3: stamp schema version + provenance on the consolidated
      // payload so readers can evict legacy/variant-mismatched payloads
      // instead of silently rendering with a stale shape.
      const stamped = stampConsolidatedPayload(consolidatedData, {
        source: 'analytics-orchestrator:storeIntelligenceForDashboard',
      });
      await Promise.all([
        this._kvPut('latest-consolidated', JSON.stringify(stamped), ttl),
        this._kvPut('latest-clusters', JSON.stringify(clusters), ttl),
        this._kvPut('latest-opportunities', JSON.stringify(opportunities), ttl),
        this._kvPut('latest-trends', JSON.stringify(trends), ttl),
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
        { expirationTtl: TTL.AI_RECOMMENDATIONS } // 7 days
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

    const { dispatchNotifications, parseContactsFromEnv } =
      await import('../notifications/index.js');

    const notificationContacts = contacts || parseContactsFromEnv(this.env);

    // Determine email recipient: prefer explicit contacts, then tenant config, then env vars
    const explicitEmail = Array.isArray(notificationContacts)
      ? notificationContacts.find((c) => c.type === 'email')?.address
      : notificationContacts?.email?.recipient;
    const envEmail = this.env.WEBMASTER_EMAIL;
    const emailRecipient = explicitEmail || envEmail;

    const contactConfig = {
      email: {
        enabled: this.env.NOTIFY_EMAIL === 'true' || this.env.NOTIFY_EMAIL === true,
        recipient: emailRecipient,
      },
      whatsapp: {
        enabled: this.env.NOTIFY_WHATSAPP === 'true',
        phoneNumber: this.env.WEBMASTER_WHATSAPP,
      },
      slack: {
        enabled: this.env.NOTIFY_SLACK === 'true',
        webhookUrl: this.env.SLACK_WEBHOOK_URL,
        channel: this.env.SLACK_CHANNEL,
      },
      // Thread branding + email identity from customer config (if available)
      branding: this._customerConfig?.branding || {},
      emailIdentity: this._customerConfig?.email || {},
    };

    const recommendations = analysis?.recommendations || [];
    return await dispatchNotifications(
      this.env,
      recommendations,
      consolidatedData || {},
      contactConfig
    );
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
        navigational: 0,
      },
      classifications: [],
      aiEnhanced: true,
    };

    // Map AI classifications to our expected format
    aiClassifications.forEach((classification, index) => {
      const intent = classification.intent || classification.category || 'informational';
      const confidence = classification.confidence || classification.score || 0.8;

      // Count distribution
      if (intent.toLowerCase().includes('transactional')) {
        result.distribution.transactional++;
      } else if (intent.toLowerCase().includes('commercial')) {
        result.distribution.commercial++;
      } else if (intent.toLowerCase().includes('navigational')) {
        result.distribution.navigational++;
      } else {
        result.distribution.informational++;
      }

      result.classifications.push({
        query: consolidatedData.queries?.[index]?.query || classification.query,
        intent: intent,
        confidence: confidence,
        reasoning: classification.reasoning || classification.explanation,
        aiEnhanced: true,
      });
    });

    return result;
  }
}

export function createAnalyticsOrchestrator(env, customerConfig, tenant) {
  return new AnalyticsOrchestrator(env, customerConfig, tenant);
}
