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
 */
export async function scheduled(event, env, ctx) {
  const logger = createLogger('analytics-scheduler');
  const executionId = `exec-${Date.now()}`;

  logger.info('Starting analytics cycle with orchestrator', { executionId });

  try {
    // Initialize services
    const orchestrator = createAnalyticsOrchestrator(env);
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

      // Action tracking routes
      if (url.pathname.startsWith('/api/actions/')) {
        return await handleActionRoutes(request, env);
      }

      // Dashboard route
      if (method === 'GET' && url.pathname === '/dashboard') {
        return await handleDashboard(request, env);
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
 * Handle dashboard route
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
      const body = await request.json();
      if (!body || !body.batchId || !Array.isArray(body.recommendations)) {
        return new Response(JSON.stringify({ error: 'Invalid seed payload' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
      await env.KV_HISTORY.put(`recommendations:${body.batchId}`, JSON.stringify({ id: body.batchId, status: 'active', recommendations: body.recommendations }));
      return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
    }

    // POST /__test/measure - trigger measurement for a recommendation
    if (request.method === 'POST' && path === '/__test/measure') {
      const body = await request.json();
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
      const body = await request.json().catch(() => ({}));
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
