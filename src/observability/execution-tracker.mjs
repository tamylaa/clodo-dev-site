/**
 * Unified Execution Tracker
 *
 * Records ALL pipeline executions — cron, /trigger, /dashboard/trigger-*, /admin/* —
 * into a single rolling KV history.  This eliminates the previous fragmentation
 * where only the scheduled handler wrote tracking data and every other trigger
 * point was invisible to /admin/cron-status.
 *
 * KV keys used:
 *   pipeline:execution-history   — rolling array of last 25 executions (global)
 *   pipeline:last-execution      — most recent execution (global)
 *
 * Per-tenant keys remain the responsibility of the caller (e.g. cron:last-daily-success)
 * because those serve double-duty for staleness checks in the scheduled handler.
 *
 * @module observability/execution-tracker
 */

import { TTL } from '../config/ttl.mjs';

const MAX_HISTORY = 25;

/**
 * Extract data-proof metrics from a workflow result.
 *
 * Callers pass the raw result from `orchestrator.executeWorkflow()` and get back
 * a compact metrics object that proves data actually flowed through the pipeline.
 *
 * @param {Object} result - Result from executeWorkflow() (legacy mapped format)
 * @returns {Object|null} Compact metrics or null if no meaningful data
 */
export function extractDataProof(result) {
  if (!result) {
    return null;
  }

  const proof = {};

  // ── Extraction proof ────────────────────────────────────────────────
  const ext = result.extract;
  if (ext) {
    proof.extraction = {
      gscQueries: ext.gsc?.queries?.length ?? 0,
      gscPages: ext.gsc?.pages?.length ?? 0,
      gscDailyTotals: ext.gsc?.dailyTotals?.length ?? 0,
      bingQueries: ext.bing?.queries?.length ?? 0,
      bingPages: ext.bing?.pages?.length ?? 0,
      cfDailyTraffic: ext.cloudflare?.dailyTraffic?.length ?? 0,
      cfTopPages: ext.cloudflare?.topPages?.length ?? 0,
      gscMergedFromHistory: ext.gsc?.mergedFromHistory ?? false,
      gscHistoricalDays: ext.gsc?.historicalDays ?? 0,
      gscFreshDays: ext.gsc?.freshDays ?? 0,
      sources: [
        ext.gsc?.queries?.length ? 'gsc' : null,
        ext.bing?.queries?.length ? 'bing' : null,
        ext.cloudflare?.dailyTraffic?.length ? 'cloudflare' : null,
      ].filter(Boolean),
    };
  }

  // ── Consolidation proof ─────────────────────────────────────────────
  const con = result.consolidate;
  if (con && con.summary) {
    proof.consolidation = {
      totalClicks: con.summary.totalClicks ?? 0,
      totalImpressions: con.summary.totalImpressions ?? 0,
      avgCTR: con.summary.avgCTR ?? 0,
      avgPosition: con.summary.avgPosition ?? 0,
      cfPageViews: con.summary.cfPageViews ?? 0,
      cfVisitors: con.summary.cfVisitors ?? 0,
      platforms: con.metadata?.connectedPlatforms ?? [],
      platformCount: con.metadata?.sourceCount ?? 0,
      dateRange: con.metadata?.dateRange ?? null,
      dataLagDays: con.metadata?.dataLagDays ?? null,
    };
  }

  // ── Workflow metadata ───────────────────────────────────────────────
  if (result._workflow) {
    proof.workflow = {
      profileId: result._workflow.profileId,
      status: result._workflow.status,
      totalDurationMs: result._workflow.totalDurationMs,
      stepsCompleted: result._workflow.steps?.filter((s) => s.status === 'success').length ?? 0,
      stepsFailed: result._workflow.steps?.filter((s) => s.status === 'error').length ?? 0,
      errors: result._workflow.errors?.length ? result._workflow.errors : undefined,
    };
  }

  return Object.keys(proof).length > 0 ? proof : null;
}

/**
 * Record a pipeline execution into the unified history.
 *
 * @param {KVNamespace} kv - env.KV_ANALYTICS
 * @param {Object} details
 * @param {string} details.source      - 'cron' | 'trigger' | 'dashboard' | 'admin'
 * @param {string} details.workflow    - 'refresh-only' | 'full-analytics' | 'quick-analysis' | 'lifecycle' | ...
 * @param {string} [details.cron]      - cron expression if source is 'cron'
 * @param {string} [details.tenantId]  - tenant processed (or 'all' for multi-tenant cron batch)
 * @param {number} details.durationMs
 * @param {boolean} details.success
 * @param {string} [details.error]     - error message if failed
 * @param {Object} [details.details]   - extra info (extraction counts, etc.)
 */
export async function recordPipelineRun(
  kv,
  {
    source,
    workflow,
    cron = null,
    tenantId = 'default',
    durationMs,
    success,
    error = null,
    details = null,
  }
) {
  const entry = {
    id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    source,
    workflow,
    cron,
    tenantId,
    timestamp: new Date().toISOString(),
    durationMs,
    success,
    error,
    details,
  };

  try {
    // Read existing history
    const raw = await kv.get('pipeline:execution-history', 'json');
    const history = Array.isArray(raw) ? raw : [];
    history.unshift(entry);

    await kv.put('pipeline:execution-history', JSON.stringify(history.slice(0, MAX_HISTORY)), {
      expirationTtl: TTL.DAYS_30,
    });

    // Quick-access "last execution" key
    await kv.put('pipeline:last-execution', JSON.stringify(entry), { expirationTtl: TTL.DAYS_30 });
  } catch (err) {
    console.warn('[ExecutionTracker] Failed to record execution (non-critical):', err.message);
  }
}

/**
 * Retrieve the full execution dashboard data for /admin/cron-status.
 *
 * @param {Object} env
 * @param {TenantContext[]} tenants - resolved tenant objects
 * @returns {Promise<Object>}
 */
export async function getExecutionDashboard(env, tenants) {
  const kv = env.KV_ANALYTICS;

  // 1. Unified pipeline history
  const pipelineHistory = (await kv.get('pipeline:execution-history', 'json')) || [];

  // 2. Legacy cron history (still written by scheduled handler for backward compat)
  const cronHistory = (await kv.get('cron:execution-history', 'json')) || [];
  const lastCronExecution = (await kv.get('cron:last-execution', 'json')) || null;

  // 3. Per-tenant status
  const tenantStatus = {};
  for (const tenant of tenants) {
    try {
      const daily = await tenant.kvGet('cron:last-daily-success');
      const weekly = await tenant.kvGet('cron:last-weekly-success');
      const monthly = await tenant.kvGet('cron:last-monthly-success');
      // Error key is now tenant-scoped (written with tenant.kvPut)
      const lastError = await tenant.kvGet('cron:last-error');

      // Insight summary for admin visibility
      let insightCount = 0;
      let insightHighCount = 0;
      const insightTypes = {};
      try {
        const cachedInsights = await tenant.kvGet('latest-insights-engine', 'json');
        if (cachedInsights?.insights) {
          insightCount = cachedInsights.insights.length;
          for (const ins of cachedInsights.insights) {
            if (ins.severity === 'critical' || ins.severity === 'high') {
              insightHighCount++;
            }
            insightTypes[ins.type] = (insightTypes[ins.type] || 0) + 1;
          }
        }
      } catch {
        /* insights are non-critical for dashboard */
      }

      // Pull the newest runs for this tenant from unified history
      const tenantRuns = pipelineHistory.filter(
        (r) => r.tenantId === tenant.siteId || r.tenantId === 'default' || r.tenantId === 'all'
      );

      tenantStatus[tenant.siteId] = {
        domain: tenant.domain || tenant.siteId,
        daily,
        weekly,
        monthly,
        lastError: lastError || null,
        recentRuns: tenantRuns.slice(0, 5),
        insightCount,
        insightHighCount,
        insightTypes,
      };
    } catch (err) {
      tenantStatus[tenant.siteId || 'unknown'] = { error: err.message };
    }
  }

  // 4. Compute quick stats
  const now = Date.now();
  const last24h = pipelineHistory.filter((r) => now - new Date(r.timestamp).getTime() < 86400_000);
  const stats = {
    totalRuns: pipelineHistory.length,
    runsLast24h: last24h.length,
    successRate: pipelineHistory.length
      ? Math.round((pipelineHistory.filter((r) => r.success).length / pipelineHistory.length) * 100)
      : 0,
    avgDurationMs: pipelineHistory.length
      ? Math.round(
          pipelineHistory.reduce((s, r) => s + (r.durationMs || 0), 0) / pipelineHistory.length
        )
      : 0,
    sourceBreakdown: {},
  };
  for (const r of pipelineHistory) {
    stats.sourceBreakdown[r.source] = (stats.sourceBreakdown[r.source] || 0) + 1;
  }

  return {
    stats,
    pipelineHistory,
    cronHistory,
    lastCronExecution,
    tenantStatus,
  };
}
