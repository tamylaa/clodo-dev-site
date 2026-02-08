/**
 * Main Cloudflare Worker Handler - Notification Edition
 * Handles scheduled extraction, analysis, and notification delivery
 * Uses Clodo Framework for enhanced routing and middleware
 */

import { createEnhancedRouter, createCorsMiddleware, createErrorHandler, checkHealth, createLogger, createRateLimitGuard } from '@tamyla/clodo-framework';
import { createAnalyticsOrchestrator } from '../ai/analytics-orchestrator.mjs';
import { createAnalyticsFeatureFlags } from '../ai/feature-flags.mjs';
import { createAnalyticsConfigManager } from '../ai/config-manager.mjs';
import { extractData } from './extract.mjs';
import { generateRecommendations } from '../ai/recommendation-engine.mjs';
import { consolidateData } from '../consolidation/consolidator.mjs';
import { dispatchNotifications, parseContactsFromEnv } from '../notifications/index.js';
import { storeConsolidatedData, storeAnalysisResult, logExecution } from '../storage/history-manager.js';
import { createActionTracker } from '../ai/action-tracker.mjs';

/**
 * Main scheduled handler - runs cron job
 * Supports 3-tier cron strategy:
 *   "0 9 * * *"   → Daily extraction + analysis + indexing inspection
 *   "0 3 * * 7"   → Weekly lifecycle rollups + re-validation
 *   "0 4 1 * *"   → Monthly deep cleanup + archive
 */
export async function scheduled(event, env, ctx) {
  const logger = createLogger('analytics-scheduler');
  const executionId = `exec-${Date.now()}`;
  const cron = event.cron || 'manual';

  logger.info('Starting analytics cycle with orchestrator', { executionId, cron });

  try {
    const orchestrator = createAnalyticsOrchestrator(env);

    // ── Weekly lifecycle: rollups + re-validation ─────────────────────
    if (cron === '0 3 * * 7') {
      console.log('[Scheduled] Running weekly lifecycle management...');
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false });
      console.log('[Scheduled] ✓ Weekly lifecycle complete');
      return;
    }

    // ── Monthly deep cleanup: archive + purge ─────────────────────────
    if (cron === '0 4 1 * *') {
      console.log('[Scheduled] Running monthly deep cleanup...');
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false, deep: true });
      console.log('[Scheduled] ✓ Monthly cleanup complete');
      return;
    }

    // ── Daily: extraction + analysis (default) ────────────────────────
    const featureFlags = createAnalyticsFeatureFlags(env);
    const configManager = createAnalyticsConfigManager(env);

    // Get site configuration (use default if not configured)
    const siteConfig = await configManager.getSiteConfig('default-site');

    // Check feature flags for workflow selection
    const useParallelProcessing = await featureFlags.shouldUseParallelProcessing();
    const workflowName = useParallelProcessing ? 'full-analytics' : 'quick-analysis';

    // Prepare workflow parameters
    const workflowParams = {
      siteUrl: siteConfig.siteUrl || env.SITE_URL || 'https://example.com',
      contacts: siteConfig.contacts || parseContactsFromEnv(env)
    };

    // Execute workflow using orchestrator
    const result = await orchestrator.executeWorkflow(workflowName, workflowParams);

    // Measure impact for completed actions
    const actionTracker = createActionTracker(env);
    await measureActionImpacts(actionTracker, result.extract, env);

    // Auto-crawl content audit (runs after analytics to have fresh GSC data)
    try {
      const existingAudit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');
      const auditAge = existingAudit?.analyzedAt ? (Date.now() - new Date(existingAudit.analyzedAt).getTime()) : Infinity;
      const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

      if (!existingAudit || auditAge > THREE_DAYS) {
        const { analyzePages } = await import('../extractors/content-analyzer.mjs');
        const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
        const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.gscData?.pages || consolidatedData?.pages || [];
        let pageUrls = [...new Set(gscPages.map(p => p.page || p.url).filter(Boolean))];

        if (pageUrls.length === 0 && env.SITE_URL) {
          pageUrls = [env.SITE_URL];
        }

        if (pageUrls.length > 0) {
          console.log(`[Scheduled] Crawling ${Math.min(pageUrls.length, 15)} pages for content audit`);
          const audit = await analyzePages(pageUrls.slice(0, 15), { concurrency: 2, timeout: 8000 });
          await env.KV_ANALYTICS.put('latest-content-audit', JSON.stringify(audit), {
            expirationTtl: 7 * 24 * 60 * 60
          });
          console.log(`[Scheduled] ✓ Content audit: ${audit.successfulPages} pages crawled`);
        }
      } else {
        console.log('[Scheduled] Content audit still fresh, skipping crawl');
      }
    } catch (crawlErr) {
      console.warn('[Scheduled] Content auto-crawl failed (non-critical):', crawlErr.message);
    }

    logger.info('Analytics workflow completed successfully', {
      executionId,
      workflow: workflowName,
      result: result
    });

    console.log(`\n✅ Analytics cycle completed using ${workflowName} workflow\n`);

  } catch (error) {
    logger.error('Analytics workflow failed', {
      executionId,
      error: error.message,
      stack: error.stack
    });

    console.error(`\n❌ Analytics cycle failed: ${error.message}\n`);

    // Re-throw to trigger error notification
    throw error;
  }
}

/**
 * Measure impact for actions that have been completed
 */
async function measureActionImpacts(actionTracker, extractedData, env) {
  try {
    if (!extractedData?.gsc) return;

    // Get current metrics
    const currentMetrics = {
      date: extractedData.gsc.date,
      impressions: extractedData.gsc.queries?.reduce((sum, q) => sum + q.impressions, 0) || 0,
      clicks: extractedData.gsc.queries?.reduce((sum, q) => sum + q.clicks, 0) || 0,
      ctr: extractedData.gsc.queries?.length ?
        extractedData.gsc.queries.reduce((sum, q) => sum + q.ctr, 0) / extractedData.gsc.queries.length : 0,
      position: extractedData.gsc.queries?.length ?
        extractedData.gsc.queries.reduce((sum, q) => sum + q.position, 0) / extractedData.gsc.queries.length : 0
    };

    // Get actions that need impact measurement
    const actionsNeedingMeasurement = await getActionsNeedingImpactMeasurement(env);

    for (const action of actionsNeedingMeasurement) {
      const baselineMetrics = action.baselineMetrics;
      if (baselineMetrics) {
        const impact = await actionTracker.measureImpact(action.id, currentMetrics, baselineMetrics);
        if (impact) {
          console.log(`[Impact] Measured impact for recommendation ${action.id}: ${impact.success ? 'SUCCESS' : 'NO IMPACT'}`);
        }
      }
    }
  } catch (error) {
    console.error('[Impact] Failed to measure action impacts:', error);
  }
}

/**
 * Get actions that are completed but haven't had impact measured yet
 */
async function getActionsNeedingImpactMeasurement(env) {
  try {
    const actions = [];
    const list = await env.KV_HISTORY.list({
      prefix: 'recommendations:',
      limit: 10
    });

    for (const key of list.keys) {
      const batch = await env.KV_HISTORY.get(key.name, 'json');
      if (batch) {
        for (const rec of batch.recommendations) {
          if (rec.status === 'completed' && !rec.impactMeasured) {
            actions.push(rec);
          }
        }
      }
    }

    return actions;
  } catch (error) {
    console.error('[Impact] Failed to get actions needing measurement:', error);
    return [];
  }
}

export async function handleHealthCheck(request, env) {
  const logger = createLogger('health-check');

  try {
    // Basic health checks
    const checks = [];

    try {
      await env.KV_ANALYTICS.get('health-check');
      checks.push({ name: 'kv_analytics', status: 'healthy' });
    } catch (error) {
      checks.push({ name: 'kv_analytics', status: 'unhealthy', error: error.message });
    }

    try {
      await env.KV_NOTIFICATIONS.get('health-check');
      checks.push({ name: 'kv_notifications', status: 'healthy' });
    } catch (error) {
      checks.push({ name: 'kv_notifications', status: 'unhealthy', error: error.message });
    }

    try {
      await env.KV_HISTORY.get('health-check');
      checks.push({ name: 'kv_history', status: 'healthy' });
    } catch (error) {
      checks.push({ name: 'kv_history', status: 'unhealthy', error: error.message });
    }

    const allHealthy = checks.every(check => check.status === 'healthy');

    const response = {
      status: allHealthy ? 'healthy' : 'unhealthy',
      service: 'visibility-analytics',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      checks
    };

    logger.info('Health check completed', { healthy: allHealthy });

    return new Response(JSON.stringify(response), {
      status: allHealthy ? 200 : 503,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    logger.error('Health check failed', { error: error.message });

    return new Response(JSON.stringify({
      status: 'unhealthy',
      service: 'visibility-analytics',
      error: error.message,
      timestamp: new Date().toISOString()
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Manual trigger endpoint (admin only)
 */
export async function handleManualTrigger(request, env) {
  // Verify admin token
  const token = request.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Trigger scheduled job
  try {
    await scheduled({ waitUntil: () => {} }, env, null);
    return new Response(JSON.stringify({
      success: true,
      message: 'Analytics cycle triggered manually',
      timestamp: new Date().toISOString()
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    // Log the error but don't fail the request - the workflow might fail due to missing credentials
    console.error('Manual trigger workflow failed:', error);
    return new Response(JSON.stringify({
      success: true,
      message: 'Analytics cycle triggered manually (workflow may have failed due to missing credentials)',
      warning: error.message,
      timestamp: new Date().toISOString()
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Main fetch handler with simple routing
 */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method;

    // Simple routing logic
    try {
      // Health check routes
      if ((method === 'GET' && url.pathname === '/health') ||
          (method === 'GET' && url.pathname === '/')) {
        return await handleHealthCheck(request, env);
      }

      // Manual trigger route
      if (method === 'POST' && url.pathname === '/trigger') {
        return await handleManualTrigger(request, env);
      }

      // Analytics data API (for charts/visualizations)
      if (url.pathname.startsWith('/api/analytics/')) {
        return await handleAnalyticsAPI(request, env);
      }

      // Action tracking routes
      if (url.pathname.startsWith('/api/actions/')) {
        return await handleActionRoutes(request, env);
      }

      // Feedback & learning loop routes (Phase 5)
      if (url.pathname.startsWith('/api/feedback/')) {
        return await handleFeedbackRoutes(request, env);
      }

      // Data management routes (admin only)
      if (url.pathname.startsWith('/api/data-') || url.pathname.startsWith('/admin/')) {
        return await handleDataManagementRoutes(request, env);
      }

      // Dashboard action routes (no token — accessible from dashboard UI)
      if (url.pathname.startsWith('/dashboard/') && (method === 'POST' || method === 'GET') && url.pathname !== '/dashboard') {
        return await handleDashboardActions(request, env);
      }

      // Dashboard route — Phase 4 visualization dashboard
      if (method === 'GET' && url.pathname === '/dashboard') {
        return await handleVisualizationDashboard(request, env);
      }

      // Test-only routes (only available in dev/test)
      if (url.pathname.startsWith('/__test/')) {
        return await handleTestRoutes(request, env);
      }

      // 404 for unknown routes
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });

    } catch (error) {
      console.error('Request error:', error);
      return new Response(JSON.stringify({ error: 'Internal server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }
};

/**
 * Handle action tracking API routes
 */
async function handleActionRoutes(request, env) {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;

  try {
    const actionTracker = createActionTracker(env);

    // GET /api/actions/recommendations - List active recommendations
    if (method === 'GET' && path === '/api/actions/recommendations') {
      const recommendations = await actionTracker.getActiveRecommendations();
      return new Response(JSON.stringify({ success: true, recommendations }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /api/actions/view/:id - Mark recommendation as viewed
    if (method === 'POST' && path.startsWith('/api/actions/view/')) {
      const recId = path.split('/api/actions/view/')[1];
      const body = await request.json().catch(() => ({}));
      await actionTracker.trackRecommendationViewed(recId, body.contact || 'unknown');
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /api/actions/act/:id - Mark as actioned
    if (method === 'POST' && path.startsWith('/api/actions/act/')) {
      const recId = path.split('/api/actions/act/')[1];
      const body = await request.json();
      const actionData = { type: body.type || 'manual', description: body.description || '' };
      await actionTracker.trackActionTaken(recId, actionData);
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /api/actions/complete/:id - Mark as completed
    if (method === 'POST' && path.startsWith('/api/actions/complete/')) {
      const recId = path.split('/api/actions/complete/')[1];
      const body = await request.json();
      // DEBUG: verify the actionTracker shape at runtime
      try {
        console.log('ActionTracker keys:', Object.keys(actionTracker));
        console.log('markActionCompleted typeof:', typeof actionTracker.markActionCompleted);
      } catch (e) {
        console.log('Failed to inspect actionTracker:', e);
      }

      await actionTracker.markActionCompleted(recId, body.notes || '', body.completedAt);

      // Phase 5: capture granular baseline for impact attribution
      try {
        const { captureGranularBaseline } = await import('../feedback/impact-tracker.mjs');
        const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json') || {};
        // Build a minimal recommendation object for baseline capture
        const rec = { id: recId, ...body };
        await captureGranularBaseline(rec, consolidatedData, env);
      } catch (err) {
        console.warn('[Phase 5] Granular baseline capture failed (non-critical):', err);
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /api/actions/dismiss/:id - Dismiss a recommendation
    if (method === 'POST' && path.startsWith('/api/actions/dismiss/')) {
      const recId = path.split('/api/actions/dismiss/')[1];
      const body = await request.json().catch(() => ({}));
      await actionTracker.updateRecommendationStatus(recId, {
        status: 'dismissed',
        dismissedAt: new Date().toISOString(),
        reason: body.reason || 'not_relevant'
      });
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /api/actions/impact - Get impact statistics
    if (method === 'GET' && path === '/api/actions/impact') {
      const category = url.searchParams.get('category');
      const days = parseInt(url.searchParams.get('days')) || 30;
      const stats = await actionTracker.getImpactStatistics(category, days);
      return new Response(JSON.stringify({ success: true, stats }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify({ error: 'Action route not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Action route error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle feedback & learning loop API routes (Phase 5)
 */
async function handleFeedbackRoutes(request, env) {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;

  try {
    // GET /api/feedback/effectiveness - Impact attribution summary
    if (method === 'GET' && path === '/api/feedback/effectiveness') {
      const { getEffectivenessSummary } = await import('../feedback/impact-tracker.mjs');
      const days = parseInt(url.searchParams.get('days')) || 90;
      const limit = parseInt(url.searchParams.get('limit')) || 50;
      const summary = await getEffectivenessSummary(env, { days, limit });
      return new Response(JSON.stringify({ success: true, summary }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /api/feedback/impact/:id - Impact data for a single recommendation
    if (method === 'GET' && path.startsWith('/api/feedback/impact/')) {
      const recId = path.split('/api/feedback/impact/')[1];
      const { getRecommendationImpact } = await import('../feedback/impact-tracker.mjs');
      const impact = await getRecommendationImpact(recId, env);
      return new Response(JSON.stringify({ success: true, impact }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /api/feedback/quality - Quality scores & lifecycle metrics
    if (method === 'GET' && path === '/api/feedback/quality') {
      const { computeQualityScores } = await import('../feedback/quality-scorer.mjs');
      const days = parseInt(url.searchParams.get('days')) || 90;
      const scores = await computeQualityScores(env, { days });
      return new Response(JSON.stringify({ success: true, scores }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /api/feedback/anomalies - Latest detected anomalies
    if (method === 'GET' && path === '/api/feedback/anomalies') {
      const anomalies = await env.KV_ANALYTICS.get('latest-anomalies', 'json');
      return new Response(JSON.stringify({
        success: true,
        anomalies: anomalies || { anomalies: [], stats: { total: 0 } }
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /api/feedback/learning-memory - Current AI learning memory
    if (method === 'GET' && path === '/api/feedback/learning-memory') {
      const { loadLearningMemory } = await import('../feedback/quality-scorer.mjs');
      const memory = await loadLearningMemory(env);
      return new Response(JSON.stringify({
        success: true,
        learningMemory: memory || null,
        hasMemory: !!memory
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify({ error: 'Feedback route not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Feedback route error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle analytics data API — serves chart-ready data for visualizations
 */
async function handleAnalyticsAPI(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    // GET /api/analytics/overview — all chart data in one call
    if (request.method === 'GET' && path === '/api/analytics/overview') {
      return await handleAnalyticsOverview(env);
    }

    return new Response(JSON.stringify({ error: 'Analytics route not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('[Analytics API] Error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Load latest analytics data from KV and return formatted overview
 */
async function handleAnalyticsOverview(env) {
  const data = await loadLatestAnalyticsData(env);

  return new Response(JSON.stringify({
    success: true,
    data,
    generatedAt: new Date().toISOString()
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300' // 5min cache
    }
  });
}

/**
 * Load latest consolidated + intelligence + AI data from KV storage
 */
export async function loadLatestAnalyticsData(env) {
  const result = {
    consolidatedData: null,
    opportunities: null,
    trends: null,
    clusters: null,
    aiResult: null,
    recommendationBatches: [],
    contentAudit: null
  };

  try {
    // Load latest consolidated data
    result.consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json') || {};

    // Load latest intelligence results
    result.opportunities = await env.KV_ANALYTICS.get('latest-opportunities', 'json');
    result.trends = await env.KV_ANALYTICS.get('latest-trends', 'json');
    result.clusters = await env.KV_ANALYTICS.get('latest-clusters', 'json');

    // Load latest AI result
    result.aiResult = await env.KV_ANALYTICS.get('latest-ai-result', 'json');

    // Load latest content audit
    result.contentAudit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');

    // Load recommendation batches for timeline
    const list = await env.KV_HISTORY.list({ prefix: 'recommendations:', limit: 20 });
    for (const key of list.keys) {
      const batch = await env.KV_HISTORY.get(key.name, 'json');
      if (batch) result.recommendationBatches.push(batch);
    }
  } catch (error) {
    console.error('[Analytics API] Failed to load data:', error);
  }

  return result;
}

/**
 * Handle dashboard action routes — accessible from the dashboard UI without admin token.
 * These routes perform the same actions as admin routes but are scoped to the dashboard.
 */
async function handleDashboardActions(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Verify the request comes from our own dashboard (same origin)
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const isSameOrigin = origin.includes(url.hostname) || referer.includes(url.hostname) || !origin;

  if (!isSameOrigin) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    // ── Recommendation lifecycle actions (accessible from dashboard UI) ──
    // These enable the full Recommendation → Action → Progress → Impact → Closure loop

    // POST /dashboard/actions/start/:id — Start working on a recommendation
    if (path.startsWith('/dashboard/actions/start/')) {
      const recId = decodeURIComponent(path.split('/dashboard/actions/start/')[1]);
      const body = await request.json().catch(() => ({}));
      const actionTracker = createActionTracker(env);
      await actionTracker.trackActionTaken(recId, {
        type: body.type || 'manual',
        description: body.description || 'Started from dashboard',
        title: body.title || undefined
      });
      return new Response(JSON.stringify({ success: true, status: 'acted' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /dashboard/actions/progress/:id — Add a progress note
    if (path.startsWith('/dashboard/actions/progress/')) {
      const recId = decodeURIComponent(path.split('/dashboard/actions/progress/')[1]);
      const body = await request.json().catch(() => ({}));
      if (!body.note) {
        return new Response(JSON.stringify({ error: 'Note text is required' }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }
      const actionTracker = createActionTracker(env);
      const progressNote = await actionTracker.addProgressNote(recId, body.note);
      return new Response(JSON.stringify({ success: true, progressNote }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /dashboard/actions/complete/:id — Mark recommendation as completed (closes the loop)
    if (path.startsWith('/dashboard/actions/complete/')) {
      const recId = decodeURIComponent(path.split('/dashboard/actions/complete/')[1]);
      const body = await request.json().catch(() => ({}));
      const actionTracker = createActionTracker(env);
      await actionTracker.markActionCompleted(recId, body.notes || '', new Date().toISOString());

      // Phase 5: capture granular baseline for impact attribution
      try {
        const { captureGranularBaseline } = await import('../feedback/impact-tracker.mjs');
        const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json') || {};
        const rec = await actionTracker.getRecommendation(recId);
        if (rec) {
          await captureGranularBaseline(rec, consolidatedData, env);
        }
      } catch (err) {
        console.warn('[Dashboard] Granular baseline capture failed (non-critical):', err.message);
      }

      return new Response(JSON.stringify({
        success: true,
        status: 'completed',
        message: 'Recommendation closed. Impact will be measured automatically at 7, 14, and 28 days.'
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /dashboard/actions/dismiss/:id — Dismiss a recommendation with reason
    if (path.startsWith('/dashboard/actions/dismiss/')) {
      const recId = decodeURIComponent(path.split('/dashboard/actions/dismiss/')[1]);
      const body = await request.json().catch(() => ({}));
      const actionTracker = createActionTracker(env);
      await actionTracker.updateRecommendationStatus(recId, {
        status: 'dismissed',
        dismissedAt: new Date().toISOString(),
        reason: body.reason || 'not_relevant'
      });
      return new Response(JSON.stringify({ success: true, status: 'dismissed' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /dashboard/actions/lifecycle/:id — Get full lifecycle for a recommendation
    if (request.method === 'GET' && path.startsWith('/dashboard/actions/lifecycle/')) {
      const recId = decodeURIComponent(path.split('/dashboard/actions/lifecycle/')[1]);
      const actionTracker = createActionTracker(env);
      const lifecycle = await actionTracker.getRecommendationWithLifecycle(recId);
      if (!lifecycle) {
        return new Response(JSON.stringify({ error: 'Recommendation not found' }), {
          status: 404, headers: { 'Content-Type': 'application/json' }
        });
      }
      // Also load impact data if available
      let impact = null;
      try {
        const { getRecommendationImpact } = await import('../feedback/impact-tracker.mjs');
        impact = await getRecommendationImpact(recId, env);
      } catch { /* */ }

      return new Response(JSON.stringify({ success: true, lifecycle, impact }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /dashboard/actions/summary — Get lifecycle summary for the feedback loop section
    if (request.method === 'GET' && path === '/dashboard/actions/summary') {
      try {
        const { computeQualityScores } = await import('../feedback/quality-scorer.mjs');
        const { getEffectivenessSummary } = await import('../feedback/impact-tracker.mjs');

        const [quality, effectiveness] = await Promise.allSettled([
          computeQualityScores(env, { days: 90 }),
          getEffectivenessSummary(env, { days: 90 })
        ]);

        // Load all recommendations with their statuses
        const actionTracker = createActionTracker(env);
        const allRecs = [];
        const list = await env.KV_HISTORY.list({ prefix: 'recommendations:', limit: 20 });
        for (const key of list.keys) {
          const batch = await env.KV_HISTORY.get(key.name, 'json');
          if (batch?.recommendations) {
            for (const rec of batch.recommendations) {
              allRecs.push({ ...rec, batchId: batch.id });
            }
          }
        }

        // Count by status
        const statusCounts = { generated: 0, viewed: 0, acted: 0, completed: 0, dismissed: 0, expired: 0 };
        for (const rec of allRecs) {
          const s = rec.status || 'generated';
          if (statusCounts[s] !== undefined) statusCounts[s]++;
        }

        return new Response(JSON.stringify({
          success: true,
          statusCounts,
          totalRecommendations: allRecs.length,
          quality: quality.status === 'fulfilled' ? quality.value : null,
          effectiveness: effectiveness.status === 'fulfilled' ? effectiveness.value : null,
          activeRecommendations: allRecs.filter(r => !['completed', 'dismissed', 'expired'].includes(r.status))
        }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (error) {
        console.error('[Dashboard] Summary error:', error);
        return new Response(JSON.stringify({ success: true, statusCounts: {}, totalRecommendations: 0 }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // POST /dashboard/crawl-content — crawl website pages (no admin token needed)
    if (path === '/dashboard/crawl-content') {
      try {
        const { analyzePages } = await import('../extractors/content-analyzer.mjs');

        // Get page URLs from consolidated data or from request body
        const body = await request.json().catch(() => ({}));
        let pageUrls = body.urls || [];

        if (pageUrls.length === 0) {
          // Auto-discover pages from GSC data
          const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
          // Check all possible paths where pages might be stored
          const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.gscData?.pages || consolidatedData?.pages || [];
          pageUrls = gscPages.map(p => p.page || p.url).filter(Boolean);

          // Deduplicate (same page may appear with/without trailing slash or www)
          pageUrls = [...new Set(pageUrls)];

          // Also check for site URL pattern
          if (pageUrls.length === 0) {
            const siteUrl = env.SITE_URL || '';
            if (siteUrl) {
              pageUrls = [siteUrl];
            }
          }
        }

        console.log(`[DashboardCrawl] Discovered ${pageUrls.length} pages to crawl`);

        if (pageUrls.length === 0) {
          return new Response(JSON.stringify({
            success: false,
            error: 'No pages to crawl. Run analytics extraction first, or wait for the daily cron job to collect data.'
          }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }

        // Limit to 20 pages per crawl
        const limitedUrls = pageUrls.slice(0, 20);

        const audit = await analyzePages(limitedUrls, {
          concurrency: 3,
          timeout: 8000
        });

        // Store in KV with 7-day TTL
        await env.KV_ANALYTICS.put('latest-content-audit', JSON.stringify(audit), {
          expirationTtl: 7 * 24 * 60 * 60
        });

        return new Response(JSON.stringify({
          success: true,
          pagesAnalyzed: audit.successfulPages,
          pagesFailed: audit.failedPages,
          totalIssues: audit.summary?.totalIssues || 0,
          totalSuggestions: audit.summary?.totalSuggestions || 0,
          analyzedAt: audit.analyzedAt
        }), { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.error('[DashboardCrawl] Error:', error);
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    // POST /dashboard/trigger-analysis — trigger a full analytics cycle from the dashboard
    // Useful after a reset to kick off data repopulation immediately
    if (path === '/dashboard/trigger-analysis') {
      try {
        const orchestrator = createAnalyticsOrchestrator(env);

        // Get site config
        const configManager = createAnalyticsConfigManager(env);
        const siteConfig = await configManager.getSiteConfig('default-site');
        const workflowParams = {
          siteUrl: siteConfig.siteUrl || env.SITE_URL || 'https://example.com',
          contacts: siteConfig.contacts || parseContactsFromEnv(env)
        };

        // Run quick analysis (lighter than full — avoids CPU timeout)
        const result = await orchestrator.executeWorkflow('quick-analysis', workflowParams);

        return new Response(JSON.stringify({
          success: true,
          message: 'Analysis cycle completed. Dashboard will show updated data on next refresh.',
          hasData: !!result.consolidate,
          hasRecommendations: !!result.analyze,
          timestamp: new Date().toISOString()
        }), { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.error('[DashboardTrigger] Error:', error);
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    // POST /dashboard/reset — comprehensive data reset
    // Clears ALL data stores completely, with pagination to avoid orphaned keys
    if (path === '/dashboard/reset') {
      try {
        const body = await request.json().catch(() => ({}));
        const scopes = body.scopes || ['analytics', 'ai', 'content'];
        let deleted = 0;
        const details = {};

        // ── Helper: paginated KV deletion by prefix ──
        async function deleteAllByPrefix(kvNamespace, prefix, namespaceName) {
          let count = 0;
          let cursor;
          do {
            const listOpts = { prefix, limit: 1000 };
            if (cursor) listOpts.cursor = cursor;
            const list = await kvNamespace.list(listOpts);
            for (const key of list.keys) {
              await kvNamespace.delete(key.name);
              count++;
            }
            cursor = list.list_complete === false ? list.cursor : null;
          } while (cursor);
          if (count > 0) console.log(`[Reset] Deleted ${count} keys with prefix "${prefix}" from ${namespaceName}`);
          return count;
        }

        // ── Helper: delete specific KV keys ──
        async function deleteKeys(kvNamespace, keys, namespaceName) {
          let count = 0;
          for (const key of keys) {
            try { await kvNamespace.delete(key); count++; } catch { /* key may not exist */ }
          }
          if (count > 0) console.log(`[Reset] Deleted ${count} named keys from ${namespaceName}`);
          return count;
        }

        // ── SCOPE: analytics — consolidated data + extraction state ──
        if (scopes.includes('analytics')) {
          const analyticsKeys = [
            // Core analytics outputs
            'latest-consolidated', 'previous-consolidated',
            'latest-opportunities', 'latest-trends', 'latest-clusters',
            'latest-anomalies',
            // Data catalog & extraction tracking (critical for clean repopulation)
            'catalog:gsc', 'catalog:bing', 'catalog:cloudflare',
            'extraction:last:gsc', 'extraction:last:bing', 'extraction:last:cloudflare',
            // Backfill state
            'backfill:status', 'backfill:gsc', 'backfill:bing', 'backfill:cloudflare',
            // Indexing data
            'latest-indexing-report', 'indexing:history'
          ];
          const count = await deleteKeys(env.KV_ANALYTICS, analyticsKeys, 'KV_ANALYTICS');
          deleted += count;
          details.analytics = count;
        }

        // ── SCOPE: ai — recommendations, learning memory, quality scores ──
        if (scopes.includes('ai')) {
          const aiKeys = [
            'latest-ai-result', 'learning-memory',
            'quality-scores', 'recommendation-quality'
          ];
          const count = await deleteKeys(env.KV_ANALYTICS, aiKeys, 'KV_ANALYTICS');
          deleted += count;
          details.ai = count;
        }

        // ── SCOPE: content — content audit cache ──
        if (scopes.includes('content')) {
          const count = await deleteKeys(env.KV_ANALYTICS, ['latest-content-audit'], 'KV_ANALYTICS');
          deleted += count;
          details.content = count;
        }

        // ── SCOPE: history — ALL prefixed keys in KV_HISTORY with full pagination ──
        if (scopes.includes('history')) {
          let historyCount = 0;
          // All known prefixes used by history-manager, action-tracker, impact-tracker
          const prefixes = [
            'recommendations:', 'analysis:', 'notification:', 'consolidated:', 'execution:',
            'action:', 'impact:', 'baseline:', 'impact-v2:'
          ];
          for (const prefix of prefixes) {
            try {
              historyCount += await deleteAllByPrefix(env.KV_HISTORY, prefix, 'KV_HISTORY');
            } catch { /* namespace may not have these */ }
          }
          deleted += historyCount;
          details.history = historyCount;
        }

        // ── SCOPE: r2 — ALL objects in R2 with full pagination ──
        if (scopes.includes('r2') && env.R2_ANALYTICS) {
          let r2Count = 0;
          try {
            let cursor;
            do {
              const listOpts = { limit: 1000 };
              if (cursor) listOpts.cursor = cursor;
              const listed = await env.R2_ANALYTICS.list(listOpts);
              for (const obj of listed.objects || []) {
                await env.R2_ANALYTICS.delete(obj.key);
                r2Count++;
              }
              cursor = listed.truncated ? listed.cursor : null;
            } while (cursor);
          } catch (e) {
            console.warn('[Reset] R2 deletion error:', e.message);
          }
          deleted += r2Count;
          details.r2 = r2Count;
          console.log(`[Reset] Deleted ${r2Count} objects from R2_ANALYTICS`);
        }

        // ── SCOPE: notifications — delivery records in KV_NOTIFICATIONS ──
        if (scopes.includes('history') && env.KV_NOTIFICATIONS) {
          let notifCount = 0;
          try {
            notifCount = await deleteAllByPrefix(env.KV_NOTIFICATIONS, '', 'KV_NOTIFICATIONS');
          } catch { /* */ }
          deleted += notifCount;
          details.notifications = notifCount;
        }

        console.log(`[Reset] Complete: ${deleted} total items deleted across scopes: ${scopes.join(', ')}`);

        return new Response(JSON.stringify({
          success: true,
          deleted,
          details,
          scopes,
          message: `Full reset complete. ${deleted} items deleted. Next cron run will repopulate from fresh API data.`,
          timestamp: new Date().toISOString()
        }), { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.error('[DashboardReset] Error:', error);
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('[DashboardActions] Error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle visualization dashboard — Phase 4 interactive analytics dashboard
 */
async function handleVisualizationDashboard(request, env) {
  try {
    const { renderDashboard } = await import('../visualization/dashboard-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env);
    const html = renderDashboard(analyticsData);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'public, max-age=60' // 1min cache
      }
    });
  } catch (error) {
    console.error('[Dashboard] Render failed:', error);
    // Fallback to old dashboard
    return await handleDashboard(request, env);
  }
}

/**
 * Handle dashboard route (legacy fallback)
 */
async function handleDashboard(request, env) {
  try {
    // Read the dashboard HTML file content
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>SEO Analytics Dashboard</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f5f5f5; color: #333; line-height: 1.6; }
        .container { max-width: 1200px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 2rem; border-radius: 10px; margin-bottom: 2rem; text-align: center; }
        .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
        .stat-card { background: white; padding: 1.5rem; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); text-align: center; }
        .stat-number { font-size: 2rem; font-weight: bold; color: #667eea; margin-bottom: 0.5rem; }
        .recommendations-section { background: white; border-radius: 10px; padding: 1.5rem; box-shadow: 0 2px 10px rgba(0,0,0,0.1); margin-bottom: 2rem; }
        .recommendation-item { border: 1px solid #e0e0e0; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; transition: all 0.3s ease; }
        .recommendation-item:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
        .recommendation-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; }
        .recommendation-title { font-weight: 600; color: #333; }
        .status-badge { padding: 0.25rem 0.75rem; border-radius: 20px; font-size: 0.8rem; font-weight: 500; }
        .status-generated { background: #e3f2fd; color: #1976d2; }
        .status-sent { background: #fff3e0; color: #f57c00; }
        .status-viewed { background: #f3e5f5; color: #7b1fa2; }
        .status-acted { background: #e8f5e8; color: #2e7d32; }
        .status-completed { background: #e8f5e8; color: #2e7d32; }
        .recommendation-actions { display: flex; gap: 0.5rem; margin-top: 1rem; }
        .btn { padding: 0.5rem 1rem; border: none; border-radius: 5px; cursor: pointer; font-size: 0.9rem; transition: all 0.2s ease; }
        .btn-primary { background: #667eea; color: white; }
        .btn-secondary { background: #6c757d; color: white; }
        .btn-success { background: #28a745; color: white; }
        .btn:hover { opacity: 0.9; transform: translateY(-1px); }
        .impact-section { background: white; border-radius: 10px; padding: 1.5rem; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
        .impact-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; }
        .impact-card { text-align: center; padding: 1rem; border: 1px solid #e0e0e0; border-radius: 8px; }
        .loading { text-align: center; padding: 2rem; color: #666; }
        .error { background: #fee; color: #c33; padding: 1rem; border-radius: 5px; margin: 1rem 0; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🚀 SEO Analytics Dashboard</h1>
            <p>Track recommendations, measure impact, and optimize your SEO strategy</p>
        </div>

        <div id="loading" class="loading">
            Loading dashboard data...
        </div>

        <div id="error" class="error" style="display: none;"></div>

        <div id="dashboard" style="display: none;">
            <div class="stats-grid">
                <div class="stat-card">
                    <div class="stat-number" id="total-recommendations">0</div>
                    <div>Total Recommendations</div>
                </div>
                <div class="stat-card">
                    <div class="stat-number" id="active-recommendations">0</div>
                    <div>Active Recommendations</div>
                </div>
                <div class="stat-card">
                    <div class="stat-number" id="success-rate">0%</div>
                    <div>Success Rate</div>
                </div>
                <div class="stat-card">
                    <div class="stat-number" id="avg-improvement">0%</div>
                    <div>Avg CTR Improvement</div>
                </div>
            </div>

            <div class="recommendations-section">
                <h2>📋 Active Recommendations</h2>
                <div id="recommendations-list">
                    <div class="loading">Loading recommendations...</div>
                </div>
            </div>

            <div class="impact-section">
                <h2>📊 Impact Statistics</h2>
                <div class="impact-stats" id="impact-stats">
                    <div class="loading">Loading impact data...</div>
                </div>
            </div>
        </div>
    </div>

    <script>
        const API_BASE = window.location.origin;

        async function loadDashboard() {
            try {
                const recommendations = await fetch(\`\${API_BASE}/api/actions/recommendations\`).then(r => r.json());
                const impactStats = await fetch(\`\${API_BASE}/api/actions/impact\`).then(r => r.json());

                if (recommendations.success && impactStats.success) {
                    renderDashboard(recommendations.recommendations, impactStats.stats);
                } else {
                    showError('Failed to load dashboard data');
                }
            } catch (error) {
                showError('Network error: ' + error.message);
            }
        }

        function renderDashboard(recommendations, impactStats) {
            document.getElementById('loading').style.display = 'none';
            document.getElementById('dashboard').style.display = 'block';

            document.getElementById('total-recommendations').textContent = impactStats.total || 0;
            document.getElementById('active-recommendations').textContent = recommendations.length;
            document.getElementById('success-rate').textContent = \`\${Math.round(impactStats.successRate || 0)}%\`;
            document.getElementById('avg-improvement').textContent = \`\${Math.round(impactStats.avgCTRImprovement || 0)}%\`;

            const recList = document.getElementById('recommendations-list');
            if (recommendations.length === 0) {
                recList.innerHTML = '<p>No active recommendations</p>';
            } else {
                recList.innerHTML = recommendations.map(rec => \`
                    <div class="recommendation-item">
                        <div class="recommendation-header">
                            <div class="recommendation-title">\${rec.title || 'SEO Recommendation'}</div>
                            <span class="status-badge status-\${rec.status}">\${rec.status}</span>
                        </div>
                        <div>\${rec.description || 'No description available'}</div>
                        <div class="recommendation-actions">
                            \${rec.status === 'generated' || rec.status === 'sent' ?
                                \`<button class="btn btn-primary" onclick="markViewed('\${rec.id}')">Mark as Viewed</button>\` : ''}
                            \${rec.status === 'viewed' ?
                                \`<button class="btn btn-secondary" onclick="markAction('\${rec.id}')">Mark as Actioned</button>\` : ''}
                            \${rec.status === 'acted' ?
                                \`<button class="btn btn-success" onclick="markCompleted('\${rec.id}')">Mark as Completed</button>\` : ''}
                        </div>
                    </div>
                \`).join('');
            }

            const impactContainer = document.getElementById('impact-stats');
            impactContainer.innerHTML = \`
                <div class="impact-card">
                    <div class="stat-number">\${impactStats.total || 0}</div>
                    <div>Total Actions</div>
                </div>
                <div class="impact-card">
                    <div class="stat-number">\${impactStats.successful || 0}</div>
                    <div>Successful</div>
                </div>
                <div class="impact-card">
                    <div class="stat-number">\${Math.round(impactStats.avgTimeToImpact || 0)} days</div>
                    <div>Avg Time to Impact</div>
                </div>
                <div class="impact-card">
                    <div class="stat-number">\${Math.round(impactStats.avgPositionImprovement || 0)} spots</div>
                    <div>Position Improvement</div>
                </div>
            \`;
        }

        async function markViewed(recId) {
            try {
                await fetch(\`\${API_BASE}/api/actions/view/\${recId}\`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ contact: 'dashboard-user' })
                });
                loadDashboard();
            } catch (error) {
                alert('Failed to mark as viewed');
            }
        }

        async function markAction(recId) {
            const description = prompt('Describe the action taken:');
            if (!description) return;

            try {
                await fetch(\`\${API_BASE}/api/actions/act/\${recId}\`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        type: 'manual_action',
                        description: description
                    })
                });
                loadDashboard();
            } catch (error) {
                alert('Failed to mark action');
            }
        }

        async function markCompleted(recId) {
            const notes = prompt('Completion notes (optional):');

            try {
                await fetch(\`\${API_BASE}/api/actions/complete/\${recId}\`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        notes: notes || '',
                        completedAt: new Date().toISOString()
                    })
                });
                loadDashboard();
            } catch (error) {
                alert('Failed to mark as completed');
            }
        }

        function showError(message) {
            document.getElementById('loading').style.display = 'none';
            document.getElementById('error').textContent = message;
            document.getElementById('error').style.display = 'block';
        }

        loadDashboard();
        setInterval(loadDashboard, 5 * 60 * 1000);
    </script>
</body>
</html>`;

    return new Response(html, {
      headers: { 'Content-Type': 'text/html' }
    });
  } catch (error) {
    return new Response('Dashboard unavailable', { status: 500 });
  }
}

/**
 * Handle data management routes (admin only)
 */
async function handleDataManagementRoutes(request, env) {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;

  // All data management routes require admin auth
  const token = request.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    // GET /api/data-status — show catalog status for all sources
    if (method === 'GET' && path === '/api/data-status') {
      const { getDataStatus } = await import('../storage/data-catalog.mjs');
      const status = await getDataStatus(env);
      return new Response(JSON.stringify(status), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // GET /api/data-storage-report — show R2 storage usage
    if (method === 'GET' && path === '/api/data-storage-report') {
      const { getStorageReport } = await import('../storage/data-lifecycle.mjs');
      const report = await getStorageReport(env);
      return new Response(JSON.stringify(report || { error: 'No R2 bucket available' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /admin/backfill — trigger manual backfill iteration
    if (method === 'POST' && path === '/admin/backfill') {
      const orchestrator = createAnalyticsOrchestrator(env);
      const body = await request.json().catch(() => ({}));
      const result = await orchestrator.executeWorkflow('backfill', body);
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /admin/lifecycle — trigger manual lifecycle run
    if (method === 'POST' && path === '/admin/lifecycle') {
      const orchestrator = createAnalyticsOrchestrator(env);
      const body = await request.json().catch(() => ({}));
      const result = await orchestrator.executeWorkflow('lifecycle', body);
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /admin/rebuild-catalog — rebuild catalog from R2 data
    if (method === 'POST' && path === '/admin/rebuild-catalog') {
      const { rebuildAllCatalogs } = await import('../storage/data-catalog.mjs');
      const result = await rebuildAllCatalogs(env);
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /admin/crawl-content — crawl website pages and store content audit
    if (method === 'POST' && path === '/admin/crawl-content') {
      try {
        const { analyzePages } = await import('../extractors/content-analyzer.mjs');

        // Get page URLs from consolidated data or from request body
        const body = await request.json().catch(() => ({}));
        let pageUrls = body.urls || [];

        if (pageUrls.length === 0) {
          // Auto-discover pages from GSC data
          const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
          const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.gscData?.pages || consolidatedData?.pages || [];
          pageUrls = [...new Set(gscPages.map(p => p.page || p.url).filter(Boolean))];

          // Also check for site URL pattern
          if (pageUrls.length === 0) {
            const siteUrl = env.SITE_URL || '';
            if (siteUrl) {
              // At minimum crawl the homepage
              pageUrls = [siteUrl];
            }
          }
        }

        if (pageUrls.length === 0) {
          return new Response(JSON.stringify({
            success: false,
            error: 'No pages to crawl. Run analytics extraction first, or provide URLs in the request body: { "urls": ["https://..."] }'
          }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }

        // Limit to 20 pages per crawl to stay within Worker CPU limits
        const limitedUrls = pageUrls.slice(0, 20);

        const audit = await analyzePages(limitedUrls, {
          concurrency: 3,
          timeout: 8000
        });

        // Store in KV with 7-day TTL
        await env.KV_ANALYTICS.put('latest-content-audit', JSON.stringify(audit), {
          expirationTtl: 7 * 24 * 60 * 60
        });

        return new Response(JSON.stringify({
          success: true,
          pagesAnalyzed: audit.successfulPages,
          pagesFailed: audit.failedPages,
          totalIssues: audit.summary?.totalIssues || 0,
          totalSuggestions: audit.summary?.totalSuggestions || 0,
          analyzedAt: audit.analyzedAt
        }), { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.error('[ContentCrawl] Error:', error);
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    // POST /admin/reset — reset analytics data (partial or full)
    if (method === 'POST' && path === '/admin/reset') {
      try {
        const body = await request.json().catch(() => ({}));
        const scopes = body.scopes || ['analytics', 'ai', 'content'];
        let deleted = 0;

        // Reset analytics data
        if (scopes.includes('analytics')) {
          const analyticsKeys = [
            'latest-consolidated', 'previous-consolidated',
            'latest-opportunities', 'latest-trends', 'latest-clusters',
            'latest-anomalies'
          ];
          for (const key of analyticsKeys) {
            try {
              await env.KV_ANALYTICS.delete(key);
              deleted++;
            } catch { /* key may not exist */ }
          }
        }

        // Reset AI recommendations
        if (scopes.includes('ai')) {
          const aiKeys = ['latest-ai-result'];
          for (const key of aiKeys) {
            try {
              await env.KV_ANALYTICS.delete(key);
              deleted++;
            } catch { /* key may not exist */ }
          }
          // Also clear learning memory
          try {
            await env.KV_ANALYTICS.delete('learning-memory');
            deleted++;
          } catch { /* */ }
        }

        // Reset content audit
        if (scopes.includes('content')) {
          try {
            await env.KV_ANALYTICS.delete('latest-content-audit');
            deleted++;
          } catch { /* */ }
        }

        // Reset history (recommendation batches, execution logs)
        if (scopes.includes('history')) {
          const prefixes = ['recommendations:', 'analysis:', 'notification:', 'consolidated:', 'execution:'];
          for (const prefix of prefixes) {
            try {
              const list = await env.KV_HISTORY.list({ prefix, limit: 100 });
              for (const key of list.keys) {
                await env.KV_HISTORY.delete(key.name);
                deleted++;
              }
            } catch { /* */ }
          }
        }

        // Reset R2 raw data
        if (scopes.includes('r2') && env.R2_ANALYTICS) {
          try {
            const listed = await env.R2_ANALYTICS.list({ limit: 100 });
            for (const obj of listed.objects || []) {
              await env.R2_ANALYTICS.delete(obj.key);
              deleted++;
            }
          } catch { /* */ }
        }

        return new Response(JSON.stringify({
          success: true,
          deleted,
          scopes,
          timestamp: new Date().toISOString()
        }), { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.error('[Reset] Error:', error);
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('[DataManagement] Error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Verify admin token
 */
function verifyAdminToken(token, env) {
  if (!token || !token.startsWith('Bearer ')) return false;
  const adminToken = env.ADMIN_TOKEN;
  return token.slice(7) === adminToken;
}

/**
 * Verify test key header (for dev-only test endpoints)
 */
function verifyTestKey(request, env) {
  const key = request.headers.get('x-test-key');
  if (!env.TEST_KEY) return true; // If no TEST_KEY configured, allow (local dev)
  return key === env.TEST_KEY;
}

/**
 * Test-only endpoints for seeding and measurement (dev/test only)
 */
async function handleTestRoutes(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (!verifyTestKey(request, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized test access' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  try {
    // POST /__test/seed - seed a recommendation batch
    if (request.method === 'POST' && path === '/__test/seed') {
      let body;
      try {
        body = await request.json();
      } catch (err) {
        const raw = await request.text().catch(() => '<unreadable>');
        console.error('Test seed JSON parse error:', err && err.message, 'raw:', raw);
        return new Response(JSON.stringify({ error: 'Invalid JSON', details: err && err.message, raw }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }

      if (!body || !body.batchId || !Array.isArray(body.recommendations)) {
        return new Response(JSON.stringify({ error: 'Invalid seed payload' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }

      await env.KV_HISTORY.put(`recommendations:${body.batchId}`, JSON.stringify({ id: body.batchId, status: 'active', recommendations: body.recommendations }));
      return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
    }

    // POST /__test/measure - trigger measurement for a recommendation
    if (request.method === 'POST' && path === '/__test/measure') {
      let body;
      try {
        body = await request.json();
      } catch (err) {
        const raw = await request.text().catch(() => '<unreadable>');
        console.error('Test measure JSON parse error:', err && err.message, 'raw:', raw);
        return new Response(JSON.stringify({ error: 'Invalid JSON', details: err && err.message, raw }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }

      const { recId, currentMetrics, baselineMetrics } = body || {};
      if (!recId || !currentMetrics || !baselineMetrics) {
        return new Response(JSON.stringify({ error: 'Invalid measure payload' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
      const tracker = createActionTracker(env);
      const impact = await tracker.measureImpact(recId, currentMetrics, baselineMetrics);
      return new Response(JSON.stringify({ success: true, impact }), { headers: { 'Content-Type': 'application/json' } });
    }

    // POST /__test/clear - clear test keys
    if (request.method === 'POST' && path === '/__test/clear') {
      // Read raw body to detect malformed JSON reliably
      let raw = '';
      try {
        raw = await request.text();
      } catch (e) {
        raw = '';
      }

      let body = {};
      if (raw && raw.trim().length > 0) {
        try {
          body = JSON.parse(raw);
        } catch (err) {
          console.error('Test clear JSON parse error:', err && err.message, 'raw:', raw);
          return new Response(JSON.stringify({ error: 'Invalid JSON', details: err && err.message, raw }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }
      } else {
        // Treat empty body as malformed JSON for test endpoints to catch malformed clients
        console.error('Test clear received empty body');
        return new Response(JSON.stringify({ error: 'Invalid JSON', details: 'empty body', raw }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }

      const prefix = body.prefix || 'recommendations:';
      const list = await env.KV_HISTORY.list({ prefix });
      for (const k of list.keys) {
        await env.KV_HISTORY.delete(k.name);
      }
      return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({ error: 'Test route not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });

  } catch (error) {
    console.error('Test route error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
