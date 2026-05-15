/**
 * Scheduled Handler — Cron job pipeline
 *
 * Handles all three cron tiers:
 *   "0 * * * *"   → Hourly — checks each tenant's preferred daily schedule
 *   "0 3 * * 7"   → Weekly lifecycle rollups + re-validation
 *   "0 4 1 * *"   → Monthly deep cleanup + archive
 */

import { createLogger, toStructuredConsole } from '../platform/logger.mjs';
import { createAnalyticsOrchestrator } from '../ai/analytics-orchestrator.mjs';
import { createAnalyticsFeatureFlags } from '../ai/feature-flags.mjs';
import { parseContactsFromEnv } from '../notifications/index.js';
import { createActionTracker } from '../ai/action-tracker.mjs';
import {
  resolveTenantContextForSite,
  listAllTenants,
} from '@internal/cloudflare-wl-platform/tenancy';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { CONTENT_AUDIT_LIMITS } from '../config/content-audit-limits.mjs';
import { scheduledSLOCheck } from '../observability/sli-slo.mjs';
import { recordPipelineRun } from '../observability/execution-tracker.mjs';
import { runDiscovery } from '../outbound/prospect-discovery.mjs';
import { enrichBatch, applyScoreDecay } from '../outbound/prospect-enrichment.mjs';
import { runScheduledCreditReconciler } from '../billing/credit-reconciler.mjs';
import { addCredits } from '../database/credit-manager.mjs';
import { TIERS } from '../billing/pricing-engine.mjs';
import {
  evaluateAutomationPolicy,
  isAutomationPolicyGateEnabled,
  resolveAutomationPolicySiteId,
} from '../platform/automation-policy.mjs';
import { isUninstallPolicyEnforced, runScheduledPurgeCheck } from '../platform/shop-lifecycle.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { runDomainAutomationForTenant } from '../tenancy/domain-automation-orchestrator.mjs';
import { exportAuthAuditLog, postAuthAuditWebhook } from '../tenancy/auth-audit-export.mjs';
import { SITEMAP_HEALTH_THRESHOLDS } from '../config/analysis-constants.mjs';
import { RECOMMENDATION_STATUS } from '../config/recommendation-lifecycle.mjs';
import { fetchSitemapUrls, fetchSitemapHealth } from '../extractors/sitemap-auditor.mjs';
import { buildPlatformReadiness } from '../insights/platform-readiness-detector.mjs';
import {
  isContentAuditCompatible,
  normalizeContentAuditForRead,
  stampContentAuditSchemaVersion,
} from '../analysis/content-audit-compat.mjs';
import {
  CONVERSION_SUMMARY_KV_PREFIX,
  ICP_PATTERN_KV_PREFIX,
} from '../config/outbound-constants.mjs';
import { runTelemetryQualityMonitor } from '../platform/telemetry-quality-monitor.mjs';

const log = toStructuredConsole(
  createLogger({ service: SERVICE_NAMES.SCHEDULED_HANDLER, logInTest: true })
);

async function _pushTenantAuthAuditStream(tenant, executionId) {
  const compliance = tenant?.config?.compliance || {};
  const webhookUrl = String(compliance.auditLogWebhookUrl || '').trim();
  const exportEnabled = compliance.auditLogExportEnabled === true;
  const formatPreference = String(compliance.auditLogSiemFormat || 'jsonl').toLowerCase();

  if (!exportEnabled || !webhookUrl) {
    return {
      attempted: true,
      pushed: false,
      skipped: true,
      events: 0,
      reason: 'disabled_or_unset',
    };
  }

  const cursorKey = 'auth-audit:siem:last-export-ms';
  const cursorRaw = await tenant.kvGet(cursorKey).catch(() => null);
  const sinceTimestampMs = Number(cursorRaw || 0);

  const exported = await exportAuthAuditLog(tenant.env, tenant.siteId, {
    sinceTimestampMs: sinceTimestampMs > 0 ? sinceTimestampMs : undefined,
    days: 1,
    formatPreference,
  });

  if (exported.count === 0) {
    return {
      attempted: true,
      pushed: false,
      skipped: true,
      events: 0,
      reason: 'no_new_events',
    };
  }

  await postAuthAuditWebhook(webhookUrl, exported, {
    source: 'scheduled-handler',
    runId: executionId,
    authToken: tenant?.env?.COMPLIANCE_AUDIT_WEBHOOK_TOKEN || '',
  });

  const nextCursor = exported.latestEventAtMs || Date.now();
  await tenant.kvPut(cursorKey, String(nextCursor), {
    expirationTtl: TTL.DAYS_30,
  });

  return {
    attempted: true,
    pushed: true,
    skipped: false,
    events: exported.count,
    reason: 'delivered',
  };
}

// ─── Pipeline Alert Helper ───────────────────────────────────────────────────

/**
 * Send an alert when the cron pipeline encounters errors.
 * Routes to Slack webhook (if configured), otherwise logs to KV for admin polling.
 * Non-throwing — alerting must never crash the pipeline.
 */
async function _sendPipelineAlert(env, summary) {
  if (!summary.errors || summary.errors.length === 0) {
    return;
  }

  const alertPayload = {
    text: `🚨 *Analytics Cron Alert* — ${summary.errors.length} error(s) in execution \`${summary.executionId}\``,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: '🚨 Analytics Pipeline Alert', emoji: true },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: [
            `*Cron:* \`${summary.cron}\` | *Duration:* ${summary.durationMs}ms`,
            `*Tenants:* ${summary.tenantsSucceeded}/${summary.tenantsProcessed} succeeded, ${summary.tenantsFailed} failed`,
            `*Errors:*`,
            ...summary.errors
              .slice(0, 5)
              .map((e) => `  • \`${e.phase ?? e.tenant ?? 'unknown'}\`: ${e.error}`),
            summary.errors.length > 5 ? `  _...and ${summary.errors.length - 5} more_` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      },
    ],
  };

  // Try Slack webhook first
  if (env.SLACK_WEBHOOK_URL) {
    try {
      const resp = await fetch(env.SLACK_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alertPayload),
      });
      if (resp.ok) {
        return;
      }
      log.warn(`[Alert] Slack webhook returned ${resp.status}`);
    } catch (err) {
      log.warn(`[Alert] Slack webhook failed: ${err.message}`);
    }
  }

  // Fallback: persist alert in KV for admin dashboard polling
  try {
    const alertKey = `cron:alert:${Date.now()}`;
    await env.KV_ANALYTICS.put(
      alertKey,
      JSON.stringify({
        ts: new Date().toISOString(),
        executionId: summary.executionId,
        cron: summary.cron,
        errorCount: summary.errors.length,
        errors: summary.errors.slice(0, 10),
        tenantsFailedCount: summary.tenantsFailed,
      }),
      { expirationTtl: 7 * 86400 }
    ); // 7-day retention
  } catch {
    /* truly non-critical */
  }
}

// ─── DLQ Replay ──────────────────────────────────────────────────────────────

/**
 * Sweep the dead-letter queue for failed marketing event forwards and retry them.
 * DLQ keys: `dlq:marketing:{eventId}` — stored by event-bus.mjs on forward failure.
 * Runs during the weekly cron cycle to avoid hammering marketing on every hourly run.
 *
 * @param {object} env — Worker env with KV_ANALYTICS, MARKETING
 * @returns {{ replayed: number, failed: number, deleted: number }}
 */
export async function _replayDLQ(env) {
  if (!env?.MARKETING) {
    return { replayed: 0, failed: 0, deleted: 0, telemetry: { replayed: 0, failed: 0, scanned: 0, skipped: 0 } };
  }

  let replayed = 0;
  let failed = 0;
  let deleted = 0;
  let telemetry = { replayed: 0, failed: 0, scanned: 0, skipped: 0 };

  try {
    const { replayTelemetryDlqEvents } = await import('../platform/telemetry-store.mjs');
    telemetry = await replayTelemetryDlqEvents(env, { limit: 50, dryRun: false });
    if (!env?.KV_ANALYTICS) {
      return { replayed, failed, deleted, telemetry };
    }
    const listed = await env.KV_ANALYTICS.list({ prefix: 'dlq:marketing:', limit: 50 });
    if (!listed.keys || listed.keys.length === 0) {
      return { replayed: 0, failed: 0, deleted: 0, telemetry };
    }

    log.log(`[DLQ] Found ${listed.keys.length} dead-lettered events to replay`);

    for (const key of listed.keys) {
      try {
        const raw = await env.KV_ANALYTICS.get(key.name);
        if (!raw) {
          // Key expired between list and get
          deleted++;
          continue;
        }

        const envelope = JSON.parse(raw);

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const response = await env.MARKETING.fetch(
          new Request('https://internal/events', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
              'cf-worker': 'visibility-analytics',
            },
            body: JSON.stringify(envelope),
            signal: controller.signal,
          })
        );
        clearTimeout(timeoutId);

        if (response.ok) {
          await env.KV_ANALYTICS.delete(key.name);
          replayed++;
        } else {
          // Still failing — leave in DLQ for next sweep (TTL will expire it eventually)
          failed++;
          log.warn(`[DLQ] Replay failed for ${key.name}: ${response.status}`);
        }
      } catch (err) {
        failed++;
        log.warn(`[DLQ] Replay error for ${key.name}: ${err.message}`);
      }
    }
  } catch (err) {
    log.error(`[DLQ] Sweep failed: ${err.message}`);
  }

  return { replayed, failed, deleted, telemetry };
}

// ─── Outbound CRM Backfill Sweep ─────────────────────────────────────────────

/**
 * Re-emit OUTBOUND_PROSPECT_ENRICHED for qualified prospects that were never
 * emitted (or whose emit failed silently because the marketing handler was
 * broken at the time — e.g. the 2026-04-22 missing-table incident).
 *
 * Deduplicates per-prospect via the `emit:outbound:<id>` KV flag, so it is
 * idempotent and safe to run on every cron tick. Each call processes at most
 * `limit` prospects. Designed to drain the backfill tail within ~1 week at
 * hourly cadence without breaking KV/subrequest budget.
 *
 * @param {object} env
 * @param {{ limit?: number }} [options]
 * @returns {Promise<{ considered: number, emitted: number, forwarded: number, skipped: number, errors: number }>}
 */
async function _sweepQualifiedUnemitted(env, options = {}) {
  const out = { considered: 0, emitted: 0, forwarded: 0, skipped: 0, errors: 0 };
  if (!env?.DB || !env?.KV_ANALYTICS) return out;

  const limit = Math.max(1, Math.min(options.limit || 25, 100));

  // Query via lead_claims JOIN lead_sources.
  // Only claims with status='reserved' and not yet emitted are eligible.
  // JOIN against outbound_tenant_config ensures paused/inactive tenants are skipped.
  const rows = await env.DB.prepare(
    `SELECT ls.id, ls.domain, ls.company_name, ls.contact_email, ls.contact_name, ls.contact_title,
            ls.source, ls.score, ls.industry, ls.employee_range,
            ls.raw_data, ls.tech_stack, ls.prev_tech_stack, ls.description,
            lc.site_id, lc.id AS claim_id,
            COALESCE(otc.require_approval, 0) AS require_approval
     FROM lead_claims lc
     JOIN lead_sources ls ON ls.id = lc.prospect_id
     JOIN outbound_tenant_config otc ON otc.site_id = lc.site_id
     WHERE lc.status = 'reserved'
       AND lc.emitted_at IS NULL
       AND ls.status = 'qualified'
       AND ls.contact_email IS NOT NULL
       AND otc.status = 'active'
     ORDER BY ls.score DESC, lc.id ASC
     LIMIT ?`
  ).bind(limit * 4).all();

  const pool = rows?.results || [];
  if (pool.length === 0) return out;

  const { PLATFORM_EVENTS, emitPlatformEvent } = await import('../platform/event-bus.mjs');
  const { buildOutboundPayload } = await import('../outbound/outbound-payload.mjs');
  const { buildAuthorityContract, evaluateAuthorityContract } = await import(
    '../governance/authority-contract.mjs'
  );
  const { logAuthorityDecision } = await import('../governance/decision-log.mjs');
  const { enqueueForApproval } = await import('../outbound/outbound-funnel-query.mjs');

  for (const p of pool) {
    if (out.emitted + out.errors >= limit) break;

    const flagKey = `emit:outbound:${p.claim_id}`;
    let alreadyFlagged = null;
    try {
      alreadyFlagged = await env.KV_ANALYTICS.get(flagKey);
    } catch {
      /* ignore — treat as unflagged */
    }
    if (alreadyFlagged) {
      out.skipped++;
      continue;
    }

    out.considered++;

    const tenantId = String(p.site_id || '').trim();
    const authority = evaluateAuthorityContract(
      env,
      buildAuthorityContract({
        actorTenantId: tenantId,
        targetTenantId: tenantId,
        authorityMode: 'system_autonomous',
        policyVersion: 'tenant-isolation-v1',
        consentMode: 'inherit_tenant_policy',
        approvedBy: 'auto_policy',
      })
    );

    // Persist decision record for observability (non-fatal).
    await logAuthorityDecision(env, authority, 'backfill_sweep');

    if (!authority.allowed) {
      out.errors++;
      log.warn(
        `[Backfill] Authority blocked for prospect ${p.id} (${p.domain}): ${authority.reason || 'unknown'}`
      );
      continue;
    }

    const payload = buildOutboundPayload(p, {
      batchId: `backfill-sweep-${Date.now()}`,
      authorityContract: authority.contract,
      authorityValidation: {
        mode: authority.mode,
        enforcement: authority.enforcement,
        errors: authority.validation?.errors || [],
      },
    });

    try {
      // ── Approval-queue mode ──────────────────────────────────────────
      if (p.require_approval) {
        await enqueueForApproval(env.DB, p.site_id, p);
        // Mark as flagged so the sweep doesn't keep re-queuing the same prospect.
        try {
          await env.KV_ANALYTICS.put(flagKey, String(Date.now()), {
            expirationTtl: 90 * 24 * 3600,
          });
        } catch { /* non-fatal */ }
        out.skipped++; // counted as "held for approval", not emitted
        continue;
      }

      // ── Auto-send mode (require_approval = 0) ───────────────────────
      const eventResult = await emitPlatformEvent(
        env,
        PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
        payload,
        { email: p.contact_email, node: 'visibility-analytics', tenantId },
        { kvPersist: false, tenantId }
      );

      out.emitted++;
      if (eventResult?.forwarded) out.forwarded++;

      // Persist the flag only when forwarding actually succeeded. If marketing
      // rejected/timed-out, leave the flag unset so the next sweep retries.
      // 90-day TTL is generous but bounded — matches the per-prospect lifecycle.
      if (eventResult?.forwarded) {
        try {
          await env.KV_ANALYTICS.put(flagKey, String(Date.now()), {
            expirationTtl: 90 * 24 * 3600,
          });
        } catch {
          /* non-fatal */
        }
        // Stamp emitted_at on the claim so the sweep query naturally skips it next time.
        try {
          await env.DB.prepare(
            `UPDATE lead_claims SET emitted_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'), status = 'sent', sent_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`
          ).bind(p.claim_id).run();
        } catch {
          /* non-fatal — KV flag is the primary dedup guard */
        }
      }
    } catch (err) {
      out.errors++;
      log.warn(`[Backfill] Emit failed for prospect ${p.id} (${p.domain}): ${err.message}`);
    }
  }

  return out;
}

// ─── Main Entry Point ────────────────────────────────────────────────────────

// ─── Campaign Feedback Loop ───────────────────────────────────────────────────

/**
 * Aggregate per-batch and per-source conversion rates from lead_sources D1 table
 * and write two KV summaries used by the prospect scoring pipeline:
 *
 *   outbound:campaign:conversion-summary  → { [source]: rate (0-1) }
 *   outbound:campaign:batch-stats         → array of { batch, total, converted, rate }
 *
 * Runs during the weekly cron only (included in the score-decay + DLQ window).
 *
 * @param {object} env — Worker env (must have DB and KV_ANALYTICS)
 */
async function _computeOutboundBatchStats(env) {
  if (!env?.DB || !env?.KV_ANALYTICS) {
    return [];
  }

  const [siteRows, batchRows, sourceRows] = await Promise.all([
    env.DB.prepare(
      `SELECT DISTINCT COALESCE(NULLIF(TRIM(site_id), ''), 'default') AS site_id
       FROM lead_sources`
    ).all(),
    env.DB.prepare(
      `SELECT COALESCE(NULLIF(TRIM(site_id), ''), 'default') AS site_id,
              discovery_batch,
              COUNT(*) as total,
              SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) as converted,
              MIN(created_at) as first_seen
       FROM lead_sources
       GROUP BY COALESCE(NULLIF(TRIM(site_id), ''), 'default'), discovery_batch
       ORDER BY first_seen DESC
       LIMIT 200`
    ).all(),
    env.DB.prepare(
      `SELECT COALESCE(NULLIF(TRIM(site_id), ''), 'default') AS site_id,
              source,
              COUNT(*) as total,
              SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) as converted
       FROM lead_sources
       GROUP BY COALESCE(NULLIF(TRIM(site_id), ''), 'default'), source`
    ).all(),
  ]);

  const allSites = (siteRows.results || []).map((r) => String(r.site_id || 'default'));
  const siteIds = allSites.length ? allSites : ['default'];

  const batchBySite = new Map();
  for (const row of batchRows.results || []) {
    const siteId = String(row.site_id || 'default');
    const current = batchBySite.get(siteId) || [];
    current.push({
      batch: row.discovery_batch || '(unknown)',
      total: row.total,
      converted: row.converted,
      rate: row.total > 0 ? row.converted / row.total : 0,
      firstSeen: row.first_seen,
    });
    batchBySite.set(siteId, current);
  }

  const sourceBySite = new Map();
  for (const row of sourceRows.results || []) {
    const siteId = String(row.site_id || 'default');
    const current = sourceBySite.get(siteId) || {};
    current[row.source] = row.total > 0 ? row.converted / row.total : 0;
    sourceBySite.set(siteId, current);
  }

  const writes = [];
  for (const siteId of siteIds) {
    const conversionSummary = sourceBySite.get(siteId) || {};
    const batchStats = (batchBySite.get(siteId) || []).slice(0, 50);

    writes.push(
      env.KV_ANALYTICS.put(
        `${CONVERSION_SUMMARY_KV_PREFIX}${siteId}`,
        JSON.stringify(conversionSummary),
        { expirationTtl: TTL.OUTBOUND_WARMUP }
      )
    );
    writes.push(
      env.KV_ANALYTICS.put(
        `outbound:campaign:batch-stats:${siteId}`,
        JSON.stringify(batchStats),
        { expirationTtl: TTL.OUTBOUND_WARMUP }
      )
    );
  }

  // Backward-compatible global fallback key for callers that have not yet
  // migrated to per-tenant reads.
  const legacyGlobal = Object.fromEntries(
    (sourceRows.results || [])
      .filter((r) => String(r.site_id || 'default') === 'default')
      .map((r) => [r.source, r.total > 0 ? r.converted / r.total : 0])
  );

  writes.push(
    env.KV_ANALYTICS.put('outbound:campaign:conversion-summary', JSON.stringify(legacyGlobal), {
      expirationTtl: TTL.OUTBOUND_WARMUP,
    })
  );
  writes.push(
    env.KV_ANALYTICS.put(
      'outbound:campaign:batch-stats',
      JSON.stringify((batchBySite.get('default') || []).slice(0, 50)),
      {
        expirationTtl: TTL.OUTBOUND_WARMUP,
      }
    )
  );

  await Promise.all(writes);
  return siteIds;
}

function _rankTop(rows, keyName, minCount = 1, topN = 8) {
  const map = new Map();
  for (const row of rows || []) {
    const key = String(row?.[keyName] || '').trim().toLowerCase();
    if (!key || key === 'null' || key === 'undefined') continue;
    const current = map.get(key) || { value: key, contacted: 0, engaged: 0, converted: 0 };
    current.contacted += Number(row.contacted || 0);
    current.engaged += Number(row.engaged || 0);
    current.converted += Number(row.converted || 0);
    map.set(key, current);
  }

  return Array.from(map.values())
    .filter((item) => item.contacted >= minCount)
    .map((item) => ({
      ...item,
      rate: item.contacted > 0 ? item.converted / item.contacted : 0,
    }))
    .sort((a, b) => b.rate - a.rate || b.converted - a.converted || b.contacted - a.contacted)
    .slice(0, topN);
}

async function _computeIcpPatternSummary(env, siteId) {
  if (!env?.DB || !env?.KV_ANALYTICS || !siteId) {
    return null;
  }

  const [rowsRes, techRowsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT industry, source, employee_range,
              COUNT(*) as contacted,
              SUM(CASE WHEN status IN ('engaged', 'converted') THEN 1 ELSE 0 END) as engaged,
              SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) as converted
       FROM lead_sources
       WHERE site_id = ? AND status NOT IN ('new', 'enriched')
       GROUP BY industry, source, employee_range
       HAVING COUNT(*) >= 3
       ORDER BY converted DESC, engaged DESC
       LIMIT 50`
    ).bind(siteId).all(),
    env.DB.prepare(
      `SELECT tech_stack, status
       FROM lead_sources
       WHERE site_id = ? AND status NOT IN ('new')
       ORDER BY id DESC
       LIMIT 300`
    ).bind(siteId).all(),
  ]);

  const rows = rowsRes.results || [];
  const sampleSize = rows.reduce((sum, row) => sum + Number(row.contacted || 0), 0);
  const minSampleReached = sampleSize >= 30;

  const topIndustries = _rankTop(rows, 'industry', 3, 8);
  const topSources = _rankTop(rows, 'source', 3, 8);
  const topEmployeeRanges = _rankTop(rows, 'employee_range', 3, 8);

  const techMap = new Map();
  for (const row of techRowsRes.results || []) {
    let parsed = [];
    try {
      parsed = Array.isArray(row.tech_stack)
        ? row.tech_stack
        : JSON.parse(String(row.tech_stack || '[]'));
    } catch {
      parsed = [];
    }
    const convertedBoost = row.status === 'converted' ? 1 : row.status === 'engaged' ? 0.5 : 0;
    for (const raw of parsed) {
      const value = String(raw || '').trim().toLowerCase();
      if (!value) continue;
      const current = techMap.get(value) || { value, contacted: 0, engaged: 0, converted: 0 };
      current.contacted += 1;
      if (row.status === 'engaged' || row.status === 'converted') current.engaged += 1;
      current.converted += convertedBoost;
      techMap.set(value, current);
    }
  }
  const topTechStack = Array.from(techMap.values())
    .map((item) => ({
      ...item,
      rate: item.contacted > 0 ? item.converted / item.contacted : 0,
    }))
    .sort((a, b) => b.rate - a.rate || b.converted - a.converted || b.contacted - a.contacted)
    .slice(0, 10);

  const suggestedThreshold = minSampleReached ? 55 : 50;
  const confidence = sampleSize >= 120 ? 'high' : sampleSize >= 50 ? 'medium' : 'low';

  const artifact = {
    generatedAt: new Date().toISOString(),
    siteId,
    sampleSize,
    minSampleReached,
    topIndustries,
    topSources,
    topEmployeeRanges,
    topTechStack,
    suggestedThreshold,
    confidence,
  };

  await env.KV_ANALYTICS.put(`${ICP_PATTERN_KV_PREFIX}${siteId}`, JSON.stringify(artifact), {
    expirationTtl: TTL.OUTBOUND_WARMUP,
  });

  return artifact;
}

/**
 * Main scheduled handler - runs cron job.
 * Wrapped in top-level try/catch to prevent KV/tenant-resolution failures
 * from crashing the entire cron invocation.
 */
export { _diffGSCMetrics, _isTenantDailyScheduleNow };

export async function scheduled(event, env, ctx) {
  const startTime = Date.now();
  let logger;
  try {
    logger = createLogger({ service: SERVICE_NAMES.ANALYTICS_SCHEDULER, logInTest: true });
  } catch {
    logger = { info: log.log, warn: log.warn, error: log.error };
  }

  const executionId = `exec-${startTime}`;
  const cron = event.cron || 'manual';

  log.log(`[Scheduled] ▶ Execution started`, {
    event: 'scheduled.start',
    executionId,
    cron,
    startedAt: new Date(startTime).toISOString(),
  });

  // ── Execution summary for admin monitoring ──
  const summary = {
    executionId,
    cron,
    startedAt: new Date(startTime).toISOString(),
    tenantsProcessed: 0,
    tenantsSucceeded: 0,
    tenantsFailed: 0,
    tenantResults: {},
    domainAutomation: {
      checked: 0,
      applied: 0,
      skipped: 0,
      errors: 0,
      transitions: 0,
    },
    authAuditStream: {
      attempted: 0,
      pushed: 0,
      skipped: 0,
      errors: 0,
      events: 0,
    },
    errors: [],
    durationMs: 0,
  };

  try {
    logger.info('Starting analytics cycle with orchestrator', { executionId, cron });

    // Lifecycle policy check: move expired uninstall windows into pending_purge.
    if (isUninstallPolicyEnforced(env)) {
      try {
        const purgeCheck = await runScheduledPurgeCheck(env, { limit: 200 });
        summary.lifecyclePurgeCheck = purgeCheck;
      } catch (err) {
        const msg = `lifecycle purge check failed: ${err.message}`;
        log.error(`[Scheduled] ❌ ${msg}`);
        summary.errors.push({ phase: 'lifecycle-purge-check', error: msg });
      }
    }

    // Daily 03:00 UTC reconciliation window (separate trigger from tenant pipeline).
    if (cron === '0 3 * * *') {
      const reconcileEnabled =
        String(env?.FF_CREDIT_RECONCILE_ENFORCE || 'false') === 'true' ||
        env?.FF_CREDIT_RECONCILE_ENFORCE === '1';
      if (!reconcileEnabled) {
        log.log('[Scheduled] Credit reconciliation skipped (FF_CREDIT_RECONCILE_ENFORCE=OFF)');
        return;
      }
      try {
        const reconciliation = await runScheduledCreditReconciler(event, env);
        summary.creditReconciliation = reconciliation
          ? {
            mode: reconciliation.mode,
            mismatchesFound: reconciliation.summary?.mismatches_found || 0,
            correctionsApplied: reconciliation.summary?.corrections_applied || 0,
            flaggedForReview: reconciliation.summary?.flagged_for_review || 0,
          }
          : null;
      } catch (err) {
        const msg = `credit reconciliation failed: ${err.message}`;
        log.error(`[Scheduled] ❌ ${msg}`);
        summary.errors.push({ phase: 'credit-reconciliation', error: msg });
      }
      return;
    }

    let tenantIds;
    try {
      tenantIds = await listAllTenants(env);
    } catch (err) {
      const msg = `listAllTenants failed: ${err.message}`;
      log.error(`[Scheduled] ❌ ${msg}`);
      summary.errors.push({ phase: 'tenant-discovery', error: msg });
      // Persist the failure so admin dashboard can surface it
      try {
        await env.KV_ANALYTICS.put(
          'cron:last-execution',
          JSON.stringify({
            ...summary,
            durationMs: Date.now() - startTime,
            completedAt: new Date().toISOString(),
          }),
          { expirationTtl: TTL.DAYS_30 }
        );
      } catch {
        /* ignore */
      }
      return;
    }

    log.log(`[Scheduled] Processing ${tenantIds.length} tenant(s): ${tenantIds.join(', ')}`);
    summary.tenantsProcessed = tenantIds.length;

    for (const tenantId of tenantIds) {
      const tenantStart = Date.now();
      try {
        const tenant = await resolveTenantContextForSite(env, tenantId);
        let authAuditStream = {
          attempted: false,
          pushed: false,
          skipped: true,
          events: 0,
          reason: 'not_run',
        };

        try {
          authAuditStream = await _pushTenantAuthAuditStream(tenant, executionId);
        } catch (streamErr) {
          authAuditStream = {
            attempted: true,
            pushed: false,
            skipped: false,
            events: 0,
            reason: `error:${streamErr.message}`,
          };
          summary.authAuditStream.errors += 1;
          summary.errors.push({
            tenant: tenantId,
            phase: 'auth-audit-stream',
            error: streamErr.message,
          });
          log.warn(
            `[Scheduled:${tenant.siteId}] Auth-audit SIEM stream failed: ${streamErr.message}`
          );
        }

        summary.authAuditStream.attempted += authAuditStream.attempted ? 1 : 0;
        summary.authAuditStream.pushed += authAuditStream.pushed ? 1 : 0;
        summary.authAuditStream.skipped += authAuditStream.skipped ? 1 : 0;
        summary.authAuditStream.events += Number(authAuditStream.events || 0);

        // Run domain-control reconciliation on a bounded cadence. This is kept
        // non-fatal so analytics workflows continue even if provider checks fail.
        const domainAutomation = await runDomainAutomationForTenant(tenant, env, {
          runId: `${executionId}:${tenantId}`,
          requestId: executionId,
        });
        if (domainAutomation.checked) {
          summary.domainAutomation.checked += 1;
        }
        if (domainAutomation.applied) {
          summary.domainAutomation.applied += 1;
        }
        if (domainAutomation.skipped) {
          summary.domainAutomation.skipped += 1;
        }
        if (domainAutomation.reason === 'error') {
          summary.domainAutomation.errors += 1;
        }
        summary.domainAutomation.transitions += Array.isArray(domainAutomation.transitions)
          ? domainAutomation.transitions.length
          : 0;

        log.log(`[Scheduled] ── Tenant: ${tenant.siteId} (${tenant.domain}) ──`);
        await _runScheduledForTenant(tenant, cron, executionId, logger);

        summary.tenantsSucceeded++;
        summary.tenantResults[tenantId] = {
          status: 'success',
          durationMs: Date.now() - tenantStart,
          authAuditStream,
          domainAutomation: {
            checked: Boolean(domainAutomation.checked),
            applied: Boolean(domainAutomation.applied),
            skipped: Boolean(domainAutomation.skipped),
            reason: domainAutomation.reason || '',
            changedFields: Array.isArray(domainAutomation.changedFields)
              ? domainAutomation.changedFields
              : [],
            transitionCount: Array.isArray(domainAutomation.transitions)
              ? domainAutomation.transitions.length
              : 0,
            state: {
              lastCheckedAt: domainAutomation?.state?.lastCheckedAt || '',
              lastSuccessAt: domainAutomation?.state?.lastSuccessAt || '',
              lastErrorAt: domainAutomation?.state?.lastErrorAt || '',
            },
          },
        };
      } catch (error) {
        log.error(`[Scheduled] ❌ Tenant '${tenantId}' failed: ${error.message}`);
        summary.tenantsFailed++;
        summary.tenantResults[tenantId] = {
          status: 'failed',
          error: error.message,
          durationMs: Date.now() - tenantStart,
        };
        summary.errors.push({ tenant: tenantId, error: error.message });
        // record last failure for admin UI — use tenant-scoped key so /admin/cron-status can read it
        try {
          const errTenant = await resolveTenantContextForSite(env, tenantId).catch(() => null);
          if (errTenant) {
            await errTenant.kvPut('cron:last-error', error.message, { expirationTtl: TTL.DAYS_30 });
          } else {
            // Tenant resolution itself failed — fall back to raw KV
            await env.KV_ANALYTICS.put(`cron:last-error:${tenantId}`, error.message, {
              expirationTtl: TTL.DAYS_30,
            });
          }
        } catch {
          /* ignore */
        }
      }
    }

    // SLO health check — alert on violations, persist metrics
    try {
      await scheduledSLOCheck(env);
    } catch (err) {
      log.error(`[Scheduled] SLO check failed: ${err.message}`);
      summary.errors.push({ phase: 'slo-check', error: err.message });
    }

    // ── Trial expiring detection — emit trial.expiring 3 days before expiry ──
    try {
      await _checkTrialExpiring(env);
    } catch (err) {
      log.error(`[Scheduled] Trial expiry check failed: ${err.message}`);
      summary.errors.push({ phase: 'trial-check', error: err.message });
    }

    // ── Outbound prospect discovery — scrape external APIs for new prospects ──
    // Runs hourly alongside the tenant pipeline. Stores in D1 lead_sources
    // and emits outbound.prospect_discovered events to marketing worker.
    try {
      // Resolve the tenant scope for this autonomous discovery run.
      // In dedicated mode env.SITE_ID is the operator-configured tenant; falls back to 'default'.
      const discoverySiteId = (env.SITE_ID || 'default').trim();

      // Authority gate: evaluate before any external scraping starts.
      const { buildAuthorityContract, evaluateAuthorityContract } = await import(
        '../governance/authority-contract.mjs'
      );
      const { logAuthorityDecision } = await import('../governance/decision-log.mjs');
      const discoveryAuthority = evaluateAuthorityContract(
        env,
        buildAuthorityContract({
          actorTenantId: discoverySiteId,
          targetTenantId: discoverySiteId,
          authorityMode: 'system_autonomous',
          policyVersion: 'tenant-isolation-v1',
          consentMode: 'inherit_tenant_policy',
          approvedBy: 'auto_policy',
          action: 'outbound_discovery',
        })
      );
      await logAuthorityDecision(env, discoveryAuthority, 'discovery_sweep');
      if (!discoveryAuthority.allowed) {
        log.error(
          `[Scheduled] Discovery blocked by authority gate: ${discoveryAuthority.reason}`
        );
        summary.errors.push({ phase: 'outbound-discovery', error: `authority_blocked:${discoveryAuthority.reason}` });
      } else {
        const discoveryResult = await runDiscovery(env, { siteId: discoverySiteId });
        log.log(
          `[Scheduled] Discovery: found=${discoveryResult.totalFound}, stored=${discoveryResult.totalStored}, dupes=${discoveryResult.totalDuplicates}`
        );
      }
    } catch (err) {
      log.error(`[Scheduled] Prospect discovery failed: ${err.message}`);
      summary.errors.push({ phase: 'outbound-discovery', error: err.message });
    }

    // ── Outbound prospect enrichment — crawl websites, extract emails, run audit ──
    // Adaptive batch sizing: larger batches during off-peak hours to clear backlog faster.
    // Peak (6-22 UTC): 8 prospects  |  Off-peak: 20 prospects
    const utcHour = new Date().getUTCHours();
    const enrichBatchSize = utcHour < 6 || utcHour >= 22 ? 20 : 8;
    try {
      const enrichResult = await enrichBatch(env, { batchSize: enrichBatchSize });
      log.log(
        `[Scheduled] Enrichment: enriched=${enrichResult.enriched}/${enrichResult.total}, emails=${enrichResult.emailsFound}, qualified=${enrichResult.qualified}`
      );
    } catch (err) {
      log.error(`[Scheduled] Prospect enrichment failed: ${err.message}`);
      summary.errors.push({ phase: 'outbound-enrichment', error: err.message });
    }

    // ── CRM backfill sweep — re-emit OUTBOUND_PROSPECT_ENRICHED for qualified ──
    // prospects that were never emitted (or whose emit failed silently due to a
    // downstream marketing outage). The marketing worker dedups per-email, and we
    // dedup per-prospect via the `emit:outbound:<id>` KV flag, so this is safe to
    // run every cron tick. Cap small per tick to stay within KV/subrequest budget.
    try {
      const sweepResult = await _sweepQualifiedUnemitted(env, { limit: 25 });
      if (sweepResult.considered > 0) {
        log.log(
          `[Scheduled] Backfill sweep: considered=${sweepResult.considered}, emitted=${sweepResult.emitted}, forwarded=${sweepResult.forwarded}, skipped=${sweepResult.skipped}, errors=${sweepResult.errors}`
        );
      }
      summary.backfillSweep = sweepResult;
    } catch (err) {
      log.error(`[Scheduled] Backfill sweep failed: ${err.message}`);
      summary.errors.push({ phase: 'outbound-backfill-sweep', error: err.message });
    }

    try {
      summary.telemetryQuality = await runTelemetryQualityMonitor(env, { windowHours: 24 });
    } catch (err) {
      log.error(`[Scheduled] Telemetry quality monitor failed: ${err.message}`);
      summary.errors.push({ phase: 'telemetry-quality-monitor', error: err.message });
    }

    // ── Score decay — degrade stale prospect scores (weekly only) ──
    if (cron === '0 3 * * 7') {
      try {
        const decayResult = await applyScoreDecay(env);
        log.log(
          `[Scheduled] Score decay: decayed=${decayResult.decayed}, rejected=${decayResult.rejected}, shielded=${decayResult.shielded}`
        );
      } catch (err) {
        log.error(`[Scheduled] Score decay failed: ${err.message}`);
        summary.errors.push({ phase: 'score-decay', error: err.message });
      }

      // ── DLQ replay — retry failed marketing event forwards ──
      try {
        const dlqResult = await _replayDLQ(env);
        summary.dlqReplay = dlqResult;
        log.log(
          `[Scheduled] DLQ replay: replayed=${dlqResult.replayed}, failed=${dlqResult.failed}, expired=${dlqResult.deleted}`
        );
      } catch (err) {
        log.error(`[Scheduled] DLQ replay failed: ${err.message}`);
        summary.errors.push({ phase: 'dlq-replay', error: err.message });
      }

      // ── OAuth token health sweep — detect revoked/degraded user tokens ──
      try {
        const sweepResult = await _sweepUserOAuthHealth(env);
        log.log(
          `[Scheduled] OAuth health sweep: healthy=${sweepResult.healthy}, degraded=${sweepResult.degraded}, legacy=${sweepResult.legacy}`
        );
      } catch (err) {
        log.error(`[Scheduled] OAuth health sweep failed: ${err.message}`);
        summary.errors.push({ phase: 'oauth-health-sweep', error: err.message });
      }

      // ── Campaign feedback loop — compute per-batch and per-source conversion rates ──
      // Writes outbound:campaign:conversion-summary to KV so the scoring pipeline
      // can apply source-level multipliers to newly discovered prospects next run.
      try {
        const siteIds = await _computeOutboundBatchStats(env);
        log.log(`[Scheduled] Campaign batch stats computed for ${siteIds.length} site(s)`);

        for (const siteId of siteIds) {
          try {
            const artifact = await _computeIcpPatternSummary(env, siteId);
            if (artifact) {
              log.log(
                `[Scheduled] ICP pattern computed for ${siteId}: sample=${artifact.sampleSize}, confidence=${artifact.confidence}`
              );
            }
          } catch (icpErr) {
            log.warn(`[Scheduled] ICP pattern computation failed for ${siteId}: ${icpErr.message}`);
            summary.errors.push({
              phase: 'outbound-icp-pattern',
              error: `${siteId}:${icpErr.message}`,
            });
          }
        }
      } catch (err) {
        log.error(`[Scheduled] Batch stats computation failed: ${err.message}`);
        summary.errors.push({ phase: 'outbound-batch-stats', error: err.message });
      }
    }
  } catch (err) {
    // Top-level catch — something catastrophic failed outside the tenant loop
    log.error(`[Scheduled] ❌ Catastrophic failure: ${err.message}`);
    summary.errors.push({ phase: 'top-level', error: err.message });
  } finally {
    // Always persist execution summary for admin observability
    summary.durationMs = Date.now() - startTime;
    summary.completedAt = new Date().toISOString();
    try {
      await env.KV_ANALYTICS.put('cron:last-execution', JSON.stringify(summary), {
        expirationTtl: TTL.DAYS_30,
      });
      // Also maintain a rolling history of the last 10 executions (legacy key)
      const historyRaw = await env.KV_ANALYTICS.get('cron:execution-history', 'json');
      const history = Array.isArray(historyRaw) ? historyRaw : [];
      history.unshift({
        executionId,
        cron,
        startedAt: summary.startedAt,
        durationMs: summary.durationMs,
        succeeded: summary.tenantsSucceeded,
        failed: summary.tenantsFailed,
        errorCount: summary.errors.length,
      });
      await env.KV_ANALYTICS.put('cron:execution-history', JSON.stringify(history.slice(0, 10)), {
        expirationTtl: TTL.DAYS_30,
      });
    } catch {
      /* non-critical */
    }
    // Send alert on failures (Slack or KV-based)
    try {
      await _sendPipelineAlert(env, summary);
    } catch {
      /* alerting must never crash the pipeline */
    }
    // Unified execution tracker — records into the same pipeline:execution-history
    // that all other trigger points use, so /admin/cron-status shows everything.
    try {
      const workflow =
        cron === '0 3 * * 7'
          ? 'lifecycle'
          : cron === '0 4 1 * *'
            ? 'lifecycle-deep'
            : 'daily-pipeline';
      await recordPipelineRun(env.KV_ANALYTICS, {
        source: 'cron',
        workflow,
        cron,
        tenantId: 'all',
        durationMs: summary.durationMs,
        success: summary.tenantsFailed === 0 && summary.errors.length === 0,
        error: summary.errors.length ? summary.errors.map((e) => e.error).join('; ') : null,
        details: {
          tenantsProcessed: summary.tenantsProcessed,
          tenantsSucceeded: summary.tenantsSucceeded,
          tenantsFailed: summary.tenantsFailed,
          domainAutomation: summary.domainAutomation,
        },
      });
    } catch {
      /* non-critical */
    }
    log.log(
      `[Scheduled] ✓ Execution complete in ${summary.durationMs}ms — ${summary.tenantsSucceeded}/${summary.tenantsProcessed} tenants succeeded, ${summary.tenantsFailed} failed`,
      {
        event: 'scheduled.complete',
        executionId,
        cron,
        durationMs: summary.durationMs,
        tenantsProcessed: summary.tenantsProcessed,
        tenantsSucceeded: summary.tenantsSucceeded,
        tenantsFailed: summary.tenantsFailed,
        errorCount: summary.errors.length,
      }
    );
  }
}

// ─── Per-Tenant Pipeline ─────────────────────────────────────────────────────

/**
 * Sweep all user-scoped GSC OAuth tokens:
 * - Detects revoked/permanently-failed tokens (refreshFailures > 2 or token_revoked error)
 * - Writes a summary to oauth:health:last-sweep for admin observability
 *
 * @param {object} env — Worker env (must have KV_ANALYTICS)
 */
async function _sweepUserOAuthHealth(env) {
  if (!env?.KV_ANALYTICS) {
    return;
  }

  const prefix = 'user:';
  const tokenSuffix = ':oauth:gsc:tokens';
  let cursor = undefined;
  let degraded = 0;
  let healthy = 0;
  let legacy = 0;
  const degradedUsers = [];

  do {
    const listResult = await env.KV_ANALYTICS.list({ prefix, limit: 500, cursor });
    cursor = listResult.cursor;

    for (const key of listResult.keys) {
      if (!key.name.endsWith(tokenSuffix)) {
        continue;
      }

      let tokenData;
      try {
        tokenData = await env.KV_ANALYTICS.get(key.name, 'json');
      } catch {
        continue;
      }
      if (!tokenData) {
        continue;
      }

      const isLegacyFormat =
        !tokenData.encryptedTokens &&
        (tokenData.refresh_token ||
          tokenData.refreshToken ||
          tokenData.access_token ||
          tokenData.accessToken);

      if (isLegacyFormat) {
        legacy++;
        continue;
      }

      const failures = tokenData.refreshFailures || 0;
      const lastError = tokenData.lastRefreshError || '';
      const isRevoked = lastError.includes('invalid_grant') || lastError.includes('Token revoked');
      const isPermanentlyDegraded = failures > 2 || isRevoked;

      const email = key.name.slice(prefix.length, key.name.length - tokenSuffix.length);

      if (isPermanentlyDegraded) {
        degraded++;
        degradedUsers.push({ email, failures, lastError });
      } else {
        healthy++;
      }
    }
  } while (cursor);

  const summary = {
    sweepAt: new Date().toISOString(),
    healthy,
    degraded,
    legacy,
    degradedUsers: degradedUsers.slice(0, 50), // cap stored list
  };

  await env.KV_ANALYTICS.put('oauth:health:last-sweep', JSON.stringify(summary), {
    expirationTtl: TTL.DAYS_30,
  });

  console.log(
    `[Scheduled] OAuth health sweep: healthy=${healthy}, degraded=${degraded}, legacy=${legacy}`
  );
  if (degraded > 0) {
    console.warn(
      `[Scheduled] ⚠️  ${degraded} user(s) have permanently degraded GSC tokens and need to reconnect: ${degradedUsers.map((u) => u.email).join(', ')}`
    );
  }

  return summary;
}

/**
 * Check if the current hour (in the tenant's timezone) matches their preferred schedule.
 */
async function _isTenantDailyScheduleNow(tenant) {
  let timezone, preferredHour;
  try {
    const override = await tenant.env.KV_ANALYTICS.get(
      `schedule-override:${tenant.siteId}`,
      'json'
    );
    if (override) {
      timezone = override.timezone || 'UTC';
      const cronParts = (override.dailyCron || '0 9 * * *').trim().split(/\s+/);
      preferredHour = parseInt(cronParts.length >= 2 ? cronParts[1] : '9', 10);
      if (isNaN(preferredHour)) {
        preferredHour = 9;
      }
    }
  } catch {
    /* non-critical */
  }

  if (timezone === undefined) {
    const schedule = tenant.config?.schedule || {};
    timezone = schedule.timezone || 'UTC';
    const dailyCron = schedule.dailyCron || '0 9 * * *';
    const cronParts = dailyCron.trim().split(/\s+/);
    preferredHour = parseInt(cronParts.length >= 2 ? cronParts[1] : '9', 10);
    if (isNaN(preferredHour)) {
      preferredHour = 9;
    }
  }

  try {
    const now = new Date();
    const currentHour = parseInt(
      new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        hour12: false,
        timeZone: timezone,
      }).format(now),
      10
    );
    const normalizedHour = currentHour === 24 ? 0 : currentHour;
    return normalizedHour === preferredHour;
  } catch (tzErr) {
    log.warn(
      `[Schedule] Invalid timezone '${timezone}' for tenant ${tenant.siteId}, falling back to UTC`
    );
    return new Date().getUTCHours() === preferredHour;
  }
}

/**
 * Run the scheduled pipeline for a single tenant.
 */
async function _runScheduledForTenant(tenant, cron, executionId, logger) {
  try {
    const orchestrator = createAnalyticsOrchestrator(tenant.env, tenant.config, tenant);
    const policyGateEnabled = isAutomationPolicyGateEnabled(tenant.env);
    const siteId = resolveAutomationPolicySiteId({ tenant, env: tenant.env });

    const canRunScheduledWorkflow = async (workflowName) => {
      if (!policyGateEnabled) {
        return true;
      }

      const decision = await evaluateAutomationPolicy(tenant.env, {
        siteId,
        workflow: workflowName,
        actionType: 'scheduled-workflow',
        metadata: { source: 'scheduled-handler', cron },
      });

      if (decision.allowed) {
        return true;
      }

      log.log(
        `[Scheduled:${tenant.siteId}] Skipping ${workflowName} due to automation policy (${decision.reason})`
      );
      return false;
    };

    // Weekly lifecycle
    if (cron === '0 3 * * 7') {
      if (!(await canRunScheduledWorkflow('lifecycle'))) {
        return;
      }

      log.log(`[Scheduled:${tenant.siteId}] Running weekly lifecycle management...`);
      await orchestrator.executeWorkflow('lifecycle', { dryRun: false, _skipPolicyGate: true });
      log.log(`[Scheduled:${tenant.siteId}] ✓ Weekly lifecycle complete`);

      // Evaluate action contracts whose validation window has passed
      try {
        const actionTracker = createActionTracker(tenant.env);
        const { evaluated, skipped } = await actionTracker.evaluateDueContracts(
          tenant.siteId || 'default-site'
        );
        log.log(
          `[Scheduled:${tenant.siteId}] Contract evaluation: evaluated=${evaluated}, skipped=${skipped}`
        );
      } catch (err) {
        log.error(`[Scheduled:${tenant.siteId}] Contract evaluation failed: ${err.message}`);
      }

      // Measure agent queue items whose contracts have resolved
      try {
        const { listInFlight, transitionStatus, getItem } =
          await import('../agent/execution-queue.mjs');
        const { EXECUTION_STATUS } = await import('../config/agent-execution-constants.mjs');
        const { createActionContractEngine } = await import('../ai/action-contract.mjs');
        const contractEngine = createActionContractEngine(tenant.env);
        const scope = tenant.siteId || 'default-site';
        const kv = tenant.env?.KV_ANALYTICS;
        if (!kv) {
          throw new Error('KV_ANALYTICS binding unavailable for agent queue measurement');
        }
        const inFlight = await listInFlight(kv, scope);
        let measured = 0;

        for (const item of inFlight) {
          if (!item.contractId) {
            continue;
          }
          const contract = await contractEngine.getContract(item.contractId, scope);
          if (contract?.outcome) {
            await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.MEASURED, {
              outcome: contract.outcome,
            });
            measured++;
          }
        }
        if (measured > 0) {
          log.log(`[Scheduled:${tenant.siteId}] Agent queue: ${measured} items measured`);
        }
      } catch (err) {
        log.error(`[Scheduled:${tenant.siteId}] Agent queue measurement failed: ${err.message}`);
      }

      // Record growth plan progress snapshot using latest consolidated data
      try {
        const { createVisibilityGrowthPlanner } =
          await import('../ai/visibility-growth-planner.mjs');
        const planner = createVisibilityGrowthPlanner(tenant.env);
        const scope = tenant.siteId || 'default-site';
        const consolidated = await tenant.kvGet('latest-consolidated', 'json');
        if (consolidated) {
          const outcome = await planner.recordProgress(scope, consolidated, {
            tenantId: tenant.siteId,
            siteId: tenant.siteId,
          });
          if (outcome) {
            log.log(
              `[Scheduled:${tenant.siteId}] Growth plan snapshot: baseline14Day=${outcome.baseline14Day?.impressions}, paths=${outcome.paths?.length}`
            );
          }
        }
      } catch (err) {
        log.error(`[Scheduled:${tenant.siteId}] Growth plan snapshot failed: ${err.message}`);
      }

      // Recommendation outcome followup snapshots (verification loop, Phase F).
      // After 7+ days, compute delta against the current GSC data and store outcome_label.
      try {
        if (tenant.env?.DB) {
          const {
            listPendingFollowups,
            recordFollowup,
          } = await import('../database/recommendation-outcomes-store.mjs');
          const siteId = tenant.siteId;
          const pending = await listPendingFollowups(tenant.env.DB, siteId);
          if (pending.length > 0) {
            const consolidated = await tenant.kvGet('latest-consolidated', 'json');
            const gsc = consolidated?.gsc || {};
            const followup = {
              clicks: gsc.totalClicks ?? 0,
              impressions: gsc.totalImpressions ?? 0,
              position: gsc.avgPosition ?? 0,
            };
            let resolved = 0;
            for (const row of pending) {
              try {
                await recordFollowup(tenant.env.DB, row.id, followup);
                resolved++;
              } catch (_e) {
                // Skip individual failures — process remaining.
              }
            }
            log.log(`[Scheduled:${siteId}] Outcome followups resolved: ${resolved}/${pending.length}`);
          }
        }
      } catch (err) {
        log.error(`[Scheduled:${tenant.siteId}] Outcome followup failed: ${err.message}`);
      }

      // Site snapshot for knowledge base / history trend.
      try {
        if (tenant.env?.DB) {
          const { saveSiteSnapshot } = await import('../database/site-snapshot-store.mjs');
          const { distillAgentContext } = await import('../api/agent-context-distiller.mjs');
          const siteId = tenant.siteId;
          const consolidated = await tenant.kvGet('latest-consolidated', 'json');
          const aiResult = await tenant.kvGet('latest-ai-result', 'json');
          const insights = await tenant.kvGet(`insights:${siteId}`, 'json');
          if (consolidated) {
            const distilled = distillAgentContext({
              siteId,
              siteUrl: tenant.env?.SITE_URL || '',
              consolidated,
              aiResult,
              insights,
            });
            const gscSummary = consolidated?.gsc || {};
            await saveSiteSnapshot(tenant.env.DB, siteId, distilled, gscSummary);
            log.log(`[Scheduled:${siteId}] Site snapshot saved`);
          }
        }
      } catch (err) {
        log.error(`[Scheduled:${tenant.siteId}] Site snapshot failed: ${err.message}`);
      }

      // track run time for admin visibility
      try {
        await tenant.kvPut('cron:last-weekly-success', new Date().toISOString(), {
          expirationTtl: TTL.DAYS_30,
        });
      } catch {
        /* non-critical */
      }

      return;
    }

    // Monthly deep cleanup
    if (cron === '0 4 1 * *') {
      if (!(await canRunScheduledWorkflow('lifecycle'))) {
        return;
      }

      log.log(`[Scheduled:${tenant.siteId}] Running monthly deep cleanup...`);
      await orchestrator.executeWorkflow('lifecycle', {
        dryRun: false,
        deep: true,
        _skipPolicyGate: true,
      });
      log.log(`[Scheduled:${tenant.siteId}] ✓ Monthly cleanup complete`);

      // ── Monthly credit replenishment ────────────────────────────────
      // Grant each active subscriber their tier's monthly AI credit allowance.
      const d1 = tenant.env?.D1_DB;
      if (d1) {
        try {
          const activeSubs = await d1
            .prepare(
              `SELECT user_id, plan FROM subscriptions WHERE status = 'active' AND expires_at > ?`
            )
            .bind(Date.now())
            .all();

          const rows = activeSubs?.results || [];
          let granted = 0;

          for (const row of rows) {
            const tierDef = TIERS[row.plan];
            if (!tierDef || !tierDef.limits.aiCredits) {
              continue;
            }
            const allowance = tierDef.limits.aiCredits;
            try {
              await addCredits(
                d1,
                row.user_id,
                allowance,
                'adjustment',
                'Monthly tier credit allowance',
                {
                  tier: row.plan,
                  month: new Date().toISOString().slice(0, 7),
                }
              );
              granted++;
            } catch (creditErr) {
              log.warn(`[CreditReplenish] Failed for ${row.user_id}: ${creditErr.message}`);
            }
          }

          log.log(
            `[Scheduled:${tenant.siteId}] ✓ Monthly credits granted to ${granted}/${rows.length} subscribers`
          );
        } catch (replenishErr) {
          log.warn(`[CreditReplenish] Replenishment query failed: ${replenishErr.message}`);
        }
      }

      // track run time
      try {
        await tenant.kvPut('cron:last-monthly-success', new Date().toISOString(), {
          expirationTtl: TTL.DAYS_30,
        });
      } catch {
        /* non-critical */
      }

      return;
    }

    // Hourly → daily check
    if (!(await _isTenantDailyScheduleNow(tenant))) {
      const tz = tenant.config?.schedule?.timezone || 'UTC';
      const hr = tenant.config?.schedule?.dailyCron?.split(/\s+/)?.[1] || '9';
      log.log(`[Scheduled:${tenant.siteId}] Skipping — not ${hr}:00 in ${tz} yet`);
      return;
    }
    log.log(`[Scheduled:${tenant.siteId}] ✓ Schedule matched — running daily pipeline`);

    // Staleness check — alert and force full pipeline if data is very old
    let forceFullPipeline = false;
    try {
      const lastRun = await tenant.kvGet('cron:last-daily-success');
      if (lastRun) {
        const hoursSince = (Date.now() - new Date(lastRun).getTime()) / TTL_MS.ONE_HOUR;
        if (hoursSince > 26) {
          log.warn(
            `[Scheduled:${tenant.siteId}] ⚠ Stale data detected: last successful daily run was ${hoursSince.toFixed(1)}h ago`
          );
          // If data is very stale (>48h), force the full pipeline regardless of feature flag
          if (hoursSince > 48) {
            forceFullPipeline = true;
            log.warn(
              `[Scheduled:${tenant.siteId}] 🔄 Forcing full-analytics pipeline due to staleness (${hoursSince.toFixed(0)}h)`
            );
          }
        }
      } else {
        // No previous run recorded — this is the first run or KV expired. Force full.
        forceFullPipeline = true;
        log.log(
          `[Scheduled:${tenant.siteId}] First daily run (no previous record) — using full pipeline`
        );
      }
    } catch {
      /* non-critical */
    }

    const featureFlags = createAnalyticsFeatureFlags(tenant.env);
    const useParallelProcessing = await featureFlags.shouldUseParallelProcessing();
    const workflowName = forceFullPipeline
      ? 'full-analytics'
      : useParallelProcessing
        ? 'full-analytics'
        : 'quick-analysis';

    const workflowParams = {
      siteUrl: tenant.getSiteUrl(),
      contacts: tenant.config?.notifications?.channels?.email?.recipient
        ? [{ type: 'email', address: tenant.config.notifications.channels.email.recipient }]
        : parseContactsFromEnv(tenant.env),
      // When data is very stale (>48h), force full date-series extraction
      // instead of the default 7-day incremental window
      incremental: !forceFullPipeline,
    };

    if (!(await canRunScheduledWorkflow(workflowName))) {
      return;
    }

    workflowParams._skipPolicyGate = true;

    const result = await orchestrator.executeWorkflow(workflowName, workflowParams);

    // Log notification outcome explicitly
    if (result.notify) {
      log.log(`[Scheduled:${tenant.siteId}] Notification result:`, JSON.stringify(result.notify));
    } else {
      log.warn(
        `[Scheduled:${tenant.siteId}] ⚠ No notification result — emails may not have been sent`
      );
    }

    await tenant.kvPut('cron:last-daily-success', new Date().toISOString(), {
      expirationTtl: TTL.DAYS_30,
    });

    // Measure impact for completed actions
    const actionTracker = createActionTracker(tenant.env);
    await measureActionImpacts(actionTracker, result.extract, tenant.env, tenant);

    // ── Emit analysis.completed to marketing worker (non-blocking) ────
    try {
      const { _emitMarketingEvent } = await import('./affiliate-handler.mjs');
      _emitMarketingEvent(tenant.env, 'analysis.completed', {
        userId: tenant.siteId,
        source: 'scheduled',
        pagesAnalyzed: result.extract?.gsc?.pages?.length || 0,
        queriesAnalyzed: result.extract?.gsc?.queries?.length || 0,
      }).catch(() => { }); /* silent: marketing event bus */
    } catch {
      /* analysis event emission non-critical */
    }

    // ── Milestone detection → emit user.milestone to marketing worker ──
    try {
      await _checkAndEmitMilestones(tenant, result.extract);
    } catch (mErr) {
      log.warn(`[Scheduled:${tenant.siteId}] Milestone check failed (non-fatal):`, mErr.message);
    }

    // Auto-crawl content audit
    try {
      const existingAudit = await tenant.kvGet('latest-content-audit', 'json');
      const existingAuditCompatible = isContentAuditCompatible(existingAudit);
      const auditAge = existingAudit?.analyzedAt
        ? Date.now() - new Date(existingAudit.analyzedAt).getTime()
        : Infinity;
      const THREE_DAYS = TTL_MS.THREE_DAYS;

      if (!existingAudit || !existingAuditCompatible || auditAge > THREE_DAYS) {
        const { analyzePages } = await import('../extractors/content-analyzer.mjs');
        const consolidatedData = await tenant.kvGet('latest-consolidated', 'json');
        const gscPages =
          consolidatedData?.gsc?.pages ||
          consolidatedData?.gscData?.pages ||
          consolidatedData?.pages ||
          [];
        let pageUrls = [...new Set(gscPages.map((p) => p.page || p.url).filter(Boolean))];

        // When GSC data is sparse (new/unindexed sites), bootstrap URL discovery
        // from the sitemap so technical issues are detectable even before indexing.
        const siteUrl = tenant.getSiteUrl();
        if (pageUrls.length < SITEMAP_HEALTH_THRESHOLDS.GSC_SPARSE_THRESHOLD && siteUrl) {
          try {
            const sitemapUrls = await fetchSitemapUrls(
              siteUrl,
              CONTENT_AUDIT_LIMITS.AUTO_CRAWL_MAX_PAGES
            );
            if (sitemapUrls.length > 0) {
              const gscSet = new Set(pageUrls);
              for (const u of sitemapUrls) {
                if (!gscSet.has(u)) {
                  pageUrls.push(u);
                }
                if (pageUrls.length >= CONTENT_AUDIT_LIMITS.AUTO_CRAWL_MAX_PAGES) {
                  break;
                }
              }
              log.log(
                `[Scheduled:${tenant.siteId}] Sitemap bootstrap: ${sitemapUrls.length} URLs found, using ${pageUrls.length} total`
              );
            }
          } catch (sitemapBootstrapErr) {
            log.warn(
              `[Scheduled:${tenant.siteId}] Sitemap URL bootstrap failed (non-fatal):`,
              sitemapBootstrapErr.message
            );
          }
        }

        if (pageUrls.length === 0) {
          if (siteUrl) {
            pageUrls = [siteUrl];
          }
        }

        if (pageUrls.length > 0) {
          const crawlLimit = CONTENT_AUDIT_LIMITS.AUTO_CRAWL_MAX_PAGES;
          const crawlConcurrency = CONTENT_AUDIT_LIMITS.AUTO_CRAWL_CONCURRENCY;
          log.log(
            `[Scheduled:${tenant.siteId}] Crawling ${Math.min(pageUrls.length, crawlLimit)} pages for content audit`
          );
          const audit = await analyzePages(pageUrls.slice(0, crawlLimit), {
            concurrency: crawlConcurrency,
            env: tenant.env,
          });
          await tenant.kvPut(
            'latest-content-audit',
            JSON.stringify(stampContentAuditSchemaVersion(audit)),
            {
              expirationTtl: TTL.CONSOLIDATED_DATA,
            }
          );
          log.log(
            `[Scheduled:${tenant.siteId}] ✓ Content audit: ${audit.successfulPages} pages crawled`
          );
        }
      }
    } catch (crawlErr) {
      log.warn(`[Scheduled:${tenant.siteId}] Content auto-crawl failed:`, crawlErr.message);
    }

    // Auto-run Insights Engine + Link Prospect Agent (cached for user cockpit)
    try {
      const consolidatedData = await tenant.kvGet('latest-consolidated', 'json');
      if (consolidatedData && Object.keys(consolidatedData).length > 0) {
        const { runInsightsEngine } = await import('../insights/insights-engine.mjs');
        const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
        const { loadOwnershipRollupsFromR2 } =
          await import('../insights/answer-surface-trendline.mjs');
        const rawContentAudit = await tenant.kvGet('latest-content-audit', 'json');
        const contentAudit = normalizeContentAuditForRead(rawContentAudit);
        const indexingResults = await tenant.kvGet('latest-indexing', 'json');
        const pageSpeed = await tenant.kvGet('latest-pagespeed', 'json');

        // Fetch sitemap health for the dedicated sitemap-health-detector.
        // Runs on every daily pipeline because sitemap health can regress silently.
        let sitemapHealth;
        const siteUrlForHealth = tenant.getSiteUrl();
        if (siteUrlForHealth) {
          try {
            sitemapHealth = await fetchSitemapHealth(siteUrlForHealth);
          } catch (smErr) {
            log.warn(
              `[Scheduled:${tenant.siteId}] Sitemap health fetch failed (non-fatal):`,
              smErr.message
            );
          }
        }

        const platformReadiness = buildPlatformReadiness({
          consolidatedData,
          sitemapHealth,
          contentAudit,
          gscConnected: Boolean(consolidatedData?.gsc || consolidatedData?.gscData),
          cloudflareConnected: Boolean(consolidatedData?.cloudflare),
        });

        const ownershipTrendline = await loadOwnershipRollupsFromR2(tenant.env.R2_ANALYTICS, {
          tenantId: tenant.siteId,
          siteId: tenant.siteId,
          capturedAt: new Date(),
        });
        const aiEngine = createAiEngineClient(tenant.env);
        const insightsResult = await runInsightsEngine(consolidatedData, {
          siteUrl: tenant.getSiteUrl(),
          contentAudit: contentAudit || undefined,
          indexingResults: indexingResults || undefined,
          pageSpeed: pageSpeed || undefined,
          sitemapHealth: sitemapHealth || undefined,
          platformReadiness: platformReadiness || undefined,
          productName: tenant.brand?.productName || undefined,
          aiEngine: aiEngine?.enabled ? aiEngine : undefined,
          ownershipTrendline: ownershipTrendline || undefined,
          r2Analytics: tenant.env.R2_ANALYTICS || undefined,
          tenantId: tenant.siteId,
          siteId: tenant.siteId,
        });
        await tenant.kvPut('latest-insights-engine', JSON.stringify(insightsResult), {
          expirationTtl: TTL.CONSOLIDATED_DATA,
        });
        log.log(
          `[Scheduled:${tenant.siteId}] ✓ Insights engine: ${insightsResult.insights?.length || 0} insights detected`
        );

        // Phase 3-B: persist grouped answer-surface ownership trendline snapshots/rollups.
        try {
          const { persistOwnershipTrendlineToR2 } =
            await import('../insights/answer-surface-trendline.mjs');
          const trendline = await persistOwnershipTrendlineToR2(
            tenant.env.R2_ANALYTICS,
            consolidatedData,
            {
              tenantId: tenant.siteId,
              siteId: tenant.siteId,
              querySetId: 'default',
            }
          );
          if (trendline) {
            log.log(
              `[Scheduled:${tenant.siteId}] ✓ Ownership trendline snapshot persisted (${trendline.keys.periods.daily})`
            );
          }
        } catch (trendErr) {
          log.warn(
            `[Scheduled:${tenant.siteId}] Ownership trendline persistence failed (non-fatal):`,
            trendErr.message
          );
          try {
            await _sendPipelineAlert(tenant.env, {
              executionId: `${executionId}:${tenant.siteId}:ownership-trendline`,
              cron,
              durationMs: 0,
              tenantsProcessed: 1,
              tenantsSucceeded: 0,
              tenantsFailed: 1,
              errors: [
                {
                  phase: 'ownership-trendline-persistence',
                  tenant: tenant.siteId,
                  error: trendErr.message,
                },
              ],
            });
          } catch {
            /* non-critical */
          }
        }

        // Emit insight.generated if new insights were found (non-blocking)
        if (insightsResult.insights?.length > 0) {
          try {
            const { _emitMarketingEvent } = await import('./affiliate-handler.mjs');
            _emitMarketingEvent(tenant.env, 'insight.generated', {
              userId: tenant.siteId,
              insightCount: insightsResult.insights.length,
              topInsightType: insightsResult.insights[0]?.type || 'unknown',
              severity: insightsResult.insights[0]?.severity || 'info',
            }).catch(() => { }); /* silent: marketing event bus */
          } catch {
            /* insight event emission non-critical */
          }
        }

        // Link prospects
        try {
          const serpAnalysis = await tenant.kvGet('latest-serp-analysis', 'json');
          const backlinks = await tenant.kvGet('latest-backlinks', 'json');
          if (serpAnalysis?.competitors || consolidatedData?.gsc?.queries?.length) {
            const { identifyLinkProspects } = await import('../agents/link-prospect-agent.mjs');
            const prospectResult = identifyLinkProspects(
              consolidatedData,
              serpAnalysis,
              backlinks,
              {
                siteUrl: tenant.getSiteUrl(),
              }
            );

            // ── Conversion detection: check if previously-identified prospects
            //    now appear in gained backlinks (virtuous cycle closure) ──
            try {
              const prevProspects = await tenant.kvGet('latest-link-prospects', 'json');
              if (prevProspects?.prospects?.length && backlinks?.changes?.gained?.length) {
                const gainedSet = new Set(backlinks.changes.gained.map((d) => d.toLowerCase()));
                const conversions = prevProspects.prospects
                  .filter((p) => gainedSet.has(p.domain.toLowerCase()))
                  .map((p) => p.domain);
                if (conversions.length > 0) {
                  prospectResult.metadata.conversions = conversions;
                  log.log(
                    `[Scheduled:${tenant.siteId}] 🎉 Prospect conversions: ${conversions.join(', ')}`
                  );
                  // Emit user.converted event → marketing worker can congratulate user
                  // NOTE: Must use 'user.converted' — marketing EVENT_TYPES expects this name
                  try {
                    const { _emitMarketingEvent } = await import('./affiliate-handler.mjs');
                    _emitMarketingEvent(tenant.env, 'user.converted', {
                      userId: tenant.siteId,
                      domains: conversions,
                      count: conversions.length,
                      conversionType: 'link-prospect',
                    }).catch(() => { }); /* silent */
                  } catch {
                    /* non-critical */
                  }
                }
              }
            } catch {
              /* conversion detection non-critical */
            }

            await tenant.kvPut('latest-link-prospects', JSON.stringify(prospectResult), {
              expirationTtl: TTL.CONSOLIDATED_DATA,
            });
            log.log(
              `[Scheduled:${tenant.siteId}] ✓ Link prospects: ${prospectResult.prospects?.length || 0} qualified prospects`
            );
          }
        } catch (lpErr) {
          log.warn(`[Scheduled:${tenant.siteId}] Link prospect agent failed:`, lpErr.message);
        }
      }
    } catch (ieErr) {
      log.warn(`[Scheduled:${tenant.siteId}] Insights engine failed (non-fatal):`, ieErr.message);
    }

    // ── Agent orchestrator: propose + auto-approve actions from latest insights ──
    try {
      const kv = tenant.env?.KV_ANALYTICS;
      if (kv) {
        const latestInsights = await tenant.kvGet(`insights:${tenant.siteId}`, 'json');
        const { runOrchestrator } = await import('../agent/orchestrator.mjs');
        const orchestratorResult = await runOrchestrator(tenant.env, {
          scope: tenant.siteId || 'default-site',
          insights: latestInsights?.insights || latestInsights,
          siteUrl: tenant.getSiteUrl(),
          siteName: tenant.config?.name || tenant.siteId,
        });
        if (orchestratorResult.proposed > 0 || orchestratorResult.autoApproved > 0) {
          log.log(
            `[Scheduled:${tenant.siteId}] Agent: proposed=${orchestratorResult.proposed}, autoApproved=${orchestratorResult.autoApproved}, executed=${orchestratorResult.executed}, pending=${orchestratorResult.pendingApproval}`
          );
        }
      }
    } catch (agentErr) {
      log.warn(`[Scheduled:${tenant.siteId}] Agent orchestrator failed (non-fatal):`, agentErr.message);
    }

    // ── Snapshot enrichments to R2 for durability (KV keys have 7d TTL, R2 persists) ──
    try {
      await _snapshotEnrichmentsToR2(tenant);
    } catch (snapErr) {
      log.warn(
        `[Scheduled:${tenant.siteId}] R2 enrichment snapshot failed (non-fatal):`,
        snapErr.message
      );
    }

    logger.info('Analytics workflow completed', {
      executionId,
      tenant: tenant.siteId,
      workflow: workflowName,
    });

    log.log(`✅ [${tenant.siteId}] Analytics cycle completed using ${workflowName} workflow`);

    // Lifecycle emails
    try {
      const { processLifecycleEmails } = await import('../notifications/user-comms.mjs');
      const lifecycleResult = await processLifecycleEmails(tenant.env, tenant);
      if (lifecycleResult.sent > 0) {
        log.log(
          `[Scheduled:${tenant.siteId}] ✓ Lifecycle emails: ${lifecycleResult.sent} sent (${lifecycleResult.processed} prospects processed)`
        );
      }
    } catch (lcErr) {
      log.warn(`[Scheduled:${tenant.siteId}] Lifecycle emails failed (non-fatal):`, lcErr.message);
    }
  } catch (error) {
    logger.error('Analytics workflow failed', {
      executionId,
      tenant: tenant.siteId,
      error: error.message,
    });

    log.error(`❌ [${tenant.siteId}] Analytics cycle failed: ${error.message}`);
    throw error;
  }
}

// ─── Impact Measurement ──────────────────────────────────────────────────────

async function measureActionImpacts(actionTracker, extractedData, env, tenant = null) {
  try {
    if (!extractedData?.gsc) {
      return;
    }

    const dailyTotals = Array.isArray(extractedData.gsc.dailyTotals)
      ? extractedData.gsc.dailyTotals
      : [];
    const queries = Array.isArray(extractedData.gsc.queries) ? extractedData.gsc.queries : [];

    let consolidatedSummary = null;
    try {
      consolidatedSummary = tenant
        ? await tenant.kvGet('latest-consolidated', 'json')
        : await env.KV_ANALYTICS?.get('latest-consolidated', 'json');
      consolidatedSummary = consolidatedSummary?.summary || null;
    } catch {
      consolidatedSummary = null;
    }

    const currentMetrics = {
      date: extractedData.gsc.date,
      impressions:
        dailyTotals.length > 0
          ? dailyTotals.reduce((sum, d) => sum + (d.impressions || 0), 0)
          : consolidatedSummary?.totalImpressions ||
          queries.reduce((sum, q) => sum + (q.impressions || 0), 0),
      clicks:
        dailyTotals.length > 0
          ? dailyTotals.reduce((sum, d) => sum + (d.clicks || 0), 0)
          : consolidatedSummary?.totalClicks ||
          queries.reduce((sum, q) => sum + (q.clicks || 0), 0),
      ctr:
        dailyTotals.length > 0
          ? (() => {
            const totalImp = dailyTotals.reduce((sum, d) => sum + (d.impressions || 0), 0);
            const totalClk = dailyTotals.reduce((sum, d) => sum + (d.clicks || 0), 0);
            return totalImp > 0 ? totalClk / totalImp : 0;
          })()
          : (consolidatedSummary?.avgCTR ??
            consolidatedSummary?.avgCtr ??
            (queries.length
              ? queries.reduce((sum, q) => sum + (q.ctr || 0), 0) / queries.length
              : 0)),
      position:
        consolidatedSummary?.avgPosition ||
        (queries.length
          ? queries.reduce((sum, q) => sum + (q.position || 0), 0) / queries.length
          : 0),
    };

    const actionsNeedingMeasurement = await getActionsNeedingImpactMeasurement(env, tenant);

    for (const action of actionsNeedingMeasurement) {
      const baselineMetrics = action.baselineMetrics;
      if (baselineMetrics) {
        const impact = await actionTracker.measureImpact(
          action.id,
          currentMetrics,
          baselineMetrics
        );
        if (impact) {
          log.log(
            `[Impact] Measured impact for recommendation ${action.id}: ${impact.success ? 'SUCCESS' : 'NO IMPACT'}`
          );
        }
      }
    }
  } catch (error) {
    log.error('[Impact] Failed to measure action impacts:', error);
  }
}

async function getActionsNeedingImpactMeasurement(env, tenant = null) {
  try {
    const actions = [];
    const _histList = tenant ? (o) => tenant.historyList(o) : (o) => env.KV_HISTORY.list(o);
    const _histGet = tenant
      ? (k, t) => tenant.historyGet(k, t)
      : (k, t) => env.KV_HISTORY.get(k, t);
    const list = await _histList({ prefix: 'recommendations:', limit: 10 });

    for (const key of list.keys) {
      const batch = await _histGet(key.name, 'json');
      if (batch) {
        for (const rec of batch.recommendations) {
          if (
            [RECOMMENDATION_STATUS.COMPLETED, RECOMMENDATION_STATUS.VERIFIED].includes(
              rec.status
            ) &&
            !rec.impactMeasured
          ) {
            actions.push(rec);
          }
        }
      }
    }

    return actions;
  } catch (error) {
    log.error('[Impact] Failed to get actions needing measurement:', error);
    return [];
  }
}

// ─── R2 Enrichment Snapshots ─────────────────────────────────────────────────

/**
 * Snapshot key enrichments to R2 so they survive KV TTL expiry.
 * These enrichments (insights, link prospects, consolidated) exist only in KV
 * with 7-day TTL. If cron fails for a week, the dashboard goes blank.
 * R2 snapshots provide a durable fallback and power write-ahead diffs.
 *
 * Also computes a "consolidated-changes" diff for delta-awareness.
 */
const ENRICHMENT_SNAPSHOT_KEYS = [
  'latest-consolidated',
  'latest-insights-engine',
  'latest-link-prospects',
  'latest-ai-result',
];

async function _snapshotEnrichmentsToR2(tenant) {
  const r2 = tenant.env.R2_ANALYTICS;
  if (!r2) {
    return;
  }

  const dateKey = new Date().toISOString().split('T')[0];
  const prefix = tenant.siteId ? `${tenant.siteId}/` : '';

  for (const kvKey of ENRICHMENT_SNAPSHOT_KEYS) {
    try {
      const data = await tenant.kvGet(kvKey, 'json');
      if (!data || Object.keys(data).length === 0) {
        continue;
      }

      // Write-ahead diff for consolidated data: compare with yesterday's snapshot
      if (kvKey === 'latest-consolidated') {
        await _computeAndStoreConsolidatedDiff(tenant, r2, prefix, dateKey, data);
      }

      // Store today's enrichment snapshot to R2 (idempotent per day).
      // Write metadata as a separate sidecar file to avoid copying the entire
      // consolidated object in memory (which can be 10-30MB for large sites).
      const r2Key = `${prefix}enrichments/${kvKey.replace('latest-', '')}/${dateKey}.json`;
      await r2.put(r2Key, JSON.stringify(data), {
        httpMetadata: { contentType: 'application/json' },
      });

      // Write lightweight sidecar with provenance metadata
      const metaKey = `${prefix}enrichments/${kvKey.replace('latest-', '')}/${dateKey}.meta.json`;
      await r2.put(
        metaKey,
        JSON.stringify({
          sourceKvKey: kvKey,
          snapshotDate: dateKey,
          tenantId: tenant.siteId,
          size: JSON.stringify(data).length,
        }),
        { httpMetadata: { contentType: 'application/json' } }
      );
    } catch (err) {
      log.warn(`[Snapshot:${tenant.siteId}] Failed to snapshot ${kvKey}: ${err.message}`);
    }
  }
}

/**
 * Compute diff between today's consolidated data and yesterday's R2 snapshot.
 * Stores the delta for "what changed" UI and historical analysis.
 */
async function _computeAndStoreConsolidatedDiff(tenant, r2, prefix, todayKey, currentData) {
  try {
    // Walk back up to 7 days to find the most recent prior snapshot.
    // If cron misses a day (the exact scenario snapshots are designed for),
    // we still produce a diff against the last available snapshot.
    let prevData = null;
    let comparedToDate = null;
    for (let daysBack = 1; daysBack <= 7; daysBack++) {
      const d = new Date(Date.now() - daysBack * TTL_MS.ONE_DAY).toISOString().split('T')[0];
      const prevKey = `${prefix}enrichments/consolidated/${d}.json`;
      const prevObj = await r2.get(prevKey);
      if (prevObj) {
        prevData = await prevObj.json();
        comparedToDate = d;
        break;
      }
    }
    if (!prevData) {
      return;
    } // No prior snapshot found within 7 days

    // Compute high-level diff metrics
    const diff = {
      date: todayKey,
      comparedTo: comparedToDate,
      gsc: _diffGSCMetrics(prevData, currentData),
      timestamp: new Date().toISOString(),
    };

    await r2.put(
      `${prefix}enrichments/consolidated-changes/${todayKey}.json`,
      JSON.stringify(diff),
      { httpMetadata: { contentType: 'application/json' } }
    );
  } catch (err) {
    log.warn(`[Diff:${tenant.siteId}] Consolidated diff failed: ${err.message}`);
  }
}

/**
 * Compute a structured diff between two consolidated GSC snapshots.
 */
function _diffGSCMetrics(prev, current) {
  const pGsc = prev?.gsc || prev?.gscData || {};
  const cGsc = current?.gsc || current?.gscData || {};

  const pQueries = pGsc.queries || [];
  const cQueries = cGsc.queries || [];
  const pPages = pGsc.pages || [];
  const cPages = cGsc.pages || [];

  // Top-level metric changes
  const pTotalClicks = pQueries.reduce((s, q) => s + (q.clicks || 0), 0);
  const cTotalClicks = cQueries.reduce((s, q) => s + (q.clicks || 0), 0);
  const pTotalImps = pQueries.reduce((s, q) => s + (q.impressions || 0), 0);
  const cTotalImps = cQueries.reduce((s, q) => s + (q.impressions || 0), 0);

  // New / lost queries
  const prevQuerySet = new Set(pQueries.map((q) => q.query));
  const currQuerySet = new Set(cQueries.map((q) => q.query));
  const newQueries = cQueries.filter((q) => !prevQuerySet.has(q.query)).slice(0, 20);
  const lostQueries = pQueries.filter((q) => !currQuerySet.has(q.query)).slice(0, 20);

  // Biggest position movers
  const prevPosMap = new Map(pQueries.map((q) => [q.query, q.position]));
  const movers = cQueries
    .filter((q) => prevPosMap.has(q.query))
    .map((q) => ({
      query: q.query,
      from: prevPosMap.get(q.query),
      to: q.position,
      delta: prevPosMap.get(q.query) - q.position,
    }))
    .filter((m) => Math.abs(m.delta) >= 1)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 10);

  return {
    clicks: { previous: pTotalClicks, current: cTotalClicks, delta: cTotalClicks - pTotalClicks },
    impressions: { previous: pTotalImps, current: cTotalImps, delta: cTotalImps - pTotalImps },
    queryCount: {
      previous: pQueries.length,
      current: cQueries.length,
      delta: cQueries.length - pQueries.length,
    },
    pageCount: {
      previous: pPages.length,
      current: cPages.length,
      delta: cPages.length - pPages.length,
    },
    newQueries: newQueries.map((q) => ({
      query: q.query,
      impressions: q.impressions,
      position: q.position,
    })),
    lostQueries: lostQueries.map((q) => ({
      query: q.query,
      impressions: q.impressions,
      position: q.position,
    })),
    topMovers: movers,
  };
}

// ─── Milestone Detection ─────────────────────────────────────────────────────

/**
 * Milestone thresholds — emit user.milestone to marketing worker when crossed.
 * Each milestone fires only once (tracked via KV flag per tenant).
 */
const MILESTONES = [
  { type: 'pages_analyzed', thresholds: [10, 50, 100, 500, 1000] },
  { type: 'total_clicks', thresholds: [100, 500, 1000, 5000, 10000] },
  { type: 'total_impressions', thresholds: [1000, 10000, 50000, 100000] },
  { type: 'streak_days', thresholds: [7, 30, 90, 365] },
];

async function _checkAndEmitMilestones(tenant, extractedData) {
  if (!extractedData?.gsc) {
    return;
  }

  const { _emitMarketingEvent } = await import('./affiliate-handler.mjs');
  const gsc = extractedData.gsc;

  // Compute current metrics
  const metrics = {
    pages_analyzed: gsc.pages?.length || 0,
    total_clicks: gsc.queries?.reduce((s, q) => s + (q.clicks || 0), 0) || 0,
    total_impressions: gsc.queries?.reduce((s, q) => s + (q.impressions || 0), 0) || 0,
  };

  // Streak: count consecutive daily successes
  let streakDays = 1;
  try {
    const prev = await tenant.kvGet('milestone:streak_count');
    const lastDate = await tenant.kvGet('milestone:streak_date');
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - TTL_MS.ONE_DAY).toISOString().slice(0, 10);
    if (lastDate === yesterday) {
      streakDays = parseInt(prev || '0', 10) + 1;
    } else if (lastDate === today) {
      streakDays = parseInt(prev || '1', 10); // already counted today
    }
    await tenant.kvPut('milestone:streak_count', String(streakDays), {
      expirationTtl: TTL.COUPON_USAGE,
    });
    await tenant.kvPut('milestone:streak_date', today, { expirationTtl: TTL.COUPON_USAGE });
  } catch {
    /* streak tracking non-critical */
  }
  metrics.streak_days = streakDays;

  // Check each milestone threshold
  for (const milestone of MILESTONES) {
    const currentValue = metrics[milestone.type] || 0;
    for (const threshold of milestone.thresholds) {
      if (currentValue >= threshold) {
        const flagKey = `milestone:${milestone.type}:${threshold}`;
        const alreadyEmitted = await tenant.kvGet(flagKey);
        if (!alreadyEmitted) {
          log.log(
            `[Milestone:${tenant.siteId}] 🎯 ${milestone.type} crossed ${threshold} (current: ${currentValue})`
          );
          _emitMarketingEvent(tenant.env, 'user.milestone', {
            userId: tenant.siteId,
            milestoneType: milestone.type,
            milestoneValue: threshold,
            currentValue,
          }).catch(() => { }); /* silent: marketing event bus */
          await tenant.kvPut(flagKey, new Date().toISOString(), {
            expirationTtl: TTL.COUPON_USAGE,
          });
        }
      }
    }
  }
}

// ─── Trial Expiring Detection ────────────────────────────────────────────────

/**
 * Check all active subscriptions for trials expiring within 3 days.
 * Emits trial.expiring event once per user per trial (dedup via KV flag).
 * Scans D1 subscriptions table for all active trials.
 */
const TRIAL_WARNING_DAYS = 3;

async function _checkTrialExpiring(env) {
  if (!env?.DB) {
    return;
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const warningThreshold = now + TRIAL_WARNING_DAYS * 86400;

    // Query active trial subscriptions expiring within the warning window
    const { results } = await env.DB.prepare(
      `SELECT email, plan, expires_at, activated_at FROM subscriptions
       WHERE status = 'active'
         AND expires_at > ?
         AND expires_at <= ?
       LIMIT 100`
    )
      .bind(now, warningThreshold)
      .all();

    if (!results?.length) {
      return;
    }

    const { _emitMarketingEvent } = await import('./affiliate-handler.mjs');

    for (const row of results) {
      const flagKey = `trial-expiring-emitted:${row.email}`;
      const alreadyEmitted = await env.KV_ANALYTICS.get(flagKey);
      if (alreadyEmitted) {
        continue;
      }

      const daysRemaining = Math.ceil((row.expires_at - now) / 86400);
      _emitMarketingEvent(env, 'trial.expiring', {
        userId: row.email,
        plan: row.plan,
        daysRemaining,
        expiresAt: new Date(row.expires_at * 1000).toISOString(),
      }).catch(() => { }); /* silent: marketing event bus */

      // Flag for 7 days — won't re-emit for same trial period
      await env.KV_ANALYTICS.put(flagKey, new Date().toISOString(), {
        expirationTtl: 7 * 86400,
      });
      log.log(`[Scheduled] Emitted trial.expiring for ${row.email} (${daysRemaining} days left)`);
    }
  } catch (e) {
    log.warn('[Scheduled] Trial expiry scan failed:', e.message);
  }
}
