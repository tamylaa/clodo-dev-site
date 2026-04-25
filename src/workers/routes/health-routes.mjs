/**
 * Health & Trigger Routes
 *
 * GET  /health   — System health check
 * POST /trigger  — Manual pipeline trigger (admin-only)
 */

import { createLogger } from '@tamyla/clodo-framework';
import { parseContactsFromEnv } from '../../notifications/index.js';
import { verifyAdminToken } from '../middleware.mjs';
import { recordPipelineRun, extractDataProof } from '../../observability/execution-tracker.mjs';

// ─── Health Check ────────────────────────────────────────────────────────────

export async function handleHealthCheck(request, env) {
  const logger = createLogger('health-check');

  try {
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

    // AI Engine health check
    try {
      const { createAiEngineClient } = await import('../../ai/ai-engine-client.mjs');
      const aiEngine = createAiEngineClient(env);
      if (aiEngine.enabled) {
        const available = await aiEngine.isAvailable();
        checks.push({
          name: 'ai_engine',
          status: available ? 'healthy' : 'degraded',
          connectionMethod: env.AI_ENGINE ? 'service-binding' : 'http',
          message: available ? 'AI Engine responding' : 'AI Engine unreachable',
        });
      } else {
        checks.push({
          name: 'ai_engine',
          status: 'not_configured',
          message: 'AI Engine not configured (optional)',
        });
      }
    } catch (error) {
      checks.push({ name: 'ai_engine', status: 'unhealthy', error: error.message });
    }

    const hasUnhealthy = checks.some((check) => check.status === 'unhealthy');
    const hasDegraded = checks.some((check) => check.status === 'degraded');
    const overallStatus = hasUnhealthy ? 'unhealthy' : hasDegraded ? 'degraded' : 'healthy';

    const response = {
      status: overallStatus,
      service: 'visibility-analytics',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      checks,
    };

    logger.info('Health check completed', { status: overallStatus });

    return new Response(JSON.stringify(response), {
      status: hasUnhealthy ? 503 : 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error('Health check failed', { error: error.message });

    return new Response(
      JSON.stringify({
        status: 'unhealthy',
        service: 'visibility-analytics',
        error: 'Health check failed',
        timestamp: new Date().toISOString(),
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

// ─── Manual Trigger ──────────────────────────────────────────────────────────

export async function handleManualTrigger(request, env, ctx) {
  const logger = createLogger('manual-trigger');
  const token = request.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const triggerStart = Date.now();
  try {
    const { createAnalyticsOrchestrator } = await import('../../ai/analytics-orchestrator.mjs');
    const orchestrator = createAnalyticsOrchestrator(env);
    const workflowParams = {
      siteUrl: env.SITE_URL || '',
      contacts: parseContactsFromEnv(env),
    };

    // Phase 1: Extract + consolidate (synchronous, fast ~15s)
    const result = await orchestrator.executeWorkflow('refresh-only', workflowParams);

    // Record execution in unified tracker — with data proof
    const dataProof = extractDataProof(result);
    await recordPipelineRun(env.KV_ANALYTICS, {
      source: 'trigger',
      workflow: 'refresh-only',
      durationMs: Date.now() - triggerStart,
      success: !result.extractionError,
      error: result.extractionError || null,
      details: { hasExtraction: !result.extractionError, phase: 'sync', dataProof },
    });

    // Phase 2: AI analysis in background (best-effort)
    if (ctx && ctx.waitUntil) {
      const bgOrchestrator = createAnalyticsOrchestrator(env);
      const bgStart = Date.now();
      ctx.waitUntil(
        bgOrchestrator
          .executeWorkflow('analysis-only', workflowParams)
          .then(async (r) => {
            logger.info('Trigger background AI analysis complete', {
              hasRecommendations: Boolean(r.analyze),
            });
            const bgProof = extractDataProof(r);
            await recordPipelineRun(env.KV_ANALYTICS, {
              source: 'trigger',
              workflow: 'analysis-only',
              durationMs: Date.now() - bgStart,
              success: true,
              details: {
                hasRecommendations: Boolean(r.analyze),
                phase: 'background',
                dataProof: bgProof,
              },
            });
          })
          .catch(async (err) => {
            logger.error('Trigger background AI failed (non-fatal)', { message: err.message });
            await recordPipelineRun(env.KV_ANALYTICS, {
              source: 'trigger',
              workflow: 'analysis-only',
              durationMs: Date.now() - bgStart,
              success: false,
              error: err.message,
              details: { phase: 'background' },
            });
          })
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: result.extractionError
          ? 'Data refreshed with errors — AI analysis updating in background.'
          : 'Data refreshed. AI analysis updating in background.',
        hasExtraction: !result.extractionError,
        analysisUpdating: true,
        error: result.extractionError || undefined,
        timestamp: new Date().toISOString(),
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    logger.error('Trigger extract failed', { message: error.message });
    await recordPipelineRun(env.KV_ANALYTICS, {
      source: 'trigger',
      workflow: 'refresh-only',
      durationMs: Date.now() - triggerStart,
      success: false,
      error: error.message,
    });
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message,
        timestamp: new Date().toISOString(),
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
