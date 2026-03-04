/**
 * Admin Routes — Handler for /admin/*, /api/data-*, and /__test/* endpoints
 *
 * Contains data management routes (require admin auth), test-only routes,
 * and the legacy dashboard fallback.
 */

import { createAnalyticsOrchestrator } from '../ai/analytics-orchestrator.mjs';
import { TTL } from '../config/ttl.mjs';

/**
 * Handle data management routes (admin only)
 */
export async function handleDataManagementRoutes(request, env, verifyAdminToken, tenant = null) {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;
  const _kvGet = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
  const _kvPut = tenant ? (k, v, o) => tenant.kvPut(k, v, o) : (k, v, o) => env.KV_ANALYTICS.put(k, v, o);
  const _kvDel = tenant ? (k) => tenant.kvDelete(k) : (k) => env.KV_ANALYTICS.delete(k);
  const _histGet = tenant ? (k, t) => tenant.historyGet(k, t) : (k, t) => env.KV_HISTORY.get(k, t);
  const _histPut = tenant ? (k, v, o) => tenant.historyPut(k, v, o) : (k, v, o) => env.KV_HISTORY.put(k, v, o);
  const _histDel = tenant ? (k) => tenant.historyDelete(k) : (k) => env.KV_HISTORY.delete(k);
  const _histList = tenant ? (o) => tenant.historyList(o) : (o) => env.KV_HISTORY.list(o);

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

    // GET /api/health — operations health summary (last 24h)
    if (method === 'GET' && path === '/api/health') {
      const { getHealthSummary } = await import('../utils/operation-logger.mjs');
      const kvPrefix = tenant ? `${tenant.siteId}:` : '';
      const health = await getHealthSummary(env.KV_ANALYTICS, kvPrefix);
      return new Response(JSON.stringify(health), {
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
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const body = await request.json().catch(() => ({}));
      const result = await orchestrator.executeWorkflow('backfill', body);
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /admin/lifecycle — trigger manual lifecycle run
    if (method === 'POST' && path === '/admin/lifecycle') {
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const body = await request.json().catch(() => ({}));
      const result = await orchestrator.executeWorkflow('lifecycle', body);
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /admin/run-analytics — trigger manual analytics workflow
    if (method === 'POST' && path === '/admin/run-analytics') {
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const body = await request.json().catch(() => ({}));
      const workflowName = body.workflow || 'quick-analysis'; // default to quick-analysis
      const result = await orchestrator.executeWorkflow(workflowName, body);
      return new Response(JSON.stringify({ success: true, workflow: workflowName, result }), {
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

        const body = await request.json().catch(() => ({}));
        let pageUrls = body.urls || [];

        if (pageUrls.length === 0) {
          const consolidatedData = await _kvGet('latest-consolidated', 'json');
          const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.gscData?.pages || consolidatedData?.pages || [];
          pageUrls = [...new Set(gscPages.map(p => p.page || p.url).filter(Boolean))];

          if (pageUrls.length === 0) {
            const siteUrl = (tenant ? tenant.getSiteUrl() : env.SITE_URL) || '';
            if (siteUrl) pageUrls = [siteUrl];
          }
        }

        if (pageUrls.length === 0) {
          return new Response(JSON.stringify({
            success: false,
            error: 'No pages to crawl. Run analytics extraction first, or provide URLs in the request body: { "urls": ["https://..."] }'
          }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }

        const limitedUrls = pageUrls.slice(0, 20);
        const audit = await analyzePages(limitedUrls, { concurrency: 3, env });

        await _kvPut('latest-content-audit', JSON.stringify(audit), {
          expirationTtl: TTL.CONSOLIDATED_DATA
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

        if (scopes.includes('analytics')) {
          const analyticsKeys = [
            'latest-consolidated', 'previous-consolidated',
            'latest-opportunities', 'latest-trends', 'latest-clusters',
            'latest-anomalies'
          ];
          for (const key of analyticsKeys) {
            try { await _kvDel(key); deleted++; } catch { /* */ }
          }
        }

        if (scopes.includes('ai')) {
          for (const key of ['latest-ai-result', 'learning-memory']) {
            try { await _kvDel(key); deleted++; } catch { /* */ }
          }
        }

        if (scopes.includes('content')) {
          try { await _kvDel('latest-content-audit'); deleted++; } catch { /* */ }
        }

        if (scopes.includes('history')) {
          const prefixes = ['recommendations:', 'analysis:', 'notification:', 'consolidated:', 'execution:'];
          for (const prefix of prefixes) {
            try {
              const list = await _histList({ prefix, limit: 100 });
              for (const key of list.keys) {
                await _histDel(key.name);
                deleted++;
              }
            } catch { /* */ }
          }
        }

        if (scopes.includes('r2') && env.R2_ANALYTICS) {
          try {
            // In SaaS mode, only delete tenant-scoped R2 objects
            const listPrefix = tenant && tenant.deployMode === 'saas' ? { prefix: `${tenant.siteId}/`, limit: 100 } : { limit: 100 };
            const listed = await env.R2_ANALYTICS.list(listPrefix);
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
 * Test-only endpoints for seeding and measurement (dev/test only)
 */
export async function handleTestRoutes(request, env, verifyTestKey) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (!verifyTestKey(request, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized test access' }), {
      status: 401, headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const { createActionTracker } = await import('../ai/action-tracker.mjs');

    // POST /__test/seed - seed a recommendation batch
    if (request.method === 'POST' && path === '/__test/seed') {
      let body;
      try {
        body = await request.json();
      } catch (err) {
        const raw = await request.text().catch(() => '<unreadable>');
        console.error('Test seed JSON parse error:', err && err.message, 'raw:', raw);
        return new Response(JSON.stringify({ error: 'Invalid JSON', details: err && err.message, raw }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }

      if (!body || !body.batchId || !Array.isArray(body.recommendations)) {
        return new Response(JSON.stringify({ error: 'Invalid seed payload' }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }

      await env.KV_HISTORY.put(`recommendations:${body.batchId}`, JSON.stringify({
        id: body.batchId, status: 'active', recommendations: body.recommendations
      }));
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /__test/measure - trigger measurement for a recommendation
    if (request.method === 'POST' && path === '/__test/measure') {
      let body;
      try {
        body = await request.json();
      } catch (err) {
        const raw = await request.text().catch(() => '<unreadable>');
        console.error('Test measure JSON parse error:', err && err.message, 'raw:', raw);
        return new Response(JSON.stringify({ error: 'Invalid JSON', details: err && err.message, raw }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }

      const { recId, currentMetrics, baselineMetrics } = body || {};
      if (!recId || !currentMetrics || !baselineMetrics) {
        return new Response(JSON.stringify({ error: 'Invalid measure payload' }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }
      const tracker = createActionTracker(env);
      const impact = await tracker.measureImpact(recId, currentMetrics, baselineMetrics);
      return new Response(JSON.stringify({ success: true, impact }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /__test/clear - clear test keys
    if (request.method === 'POST' && path === '/__test/clear') {
      let raw = '';
      try { raw = await request.text(); } catch (e) { raw = ''; }

      let body = {};
      if (raw && raw.trim().length > 0) {
        try {
          body = JSON.parse(raw);
        } catch (err) {
          console.error('Test clear JSON parse error:', err && err.message, 'raw:', raw);
          return new Response(JSON.stringify({ error: 'Invalid JSON', details: err && err.message, raw }), {
            status: 400, headers: { 'Content-Type': 'application/json' }
          });
        }
      } else {
        console.error('Test clear received empty body');
        return new Response(JSON.stringify({ error: 'Invalid JSON', details: 'empty body', raw }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }

      const prefix = body.prefix || 'recommendations:';
      const list = await env.KV_HISTORY.list({ prefix, limit: 500 });
      for (const k of list.keys) {
        await env.KV_HISTORY.delete(k.name);
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify({ error: 'Test route not found' }), {
      status: 404, headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Test route error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle dashboard route (legacy fallback)
 */
export async function handleLegacyDashboard(request, env) {
  try {
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Analytics Dashboard</title>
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
            <h1>🚀 Analytics Dashboard</h1>
            <p>Track recommendations, measure impact, and optimize your SEO strategy</p>
        </div>
        <div id="loading" class="loading">Loading dashboard data...</div>
        <div id="error" class="error" style="display: none;"></div>
        <div id="dashboard" style="display: none;">
            <div class="stats-grid">
                <div class="stat-card"><div class="stat-number" id="total-recommendations">0</div><div>Total Recommendations</div></div>
                <div class="stat-card"><div class="stat-number" id="active-recommendations">0</div><div>Active Recommendations</div></div>
                <div class="stat-card"><div class="stat-number" id="success-rate">0%</div><div>Success Rate</div></div>
                <div class="stat-card"><div class="stat-number" id="avg-improvement">0%</div><div>Avg CTR Improvement</div></div>
            </div>
            <div class="recommendations-section">
                <h2>📋 Active Recommendations</h2>
                <div id="recommendations-list"><div class="loading">Loading recommendations...</div></div>
            </div>
            <div class="impact-section">
                <h2>📊 Impact Statistics</h2>
                <div class="impact-stats" id="impact-stats"><div class="loading">Loading impact data...</div></div>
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
                } else { showError('Failed to load dashboard data'); }
            } catch (error) { showError('Network error: ' + error.message); }
        }
        function renderDashboard(recommendations, impactStats) {
            document.getElementById('loading').style.display = 'none';
            document.getElementById('dashboard').style.display = 'block';
            document.getElementById('total-recommendations').textContent = impactStats.total || 0;
            document.getElementById('active-recommendations').textContent = recommendations.length;
            document.getElementById('success-rate').textContent = \`\${Math.round(impactStats.successRate || 0)}%\`;
            document.getElementById('avg-improvement').textContent = \`\${Math.round(impactStats.avgCTRImprovement || 0)}%\`;
            const recList = document.getElementById('recommendations-list');
            if (recommendations.length === 0) { recList.innerHTML = '<p>No active recommendations</p>'; }
            else {
                recList.innerHTML = recommendations.map(rec => \`
                    <div class="recommendation-item">
                        <div class="recommendation-header">
                            <div class="recommendation-title">\${rec.title || 'SEO Recommendation'}</div>
                            <span class="status-badge status-\${rec.status}">\${rec.status}</span>
                        </div>
                        <div>\${rec.description || 'No description available'}</div>
                        <div class="recommendation-actions">
                            \${rec.status === 'generated' || rec.status === 'sent' ? \`<button class="btn btn-primary" onclick="markViewed('\${rec.id}')">Mark as Viewed</button>\` : ''}
                            \${rec.status === 'viewed' ? \`<button class="btn btn-secondary" onclick="markAction('\${rec.id}')">Mark as Actioned</button>\` : ''}
                            \${rec.status === 'acted' ? \`<button class="btn btn-success" onclick="markCompleted('\${rec.id}')">Mark as Completed</button>\` : ''}
                        </div>
                    </div>\`).join('');
            }
            const impactContainer = document.getElementById('impact-stats');
            impactContainer.innerHTML = \`
                <div class="impact-card"><div class="stat-number">\${impactStats.total || 0}</div><div>Total Actions</div></div>
                <div class="impact-card"><div class="stat-number">\${impactStats.successful || 0}</div><div>Successful</div></div>
                <div class="impact-card"><div class="stat-number">\${Math.round(impactStats.avgTimeToImpact || 0)} days</div><div>Avg Time to Impact</div></div>
                <div class="impact-card"><div class="stat-number">\${Math.round(impactStats.avgPositionImprovement || 0)} spots</div><div>Position Improvement</div></div>\`;
        }
        async function markViewed(recId) {
            try { await fetch(\`\${API_BASE}/api/actions/view/\${recId}\`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact: 'dashboard-user' }) }); loadDashboard(); }
            catch (error) { alert('Failed to mark as viewed'); }
        }
        async function markAction(recId) {
            const description = prompt('Describe the action taken:');
            if (!description) return;
            try { await fetch(\`\${API_BASE}/api/actions/act/\${recId}\`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'manual_action', description }) }); loadDashboard(); }
            catch (error) { alert('Failed to mark action'); }
        }
        async function markCompleted(recId) {
            const notes = prompt('Completion notes (optional):');
            try { await fetch(\`\${API_BASE}/api/actions/complete/\${recId}\`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: notes || '', completedAt: new Date().toISOString() }) }); loadDashboard(); }
            catch (error) { alert('Failed to mark as completed'); }
        }
        function showError(message) { document.getElementById('loading').style.display = 'none'; document.getElementById('error').textContent = message; document.getElementById('error').style.display = 'block'; }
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
