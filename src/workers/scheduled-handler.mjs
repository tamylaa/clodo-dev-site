/**
 * Scheduled Handler — Cron job pipeline
 *
 * Handles all three cron tiers:
 *   "0 * * * *"   → Hourly — checks each tenant's preferred daily schedule
 *   "0 3 * * 7"   → Weekly lifecycle rollups + re-validation
 *   "0 4 1 * *"   → Monthly deep cleanup + archive
 */

import { createLogger } from '@tamyla/clodo-framework';
import { createAnalyticsOrchestrator } from '../ai/analytics-orchestrator.mjs';
import { createAnalyticsFeatureFlags } from '../ai/feature-flags.mjs';
import { parseContactsFromEnv } from '../notifications/index.js';
import { createActionTracker } from '../ai/action-tracker.mjs';
import { resolveTenantContextForSite, listAllTenants } from '../tenancy/tenant-context.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { scheduledSLOCheck } from '../observability/sli-slo.mjs';

// ─── Main Entry Point ────────────────────────────────────────────────────────

/**
 * Main scheduled handler - runs cron job.
 */
export async function scheduled(event, env, ctx) {
  const logger = createLogger('analytics-scheduler');
  const executionId = `exec-${Date.now()}`;
  const cron = event.cron || 'manual';

  logger.info('Starting analytics cycle with orchestrator', { executionId, cron });

  const tenantIds = await listAllTenants(env);
  console.log(`[Scheduled] Processing ${tenantIds.length} tenant(s): ${tenantIds.join(', ')}`);

  for (const tenantId of tenantIds) {
    try {
      const tenant = await resolveTenantContextForSite(env, tenantId);
      console.log(`[Scheduled] ── Tenant: ${tenant.siteId} (${tenant.domain}) ──`);
      await _runScheduledForTenant(tenant, cron, executionId, logger);
    } catch (error) {
      console.error(`[Scheduled] ❌ Tenant '${tenantId}' failed: ${error.message}`);
    }
  }

  // SLO health check — alert on violations, persist metrics
  try {
    await scheduledSLOCheck(env);
  } catch (err) {
    console.error(`[Scheduled] SLO check failed: ${err.message}`);
  }
}

// ─── Per-Tenant Pipeline ─────────────────────────────────────────────────────

/**
 * Check if the current hour (in the tenant's timezone) matches their preferred schedule.
 */
async function _isTenantDailyScheduleNow(tenant) {
  let timezone, preferredHour;
  try {
    const override = await tenant.env.KV_ANALYTICS.get(`schedule-override:${tenant.siteId}`, 'json');
    if (override) {
      timezone = override.timezone || 'UTC';
      const cronParts = (override.dailyCron || '0 9 * * *').trim().split(/\s+/);
      preferredHour = parseInt(cronParts.length >= 2 ? cronParts[1] : '9', 10);
    }
  } catch { /* non-critical */ }

  if (timezone === undefined) {
    const schedule = tenant.config?.schedule || {};
    timezone = schedule.timezone || 'UTC';
    const dailyCron = schedule.dailyCron || '0 9 * * *';
    const cronParts = dailyCron.trim().split(/\s+/);
    preferredHour = parseInt(cronParts.length >= 2 ? cronParts[1] : '9', 10);
  }

  try {
    const now = new Date();
    const currentHour = parseInt(
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: timezone }).format(now),
      10
    );
    const normalizedHour = currentHour === 24 ? 0 : currentHour;
    return normalizedHour === preferredHour;
  } catch (tzErr) {
    console.warn(`[Schedule] Invalid timezone '${timezone}' for tenant ${tenant.siteId}, falling back to UTC`);
    return new Date().getUTCHours() === preferredHour;
  }
}

/**
 * Run the scheduled pipeline for a single tenant.
 */
async function _runScheduledForTenant(tenant, cron, executionId, logger) {
  try {
    const orchestrator = createAnalyticsOrchestrator(tenant.env, tenant.config, tenant);

    // Weekly lifecycle
    if (cron === '0 3 * * 7') {
      console.log(`[Scheduled:${tenant.siteId}] Running weekly lifecycle management...`);
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false });
      console.log(`[Scheduled:${tenant.siteId}] ✓ Weekly lifecycle complete`);
      return;
    }

    // Monthly deep cleanup
    if (cron === '0 4 1 * *') {
      console.log(`[Scheduled:${tenant.siteId}] Running monthly deep cleanup...`);
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false, deep: true });
      console.log(`[Scheduled:${tenant.siteId}] ✓ Monthly cleanup complete`);
      return;
    }

    // Hourly → daily check
    if (!(await _isTenantDailyScheduleNow(tenant))) {
      const tz = tenant.config?.schedule?.timezone || 'UTC';
      const hr = tenant.config?.schedule?.dailyCron?.split(/\s+/)?.[1] || '9';
      console.log(`[Scheduled:${tenant.siteId}] Skipping — not ${hr}:00 in ${tz} yet`);
      return;
    }
    console.log(`[Scheduled:${tenant.siteId}] ✓ Schedule matched — running daily pipeline`);

    // Staleness check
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

    // Log notification outcome explicitly
    if (result.notify) {
      console.log(`[Scheduled:${tenant.siteId}] Notification result:`, JSON.stringify(result.notify));
    } else {
      console.warn(`[Scheduled:${tenant.siteId}] ⚠ No notification result — emails may not have been sent`);
    }

    await tenant.kvPut('cron:last-daily-success', new Date().toISOString(), {
      expirationTtl: TTL.CONSOLIDATED_DATA
    });

    // Measure impact for completed actions
    const actionTracker = createActionTracker(tenant.env);
    await measureActionImpacts(actionTracker, result.extract, tenant.env, tenant);

    // Auto-crawl content audit
    try {
      const existingAudit = await tenant.kvGet('latest-content-audit', 'json');
      const auditAge = existingAudit?.analyzedAt ? (Date.now() - new Date(existingAudit.analyzedAt).getTime()) : Infinity;
      const THREE_DAYS = TTL_MS.THREE_DAYS;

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
          const audit = await analyzePages(pageUrls.slice(0, 15), { concurrency: 2, env });
          await tenant.kvPut('latest-content-audit', JSON.stringify(audit), {
            expirationTtl: TTL.CONSOLIDATED_DATA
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

    // Lifecycle emails
    try {
      const { processLifecycleEmails } = await import('../notifications/user-comms.mjs');
      const lifecycleResult = await processLifecycleEmails(tenant.env);
      if (lifecycleResult.sent > 0) {
        console.log(`[Scheduled:${tenant.siteId}] ✓ Lifecycle emails: ${lifecycleResult.sent} sent (${lifecycleResult.processed} prospects processed)`);
      }
    } catch (lcErr) {
      console.warn(`[Scheduled:${tenant.siteId}] Lifecycle emails failed (non-fatal):`, lcErr.message);
    }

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

// ─── Impact Measurement ──────────────────────────────────────────────────────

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
