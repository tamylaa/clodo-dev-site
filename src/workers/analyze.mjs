/**
 * Analyze request handler
 * Handles /analyze endpoint
 * Runs consolidation and analysis on recently extracted data
 */
import { TTL } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { stampConsolidatedPayload } from '../config/consolidated-cache.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'analyze' });

export async function handleAnalyzeRequest(request, env) {
  try {
    logger.info('[Analyze] Starting analysis pipeline...');

    // Load the most recent extraction data
    const lastExtraction = await env.KV_ANALYTICS.get('last-extraction', 'json');
    if (!lastExtraction || !lastExtraction.results) {
      return new Response(
        JSON.stringify({
          error: 'No recent extraction data found. Run extraction first.',
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    const extractedData = lastExtraction.results;
    logger.info(`[Analyze] Loaded extraction data from ${lastExtraction.timestamp}`);

    // Create analytics orchestrator
    const { createAnalyticsOrchestrator } = await import('../ai/analytics-orchestrator.mjs');
    const orchestrator = createAnalyticsOrchestrator(env);

    // Run consolidation
    logger.info('[Analyze] Running data consolidation...');
    const consolidatedData = await orchestrator.runConsolidation(extractedData);

    // Store consolidated data
    // Phase C2/C3: stamp schema version so the reader can evict legacy
    // payloads instead of silently rendering with a stale shape.
    await env.KV_ANALYTICS.put(
      'latest-consolidated',
      JSON.stringify(stampConsolidatedPayload(consolidatedData, { source: 'analyze-handler' })),
      { expirationTtl: TTL.CONSOLIDATED_DATA }
    );
    logger.info('[Analyze] ✓ Consolidation complete');

    // Run analysis steps
    const analysisResults = {};

    // Deep analysis (clusters, opportunities, trends)
    logger.info('[Analyze] Running deep analysis...');
    analysisResults.intelligence = await orchestrator.runDeepAnalysis(consolidatedData);

    // Predictive analysis
    logger.info('[Analyze] Running predictive analysis...');
    analysisResults.predictions = await orchestrator.runPredictiveAnalysis();

    // Anomaly detection
    logger.info('[Analyze] Running anomaly detection...');
    analysisResults.anomalies = await orchestrator.runAnomalyDetection(consolidatedData);

    // Indexing inspection
    logger.info('[Analyze] Running indexing inspection...');
    analysisResults.indexing = await orchestrator.runIndexingInspection(consolidatedData);

    // Intent classification
    logger.info('[Analyze] Running intent classification...');
    analysisResults.intentAnalysis = await orchestrator.runIntentClassification(consolidatedData);

    // SERP analysis
    logger.info('[Analyze] Running SERP analysis...');
    analysisResults.serpAnalysis = await orchestrator.runSERPAnalysis(
      consolidatedData,
      analysisResults.intentAnalysis
    );

    // PageSpeed audit (this is the missing piece!)
    logger.info('[Analyze] Running PageSpeed audit...');
    analysisResults.pageSpeed = await orchestrator.runPageSpeedAudit(consolidatedData);

    // Backlink analysis
    logger.info('[Analyze] Running backlink analysis...');
    analysisResults.backlinks = await orchestrator.runBacklinkAnalysis(consolidatedData);

    // Main analysis (recommendations)
    logger.info('[Analyze] Running main analysis and recommendations...');
    analysisResults.analyze = await orchestrator.runAnalysis(
      consolidatedData,
      analysisResults.predictions,
      analysisResults.intelligence,
      {
        indexing: analysisResults.indexing,
        anomalies: analysisResults.anomalies,
        intentAnalysis: analysisResults.intentAnalysis,
        serpAnalysis: analysisResults.serpAnalysis,
        pageSpeed: analysisResults.pageSpeed,
        backlinks: analysisResults.backlinks,
      }
    );

    // Content briefs
    logger.info('[Analyze] Generating content briefs...');
    analysisResults.contentBriefs = await orchestrator.runContentBriefGeneration(
      consolidatedData,
      analysisResults.intelligence,
      analysisResults.intentAnalysis,
      analysisResults.serpAnalysis
    );

    // Content rewrites
    logger.info('[Analyze] Running content rewrites...');
    analysisResults.contentRewrites = await orchestrator.runContentRewrites(consolidatedData);

    // Store analysis results
    const analysisData = {
      timestamp: new Date().toISOString(),
      consolidatedData,
      ...analysisResults,
    };

    // Store individual results for API access
    await env.KV_ANALYTICS.put(
      'latest-intelligence',
      JSON.stringify(analysisResults.intelligence),
      { expirationTtl: TTL.ANALYSIS_RESULTS }
    );
    await env.KV_ANALYTICS.put('latest-predictions', JSON.stringify(analysisResults.predictions), {
      expirationTtl: TTL.ANALYSIS_RESULTS,
    });
    await env.KV_ANALYTICS.put('latest-anomalies', JSON.stringify(analysisResults.anomalies), {
      expirationTtl: TTL.ANALYSIS_RESULTS,
    });
    await env.KV_ANALYTICS.put('latest-indexing', JSON.stringify(analysisResults.indexing), {
      expirationTtl: TTL.ANALYSIS_RESULTS,
    });
    await env.KV_ANALYTICS.put(
      'latest-intent-analysis',
      JSON.stringify(analysisResults.intentAnalysis),
      { expirationTtl: TTL.ANALYSIS_RESULTS }
    );
    await env.KV_ANALYTICS.put(
      'latest-serp-analysis',
      JSON.stringify(analysisResults.serpAnalysis),
      { expirationTtl: TTL.ANALYSIS_RESULTS }
    );
    await env.KV_ANALYTICS.put('latest-backlinks', JSON.stringify(analysisResults.backlinks), {
      expirationTtl: TTL.ANALYSIS_RESULTS,
    });
    await env.KV_ANALYTICS.put(
      'latest-content-briefs',
      JSON.stringify(analysisResults.contentBriefs),
      { expirationTtl: TTL.ANALYSIS_RESULTS }
    );
    await env.KV_ANALYTICS.put(
      'latest-content-rewrites',
      JSON.stringify(analysisResults.contentRewrites),
      { expirationTtl: TTL.ANALYSIS_RESULTS }
    );

    // Store full analysis for debugging
    await env.KV_ANALYTICS.put('last-analysis', JSON.stringify(analysisData), {
      expirationTtl: TTL.ANALYSIS_RESULTS,
    });

    logger.info('[Analyze] ✓ Analysis pipeline completed successfully');

    return new Response(
      JSON.stringify({
        success: true,
        analysis: {
          timestamp: analysisData.timestamp,
          hasIntelligence: Boolean(analysisResults.intelligence),
          hasPredictions: Boolean(analysisResults.predictions),
          hasAnomalies: Boolean(analysisResults.anomalies),
          hasIndexing: Boolean(analysisResults.indexing),
          hasIntentAnalysis: Boolean(analysisResults.intentAnalysis),
          hasSerpAnalysis: Boolean(analysisResults.serpAnalysis),
          hasPageSpeed: Boolean(analysisResults.pageSpeed),
          hasBacklinks: Boolean(analysisResults.backlinks),
          hasContentBriefs: Boolean(analysisResults.contentBriefs),
          hasContentRewrites: Boolean(analysisResults.contentRewrites),
          recommendationsCount: analysisResults.analyze?.recommendations?.length || 0,
        },
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    logger.error('[Analyze] Pipeline failed:', error);
    logger.error('[Analyze] Pipeline error detail:', error.stack);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Analysis pipeline failed',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
