/**
 * API Routes — Handler for /api/* endpoints
 *
 * Contains action tracking, feedback/learning loop, and analytics data API routes.
 * Also exports loadLatestAnalyticsData() used by dashboard visualization.
 */

import { createActionTracker } from '../ai/action-tracker.mjs';

/**
 * Handle action tracking API routes
 */
export async function handleActionRoutes(request, env) {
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
export async function handleFeedbackRoutes(request, env) {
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
export async function handleAnalyticsAPI(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    // GET /api/analytics/overview — all chart data in one call
    if (request.method === 'GET' && path === '/api/analytics/overview') {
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
 * Load latest consolidated + intelligence + AI data from KV storage.
 * Used by both the analytics API and the dashboard visualization.
 */
export async function loadLatestAnalyticsData(env) {
  const result = {
    consolidatedData: null,
    opportunities: null,
    trends: null,
    clusters: null,
    aiResult: null,
    recommendationBatches: [],
    contentAudit: null,
    intentAnalysis: null,
    serpAnalysis: null,
    indexingResults: null,
    anomalyResults: null
  };

  try {
    result.consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json') || {};
    result.opportunities = await env.KV_ANALYTICS.get('latest-opportunities', 'json');
    result.trends = await env.KV_ANALYTICS.get('latest-trends', 'json');
    result.clusters = await env.KV_ANALYTICS.get('latest-clusters', 'json');
    result.aiResult = await env.KV_ANALYTICS.get('latest-ai-result', 'json');
    result.contentAudit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');

    // Phase 17: Competitive intelligence data
    result.intentAnalysis = await env.KV_ANALYTICS.get('latest-intent-analysis', 'json');
    result.serpAnalysis = await env.KV_ANALYTICS.get('latest-serp-analysis', 'json');
    result.indexingResults = await env.KV_ANALYTICS.get('latest-indexing', 'json');
    result.anomalyResults = await env.KV_ANALYTICS.get('latest-anomalies', 'json');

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
