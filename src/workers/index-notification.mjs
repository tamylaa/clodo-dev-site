/**
 * Main Cloudflare Worker Handler - Notification Edition
 * Thin router that delegates to focused route modules.
 *
 * Handles: scheduled cron jobs, health checks, manual triggers,
 * and routes requests to the appropriate handler module.
 */

import { createLogger } from '@tamyla/clodo-framework';
import { createAnalyticsOrchestrator } from '../ai/analytics-orchestrator.mjs';
import { createAnalyticsFeatureFlags } from '../ai/feature-flags.mjs';
import { createAnalyticsConfigManager } from '../ai/config-manager.mjs';
import { parseContactsFromEnv } from '../notifications/index.js';
import { createActionTracker } from '../ai/action-tracker.mjs';

// ── Route handler modules ──────────────────────────────────────────
import { handleDashboardActions } from './dashboard-actions.mjs';
import { handleActionRoutes, handleFeedbackRoutes, handleAnalyticsAPI, handleAIRoutes, loadLatestAnalyticsData } from './api-routes.mjs';
import { handleDataManagementRoutes, handleTestRoutes, handleLegacyDashboard } from './admin-routes.mjs';

// ── Multi-tenancy ──────────────────────────────────────────────────
import { resolveTenantContext, resolveTenantContextForSite, listAllTenants } from '../tenancy/tenant-context.mjs';
import { handleTenantRoutes } from '../tenancy/tenant-api.mjs';


// ═══════════════════════════════════════════════════════════════════
// API SECURITY — Auth, Rate Limiting, CORS
// ═══════════════════════════════════════════════════════════════════

/**
 * Check whether a request is from the same-origin dashboard (Referer/Origin match)
 * or carries a valid bearer token.
 */
function isAuthorizedAPIRequest(request, env) {
  // Bearer token always works (for external tools / scripts)
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  // Same-origin: the browser sends Origin or Referer from the cockpit/dashboard
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const workerUrl = new URL(request.url);
  const self = workerUrl.origin; // e.g. https://visibility-analytics.wetechfounders.workers.dev

  if (origin === self || referer.startsWith(self + '/')) return true;

  return false;
}

/**
 * Check whether a request comes from a Cloudflare service binding
 * (internal fetch) or an admin bearer token.
 *
 * Service-binding calls have the artificial hostname we set in the
 * Shopify app (e.g. "https://internal/...") — Cloudflare preserves
 * the URL but the request actually arrives over the internal mesh.
 * Since there is no external DNS for "internal", calls from the
 * public internet cannot have this hostname. We also accept admin
 * tokens for manual testing.
 */
function isServiceBindingOrAdmin(request, env) {
  // Admin bearer token always allowed
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  // Service-binding detection heuristic:
  // Cloudflare Workers service bindings set a special header
  // and the URL hostname matches whatever the caller used (e.g. "internal").
  // Additionally, service binding requests have no Origin header and
  // arrive from within the Cloudflare network.
  const url = new URL(request.url);

  // If the request arrived via a service binding, Cloudflare injects
  // 'MF-Service-Worker' or we can check the artificial hostname.
  // However, the most reliable signal is that no public DNS resolves
  // to "internal" — so if the hostname is anything other than our
  // public routes, it must be a service binding.
  const publicHosts = [
    'visibility.clodo.dev',
    'visibility-analytics.wetechfounders.workers.dev',
  ];
  if (!publicHosts.includes(url.hostname)) {
    // This request arrived with a non-public hostname → service binding
    return true;
  }

  return false;
}

/**
 * KV-backed rate limiter for expensive operations (AI generation).
 * Returns { allowed: boolean, retryAfter?: number }.
 */
async function checkRateLimit(env, key, maxRequests, windowSeconds) {
  const kvKey = `ratelimit:${key}`;
  try {
    const stored = await env.KV_ANALYTICS.get(kvKey, 'json');
    const now = Date.now();

    if (!stored || now - stored.windowStart > windowSeconds * 1000) {
      // New window
      await env.KV_ANALYTICS.put(kvKey, JSON.stringify({ count: 1, windowStart: now }), {
        expirationTtl: windowSeconds + 60
      });
      return { allowed: true };
    }

    if (stored.count >= maxRequests) {
      const retryAfter = Math.ceil((stored.windowStart + windowSeconds * 1000 - now) / 1000);
      return { allowed: false, retryAfter };
    }

    stored.count++;
    await env.KV_ANALYTICS.put(kvKey, JSON.stringify(stored), {
      expirationTtl: windowSeconds + 60
    });
    return { allowed: true };
  } catch {
    return { allowed: true }; // fail-open: don't block on KV errors
  }
}

/** Standard CORS headers for API responses */
function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400'
  };
}

/** Wrap any Response with CORS headers (clones to avoid immutable headers) */
function withCors(response, request) {
  const merged = new Response(response.body, response);
  for (const [k, v] of Object.entries(corsHeaders(request))) {
    merged.headers.set(k, v);
  }
  return merged;
}

/** JSON error response with CORS */
function jsonError(message, status, request) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(request) }
  });
}


// ═══════════════════════════════════════════════════════════════════
// SCHEDULED HANDLER — Cron job entry point
// ═══════════════════════════════════════════════════════════════════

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

  // ── Multi-tenant iteration ───────────────────────────────────────
  // In SaaS mode, runs the pipeline for EACH registered tenant.
  // In dedicated mode, runs for the single tenant derived from env.
  const tenantIds = await listAllTenants(env);
  console.log(`[Scheduled] Processing ${tenantIds.length} tenant(s): ${tenantIds.join(', ')}`);

  for (const tenantId of tenantIds) {
    try {
      const tenant = await resolveTenantContextForSite(env, tenantId);
      console.log(`[Scheduled] ── Tenant: ${tenant.siteId} (${tenant.domain}) ──`);
      await _runScheduledForTenant(tenant, cron, executionId, logger);
    } catch (error) {
      console.error(`[Scheduled] ❌ Tenant '${tenantId}' failed: ${error.message}`);
      // Continue to next tenant — don't let one failure block others
    }
  }
}

/**
 * Run the scheduled pipeline for a single tenant.
 * Extracted from the original monolithic scheduled() handler.
 */
async function _runScheduledForTenant(tenant, cron, executionId, logger) {
  try {
    const orchestrator = createAnalyticsOrchestrator(tenant.env, null, tenant);

    // ── Weekly lifecycle: rollups + re-validation ─────────────────────
    if (cron === '0 3 * * 7') {
      console.log(`[Scheduled:${tenant.siteId}] Running weekly lifecycle management...`);
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false });
      console.log(`[Scheduled:${tenant.siteId}] ✓ Weekly lifecycle complete`);
      return;
    }

    // ── Monthly deep cleanup: archive + purge ─────────────────────────
    if (cron === '0 4 1 * *') {
      console.log(`[Scheduled:${tenant.siteId}] Running monthly deep cleanup...`);
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false, deep: true });
      console.log(`[Scheduled:${tenant.siteId}] ✓ Monthly cleanup complete`);
      return;
    }

    // ── Daily: extraction + analysis (default) ────────────────────────
    try {
      const lastRun = await tenant.kvGet('cron:last-daily-success');
      if (lastRun) {
        const hoursSince = (Date.now() - new Date(lastRun).getTime()) / (1000 * 60 * 60);
        if (hoursSince > 26) {
          console.warn(`[Scheduled:${tenant.siteId}] ⚠ Stale data detected: last successful daily run was ${hoursSince.toFixed(1)}h ago`);
        }
      }
    } catch { /* non-critical */ }

    const featureFlags = createAnalyticsFeatureFlags(tenant.env);

    const useParallelProcessing = await featureFlags.shouldUseParallelProcessing();
    const workflowName = useParallelProcessing ? 'full-analytics' : 'quick-analysis';

    const workflowParams = {
      siteUrl: tenant.getSiteUrl(),
      contacts: tenant.config?.notifications?.channels?.email?.recipient
        ? [{ type: 'email', address: tenant.config.notifications.channels.email.recipient }]
        : parseContactsFromEnv(tenant.env)
    };

    const result = await orchestrator.executeWorkflow(workflowName, workflowParams);

    // Record successful run timestamp for staleness detection
    await tenant.kvPut('cron:last-daily-success', new Date().toISOString(), {
      expirationTtl: 86400 * 7
    });

    // Measure impact for completed actions
    const actionTracker = createActionTracker(tenant.env);
    await measureActionImpacts(actionTracker, result.extract, tenant.env, tenant);

    // Auto-crawl content audit
    try {
      const existingAudit = await tenant.kvGet('latest-content-audit', 'json');
      const auditAge = existingAudit?.analyzedAt ? (Date.now() - new Date(existingAudit.analyzedAt).getTime()) : Infinity;
      const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

      if (!existingAudit || auditAge > THREE_DAYS) {
        const { analyzePages } = await import('../extractors/content-analyzer.mjs');
        const consolidatedData = await tenant.kvGet('latest-consolidated', 'json');
        const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.gscData?.pages || consolidatedData?.pages || [];
        let pageUrls = [...new Set(gscPages.map(p => p.page || p.url).filter(Boolean))];

        if (pageUrls.length === 0) {
          const siteUrl = tenant.getSiteUrl();
          if (siteUrl) pageUrls = [siteUrl];
        }

        if (pageUrls.length > 0) {
          console.log(`[Scheduled:${tenant.siteId}] Crawling ${Math.min(pageUrls.length, 15)} pages for content audit`);
          const audit = await analyzePages(pageUrls.slice(0, 15), { concurrency: 2, timeout: 8000 });
          await tenant.kvPut('latest-content-audit', JSON.stringify(audit), {
            expirationTtl: 7 * 24 * 60 * 60
          });
          console.log(`[Scheduled:${tenant.siteId}] ✓ Content audit: ${audit.successfulPages} pages crawled`);
        }
      }
    } catch (crawlErr) {
      console.warn(`[Scheduled:${tenant.siteId}] Content auto-crawl failed:`, crawlErr.message);
    }

    logger.info('Analytics workflow completed', {
      executionId,
      tenant: tenant.siteId,
      workflow: workflowName,
    });

    console.log(`✅ [${tenant.siteId}] Analytics cycle completed using ${workflowName} workflow`);

  } catch (error) {
    logger.error('Analytics workflow failed', {
      executionId,
      tenant: tenant.siteId,
      error: error.message,
      stack: error.stack
    });

    console.error(`❌ [${tenant.siteId}] Analytics cycle failed: ${error.message}`);
    throw error;
  }
}


// ═══════════════════════════════════════════════════════════════════
// IMPACT MEASUREMENT — Called after daily extraction
// ═══════════════════════════════════════════════════════════════════

async function measureActionImpacts(actionTracker, extractedData, env, tenant = null) {
  try {
    if (!extractedData?.gsc) return;

    const currentMetrics = {
      date: extractedData.gsc.date,
      impressions: extractedData.gsc.queries?.reduce((sum, q) => sum + q.impressions, 0) || 0,
      clicks: extractedData.gsc.queries?.reduce((sum, q) => sum + q.clicks, 0) || 0,
      ctr: extractedData.gsc.queries?.length ?
        extractedData.gsc.queries.reduce((sum, q) => sum + q.ctr, 0) / extractedData.gsc.queries.length : 0,
      position: extractedData.gsc.queries?.length ?
        extractedData.gsc.queries.reduce((sum, q) => sum + q.position, 0) / extractedData.gsc.queries.length : 0
    };

    const actionsNeedingMeasurement = await getActionsNeedingImpactMeasurement(env, tenant);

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

async function getActionsNeedingImpactMeasurement(env, tenant = null) {
  try {
    const actions = [];
    const _histList = tenant ? (o) => tenant.historyList(o) : (o) => env.KV_HISTORY.list(o);
    const _histGet = tenant ? (k, t) => tenant.historyGet(k, t) : (k, t) => env.KV_HISTORY.get(k, t);
    const list = await _histList({ prefix: 'recommendations:', limit: 10 });

    for (const key of list.keys) {
      const batch = await _histGet(key.name, 'json');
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


// ═══════════════════════════════════════════════════════════════════
// HEALTH CHECK & MANUAL TRIGGER
// ═══════════════════════════════════════════════════════════════════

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
      const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
      const aiEngine = createAiEngineClient(env);
      if (aiEngine.enabled) {
        const available = await aiEngine.isAvailable();
        checks.push({
          name: 'ai_engine',
          status: available ? 'healthy' : 'degraded',
          connectionMethod: env.AI_ENGINE ? 'service-binding' : 'http',
          message: available ? 'AI Engine responding' : 'AI Engine unreachable'
        });
      } else {
        checks.push({ name: 'ai_engine', status: 'not_configured', message: 'AI Engine not configured (optional)' });
      }
    } catch (error) {
      checks.push({ name: 'ai_engine', status: 'unhealthy', error: error.message });
    }

    const allHealthy = checks.every(check => check.status === 'healthy' || check.status === 'not_configured');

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

export async function handleManualTrigger(request, env, ctx) {
  const token = request.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Use ctx.waitUntil() to run the full pipeline in the background
  // so the response returns immediately — PageSpeed API calls can take 30s+
  const bgPromise = (async () => {
    try {
      await scheduled({ waitUntil: () => {} }, env, null);
      console.log('[Trigger] Background analytics cycle completed successfully');
    } catch (error) {
      console.error('[Trigger] Background analytics cycle failed:', error.message);
    }
  })();

  if (ctx?.waitUntil) {
    ctx.waitUntil(bgPromise);
  } else {
    // Fallback for tests or missing ctx
    await bgPromise;
  }

  return new Response(JSON.stringify({
    success: true,
    message: 'Analytics cycle triggered — running in background. Check /cockpit in ~60s for results.',
    timestamp: new Date().toISOString()
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}


// ═══════════════════════════════════════════════════════════════════
// VISUALIZATION DASHBOARD
// ═══════════════════════════════════════════════════════════════════

async function handleVisualizationDashboard(request, env, tenant) {
  try {
    const { renderDashboard } = await import('../visualization/dashboard-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env, tenant);

    // Use tenant branding from resolved config
    const branding = tenant?.getBranding() || {};

    const html = renderDashboard(analyticsData, branding);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'public, max-age=60'
      }
    });
  } catch (error) {
    console.error('[Dashboard] Render failed:', error);
    return await handleLegacyDashboard(request, env);
  }
}

async function handleCockpit(request, env, tenant) {
  try {
    const { renderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env, tenant);
    // Inject tenant branding into analytics data for cockpit rendering
    if (tenant) {
      analyticsData.branding = tenant.getBranding();
      analyticsData.tenantInfo = { siteId: tenant.siteId, domain: tenant.domain, displayName: tenant.displayName };
    }
    const html = renderCockpit(analyticsData);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'public, max-age=60'
      }
    });
  } catch (error) {
    console.error('[Cockpit] Render failed:', error);
    // Fallback to full dashboard if cockpit fails
    return await handleVisualizationDashboard(request, env, tenant);
  }
}


// ═══════════════════════════════════════════════════════════════════
// AUTH HELPERS
// ═══════════════════════════════════════════════════════════════════

function verifyAdminToken(token, env) {
  if (!token || !token.startsWith('Bearer ')) return false;
  const adminToken = env.ADMIN_TOKEN;
  return token.slice(7) === adminToken;
}

function verifyTestKey(request, env) {
  const key = request.headers.get('x-test-key');
  if (!env.TEST_KEY) return true;
  return key === env.TEST_KEY;
}


// ═══════════════════════════════════════════════════════════════════
// MAIN FETCH ROUTER
// ═══════════════════════════════════════════════════════════════════

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method;

    try {
      // ── Resolve tenant context for this request ──────────────────────
      const tenant = await resolveTenantContext(request, env);

      // CORS preflight
      if (method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
        return new Response(null, { status: 204, headers: corsHeaders(request) });
      }

      // Root → serve cockpit directly
      if (method === 'GET' && url.pathname === '/') {
        return await handleCockpit(request, env, tenant);
      }

      // Health check route
      if (method === 'GET' && url.pathname === '/health') {
        return await handleHealthCheck(request, env);
      }

      // Manual trigger route
      if (method === 'POST' && url.pathname === '/trigger') {
        return await handleManualTrigger(request, env, ctx);
      }

      // Tenant management API routes (admin only)
      if (url.pathname.startsWith('/api/tenants')) {
        if (!isServiceBindingOrAdmin(request, env)) {
          return jsonError('Unauthorized — admin access required', 403, request);
        }
        return withCors(await handleTenantRoutes(request, env), request);
      }

      if (url.pathname.startsWith('/api/analytics/') || 
          url.pathname === '/api/analytics-consolidated' ||
          url.pathname === '/api/recommendations' ||
          url.pathname === '/api/metrics' ||
          url.pathname === '/api/insights') {

        // Shopify service-binding endpoints require auth (POST /analyze, GET /templates)
        // to prevent public abuse of AI API keys
        if (url.pathname === '/api/analytics/analyze' || url.pathname === '/api/analytics/templates') {
          if (!isServiceBindingOrAdmin(request, env)) {
            return jsonError('Unauthorized — this endpoint is for internal service use only', 403, request);
          }
        }

        return withCors(await handleAnalyticsAPI(request, env, tenant), request);
      }

      // AI Engine API routes — auth required for POST (write/generate), rate-limited for generation
      // Service binding calls (from Shopify app) bypass public auth but still rate-limit
      if (url.pathname.startsWith('/api/ai/')) {
        const isServiceCall = isServiceBindingOrAdmin(request, env);
        if (method === 'POST') {
          if (!isServiceCall && !isAuthorizedAPIRequest(request, env)) {
            return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, request);
          }
          // Rate limit AI generation endpoints (5 per hour per caller)
          if (url.pathname === '/api/ai/generate-forecasts' || url.pathname === '/api/ai/generate-rewrites') {
            const shopId = request.headers.get('X-Shop') || 'global';
            const rl = await checkRateLimit(env, `ai-generate:${shopId}`, 5, 3600);
            if (!rl.allowed) {
              return jsonError(`Rate limited — try again in ${rl.retryAfter}s`, 429, request);
            }
          }
        }
        return withCors(await handleAIRoutes(request, env, tenant), request);
      }

      // Action tracking routes — auth required for POST (state mutations)
      if (url.pathname.startsWith('/api/actions/')) {
        if (method === 'POST' && !isServiceBindingOrAdmin(request, env) && !isAuthorizedAPIRequest(request, env)) {
          return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, request);
        }
        return withCors(await handleActionRoutes(request, env, tenant), request);
      }

      // Feedback & learning loop routes — read-only, no auth needed
      if (url.pathname.startsWith('/api/feedback/')) {
        return withCors(await handleFeedbackRoutes(request, env, tenant), request);
      }

      // Data management routes (admin only)
      if (url.pathname.startsWith('/api/data-') || url.pathname.startsWith('/admin/')) {
        return await handleDataManagementRoutes(request, env, verifyAdminToken, tenant);
      }

      // Dashboard action routes (accessible from dashboard UI or service binding)
      if (url.pathname.startsWith('/dashboard/') && (method === 'POST' || method === 'GET') && url.pathname !== '/dashboard') {
        return withCors(await handleDashboardActions(request, env, ctx), request);
      }

      // Dashboard route — Phase 4 visualization dashboard
      if (method === 'GET' && url.pathname === '/dashboard') {
        return await handleVisualizationDashboard(request, env, tenant);
      }

      // Cockpit route — focused progressive-disclosure command center
      if (method === 'GET' && url.pathname === '/cockpit') {
        return await handleCockpit(request, env, tenant);
      }

      // Test-only routes (only available in dev/test)
      if (url.pathname.startsWith('/__test/')) {
        return await handleTestRoutes(request, env, verifyTestKey);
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
