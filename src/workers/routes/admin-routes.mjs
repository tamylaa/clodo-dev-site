/**
 * Admin Routes — Handler for /admin/*, /api/data-*, and /__test/* endpoints
 *
 * Contains data management routes (require admin auth), test-only routes,
 * and the legacy dashboard fallback.
 */

import { createAnalyticsOrchestrator } from '../../ai/analytics-orchestrator.mjs';
import { TTL } from '../../config/ttl.mjs';
import {
  listAllTenants,
  resolveTenantContextForSite,
} from '@internal/cloudflare-wl-platform/tenancy';
import { escapeHtml as _escapeHtml } from '../../utils/sanitize.mjs';
import {
  recordPipelineRun,
  getExecutionDashboard,
  extractDataProof,
} from '../../observability/execution-tracker.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'admin-routes' });

/**
 * Handle data management routes (admin only)
 */
export async function handleDataManagementRoutes(request, env, verifyAdminToken, tenant = null) {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;

  // Fail closed: require tenant context for all data operations to prevent
  // cross-tenant data leakage via unscoped KV reads/writes.
  if (!tenant?.kvGet) {
    logger.warn('[AdminRoutes] Rejecting request — tenant context missing (fail-closed)');
    return new Response(JSON.stringify({ error: 'Tenant context required for data operations' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const _kvGet = (k, t) => tenant.kvGet(k, t);
  const _kvPut = (k, v, o) => tenant.kvPut(k, v, o);
  const _kvDel = (k) => tenant.kvDelete(k);
  const _histGet = (k, t) => tenant.historyGet(k, t);
  const _histPut = (k, v, o) => tenant.historyPut(k, v, o);
  const _histDel = (k) => tenant.historyDelete(k);
  const _histList = (o) => tenant.historyList(o);

  // All data management routes require admin auth
  const token = request.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    // GET /api/data-status — show catalog status for all sources
    if (method === 'GET' && path === '/api/data-status') {
      const { getDataStatus } = await import('../../storage/data-catalog.mjs');
      const status = await getDataStatus(env);
      return new Response(JSON.stringify(status), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/health — operations health summary (last 24h)
    if (method === 'GET' && path === '/api/health') {
      const { getHealthSummary } = await import('../../utils/operation-logger.mjs');
      const kvPrefix = tenant ? `${tenant.siteId}:` : '';
      const health = await getHealthSummary(env.KV_ANALYTICS, kvPrefix);
      return new Response(JSON.stringify(health), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/insights — view cached insight engine results
    if (method === 'GET' && path === '/api/insights') {
      const insights = await _kvGet('latest-insights-engine', 'json');
      if (!insights) {
        return new Response(
          JSON.stringify({ ok: false, error: 'No cached insights. Run the pipeline first.' }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
      const typeFilter = url.searchParams.get('type');
      const sevFilter = url.searchParams.get('severity');
      let filtered = insights.insights || [];
      if (typeFilter) {
        filtered = filtered.filter((i) => i.type === typeFilter);
      }
      if (sevFilter) {
        filtered = filtered.filter((i) => i.severity === sevFilter);
      }

      // Count by type and severity for summary
      const byType = {};
      const bySeverity = {};
      for (const i of insights.insights || []) {
        byType[i.type] = (byType[i.type] || 0) + 1;
        bySeverity[i.severity] = (bySeverity[i.severity] || 0) + 1;
      }

      return new Response(
        JSON.stringify({
          ok: true,
          total: (insights.insights || []).length,
          filtered: filtered.length,
          byType,
          bySeverity,
          detectors: insights.summary?.detectors || {},
          insights: filtered,
        }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    // GET /api/data-storage-report — show R2 storage usage
    if (method === 'GET' && path === '/api/data-storage-report') {
      const { getStorageReport } = await import('../../storage/data-lifecycle.mjs');
      const report = await getStorageReport(env);
      return new Response(JSON.stringify(report || { error: 'No R2 bucket available' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /admin/backfill — trigger manual backfill iteration
    if (method === 'POST' && path === '/admin/backfill') {
      const bfStart = Date.now();
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const body = await request.json().catch(() => ({}));
      try {
        const result = await orchestrator.executeWorkflow('backfill', body);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'admin',
          workflow: 'backfill',
          tenantId: tenant?.siteId || 'default',
          durationMs: Date.now() - bfStart,
          success: true,
          details: { dataProof: extractDataProof(result) },
        });
        return new Response(JSON.stringify({ success: true, result }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'admin',
          workflow: 'backfill',
          tenantId: tenant?.siteId || 'default',
          durationMs: Date.now() - bfStart,
          success: false,
          error: err.message,
        });
        throw err;
      }
    }

    // POST /admin/lifecycle — trigger manual lifecycle run
    if (method === 'POST' && path === '/admin/lifecycle') {
      const lcStart = Date.now();
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const body = await request.json().catch(() => ({}));
      try {
        const result = await orchestrator.executeWorkflow('lifecycle', body);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'admin',
          workflow: 'lifecycle',
          tenantId: tenant?.siteId || 'default',
          durationMs: Date.now() - lcStart,
          success: true,
          details: { dataProof: extractDataProof(result) },
        });
        return new Response(JSON.stringify({ success: true, result }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'admin',
          workflow: 'lifecycle',
          tenantId: tenant?.siteId || 'default',
          durationMs: Date.now() - lcStart,
          success: false,
          error: err.message,
        });
        throw err;
      }
    }

    // POST /admin/run-analytics — trigger manual analytics workflow
    if (method === 'POST' && path === '/admin/run-analytics') {
      const raStart = Date.now();
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const body = await request.json().catch(() => ({}));
      const workflowName = body.workflow || 'quick-analysis';
      try {
        const result = await orchestrator.executeWorkflow(workflowName, body);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'admin',
          workflow: workflowName,
          tenantId: tenant?.siteId || 'default',
          durationMs: Date.now() - raStart,
          success: true,
          details: { dataProof: extractDataProof(result) },
        });
        return new Response(JSON.stringify({ success: true, workflow: workflowName, result }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'admin',
          workflow: workflowName,
          tenantId: tenant?.siteId || 'default',
          durationMs: Date.now() - raStart,
          success: false,
          error: err.message,
        });
        throw err;
      }
    }

    // POST /admin/rebuild-catalog — rebuild catalog from R2 data
    if (method === 'POST' && path === '/admin/rebuild-catalog') {
      const { rebuildAllCatalogs } = await import('../../storage/data-catalog.mjs');
      const result = await rebuildAllCatalogs(env);
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /admin/crawl-content — crawl website pages and store content audit
    if (method === 'POST' && path === '/admin/crawl-content') {
      try {
        const { analyzePages } = await import('../../extractors/content-analyzer.mjs');

        const body = await request.json().catch(() => ({}));
        let pageUrls = body.urls || [];

        if (pageUrls.length === 0) {
          const consolidatedData = await _kvGet('latest-consolidated', 'json');
          const gscPages =
            consolidatedData?.gsc?.pages ||
            consolidatedData?.gscData?.pages ||
            consolidatedData?.pages ||
            [];
          pageUrls = [...new Set(gscPages.map((p) => p.page || p.url).filter(Boolean))];

          if (pageUrls.length === 0) {
            const siteUrl = (tenant ? tenant.getSiteUrl() : env.SITE_URL) || '';
            if (siteUrl) {
              pageUrls = [siteUrl];
            }
          }
        }

        if (pageUrls.length === 0) {
          return new Response(
            JSON.stringify({
              success: false,
              error:
                'No pages to crawl. Run analytics extraction first, or provide URLs in the request body: { "urls": ["https://..."] }',
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const limitedUrls = pageUrls.slice(0, 20);
        const audit = await analyzePages(limitedUrls, { concurrency: 3, env });

        await _kvPut('latest-content-audit', JSON.stringify(audit), {
          expirationTtl: TTL.CONSOLIDATED_DATA,
        });

        return new Response(
          JSON.stringify({
            success: true,
            pagesAnalyzed: audit.successfulPages,
            pagesFailed: audit.failedPages,
            totalIssues: audit.summary?.totalIssues || 0,
            totalSuggestions: audit.summary?.totalSuggestions || 0,
            analyzedAt: audit.analyzedAt,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[ContentCrawl] Error:', error);
        return new Response(
          JSON.stringify({
            success: false,
            error: error.message,
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // GET /admin/cron-status — unified pipeline execution dashboard
    if (method === 'GET' && path === '/admin/cron-status') {
      try {
        const tenantIds = await listAllTenants(env);
        const tenants = [];
        for (const tid of tenantIds) {
          try {
            tenants.push(await resolveTenantContextForSite(env, tid));
          } catch (tErr) {
            tenants.push({
              siteId: tid,
              domain: tid,
              kvGet: () => Promise.resolve(null),
              _resolveError: tErr.message,
            });
          }
        }

        const dashboard = await getExecutionDashboard(env, tenants);

        const url = new URL(request.url);
        const format = url.searchParams.get('format');
        if (format === 'json') {
          return new Response(JSON.stringify({ ok: true, ...dashboard }), {
            headers: { 'Content-Type': 'application/json' },
          });
        }

        // Rich HTML view
        const html = _renderCronStatusDashboard(dashboard);
        return new Response(html, {
          headers: { 'Content-Type': 'text/html' },
        });
      } catch (err) {
        logger.error('[CronStatus] Error:', err.message);
        return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // GET /admin/governance/decisions — durable governance decision stream (D1)
    if (method === 'GET' && path === '/admin/governance/decisions') {
      try {
        const { queryGovernanceDecisions } = await import(
          '../../governance/governance-decisions-store.mjs'
        );

        const source = url.searchParams.get('source') || undefined;
        const enforcement = url.searchParams.get('enforcement') || undefined;
        const since = url.searchParams.get('since') || undefined;
        const until = url.searchParams.get('until') || undefined;
        const limit = Number(url.searchParams.get('limit') || 100);

        // Fail-closed default: scope reads to current tenant unless explicitly overridden.
        const actorTenantId =
          url.searchParams.get('actorTenantId') || tenant?.siteId || undefined;

        const decisions = await queryGovernanceDecisions(env, {
          source,
          enforcement,
          actorTenantId,
          since,
          until,
          limit,
        });

        return new Response(
          JSON.stringify({
            ok: true,
            filters: { source, enforcement, actorTenantId, since, until, limit },
            count: decisions.length,
            decisions,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[GovernanceDecisions] Error:', err.message);
        return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // GET /admin/governance/slo — governance outcome rates and source distribution
    if (method === 'GET' && path === '/admin/governance/slo') {
      try {
        const { summarizeGovernanceDecisions } = await import(
          '../../governance/governance-decisions-store.mjs'
        );

        const since = url.searchParams.get('since') || undefined;
        const until = url.searchParams.get('until') || undefined;

        const summary = await summarizeGovernanceDecisions(env, { since, until });
        const total = summary.total || 0;
        const pct = (n) => (total > 0 ? Number(((n / total) * 100).toFixed(2)) : 0);

        return new Response(
          JSON.stringify({
            ok: true,
            window: { since: since || null, until: until || null },
            totals: summary,
            rates: {
              passRatePct: pct(summary.passed),
              observedViolationRatePct: pct(summary.observed_violation),
              blockedRatePct: pct(summary.blocked),
              bypassedRatePct: pct(summary.bypassed),
            },
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[GovernanceSLO] Error:', err.message);
        return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // GET /admin/governance/lineage?decisionId=... — end-to-end decision/event lineage for auditors
    if (method === 'GET' && path === '/admin/governance/lineage') {
      try {
        const decisionId = (url.searchParams.get('decisionId') || '').trim();
        if (!decisionId) {
          return new Response(JSON.stringify({ ok: false, error: 'decisionId is required' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const actorTenantId =
          url.searchParams.get('actorTenantId') || tenant?.siteId || undefined;
        const eventLimit = Math.min(Number(url.searchParams.get('eventLimit') || 250) || 250, 500);

        const [{ queryGovernanceDecisions }, { getEventJournal }] = await Promise.all([
          import('../../governance/governance-decisions-store.mjs'),
          import('../../platform/event-bus.mjs'),
        ]);

        const decisions = await queryGovernanceDecisions(env, {
          decisionId,
          actorTenantId,
          limit: 10,
        });

        const journal = await getEventJournal(env, {
          tenantId: tenant?.siteId || '',
          decisionId,
          limit: eventLimit,
        });

        const timeline = [
          ...decisions.map((d) => ({
            ts: d.ts,
            kind: 'governance_decision',
            decisionId: d.decisionId,
            source: d.source,
            enforcement: d.enforcement,
            mode: d.mode,
            actorTenantId: d.actorTenantId,
            targetTenantId: d.targetTenantId,
            reason: d.reason,
          })),
          ...journal.events.map((e) => ({
            ts: e.timestamp,
            kind: 'platform_event',
            eventId: e.id,
            event: e.event,
            source: e.source,
            decisionId: e.decisionId || null,
            actionType: e.actionType || null,
          })),
        ].sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));

        return new Response(
          JSON.stringify({
            ok: true,
            decisionId,
            actorTenantId: actorTenantId || null,
            decisionsCount: decisions.length,
            eventsCount: journal.events.length,
            decision: decisions[0] || null,
            events: journal.events,
            timeline,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[GovernanceLineage] Error:', err.message);
        return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // POST /admin/governance/backfill-decision-ids — patch historical KV records lacking decisionId
    if (method === 'POST' && path === '/admin/governance/backfill-decision-ids') {
      try {
        const body = await request.json().catch(() => ({}));
        const daysBack = Number(body.daysBack || url.searchParams.get('daysBack') || 8);
        const dryRun =
          body.dryRun === true ||
          url.searchParams.get('dryRun') === '1' ||
          url.searchParams.get('dryRun') === 'true';

        const { backfillAuthorityDecisionIds } = await import('../../governance/decision-log.mjs');
        const result = await backfillAuthorityDecisionIds(env, {
          daysBack,
          dryRun,
          persistD1: true,
        });

        return new Response(
          JSON.stringify({
            ok: true,
            ...result,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[GovernanceBackfill] Error:', err.message);
        return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // GET /admin/governance/tenant-migration-status — preflight counts before strict-not-null rollouts
    if (method === 'GET' && path === '/admin/governance/tenant-migration-status') {
      try {
        const { getMissingSiteIdCounts } = await import('../../governance/tenant-siteid-backfill.mjs');
        const counts = await getMissingSiteIdCounts(env);
        return new Response(
          JSON.stringify({
            ok: true,
            tenant: tenant?.siteId || null,
            ...counts,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[TenantMigrationStatus] Error:', err.message);
        return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // POST /admin/governance/tenant-migration-backfill — fill NULL/blank site_id rows for current tenant
    if (method === 'POST' && path === '/admin/governance/tenant-migration-backfill') {
      try {
        const body = await request.json().catch(() => ({}));
        const dryRun =
          body.dryRun === true ||
          url.searchParams.get('dryRun') === '1' ||
          url.searchParams.get('dryRun') === 'true';

        const { backfillMissingSiteIds } = await import('../../governance/tenant-siteid-backfill.mjs');
        const result = await backfillMissingSiteIds(env, {
          siteId: tenant?.siteId,
          dryRun,
        });

        return new Response(
          JSON.stringify({
            ok: true,
            ...result,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[TenantMigrationBackfill] Error:', err.message);
        const status = /siteId is required/i.test(err.message) ? 400 : 500;
        return new Response(JSON.stringify({ ok: false, error: err.message || 'Internal server error' }), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    /**
     * Render the enriched /admin/cron-status HTML dashboard.
     */
    function _renderCronStatusDashboard(dashboard) {
      const { stats, pipelineHistory, tenantStatus, lastCronExecution } = dashboard;

      // Format a relative time string
      function relTime(iso) {
        if (!iso) {
          return '-';
        }
        const diff = Date.now() - new Date(iso).getTime();
        if (diff < 60_000) {
          return 'just now';
        }
        if (diff < 3600_000) {
          return `${Math.floor(diff / 60_000)}m ago`;
        }
        if (diff < 86400_000) {
          return `${Math.floor(diff / 3600_000)}h ago`;
        }
        return `${Math.floor(diff / 86400_000)}d ago`;
      }

      // Source badge color
      function srcColor(src) {
        const colors = {
          cron: '#3b82f6',
          trigger: '#8b5cf6',
          dashboard: '#f59e0b',
          admin: '#6366f1',
        };
        return colors[src] || '#6b7280';
      }

      // Stats cards
      const statsHtml = `
        <div class="stats-grid">
          <div class="stat-card"><div class="stat-num">${stats.totalRuns}</div><div class="stat-label">Total Runs (last 30d)</div></div>
          <div class="stat-card"><div class="stat-num">${stats.runsLast24h}</div><div class="stat-label">Runs Last 24h</div></div>
          <div class="stat-card"><div class="stat-num">${stats.successRate}%</div><div class="stat-label">Success Rate</div></div>
          <div class="stat-card"><div class="stat-num">${stats.avgDurationMs > 1000 ? (stats.avgDurationMs / 1000).toFixed(1) + 's' : stats.avgDurationMs + 'ms'}</div><div class="stat-label">Avg Duration</div></div>
          ${Object.entries(stats.sourceBreakdown)
          .map(
            ([src, count]) =>
              `<div class="stat-card"><div class="stat-num" style="color:${srcColor(src)}">${count}</div><div class="stat-label">${_escapeHtml(src)} runs</div></div>`
          )
          .join('')}
        </div>`;

      // Pipeline history table
      const historyRows = pipelineHistory
        .map((r) => {
          const status = r.success
            ? '<span class="badge badge-ok">OK</span>'
            : '<span class="badge badge-err">FAIL</span>';
          const dur =
            r.durationMs > 1000
              ? (r.durationMs / 1000).toFixed(1) + 's'
              : (r.durationMs || 0) + 'ms';
          const detailParts = [];
          if (r.details?.tenantsProcessed) {
            detailParts.push(`${r.details.tenantsSucceeded}/${r.details.tenantsProcessed} tenants`);
          }
          if (r.details?.hasExtraction !== undefined) {
            detailParts.push(r.details.hasExtraction ? 'extraction OK' : 'extraction failed');
          }
          if (r.details?.phase) {
            detailParts.push(r.details.phase);
          }
          if (r.cron) {
            detailParts.push(`cron: ${r.cron}`);
          }
          const detailStr = detailParts.join(' · ');

          // Data proof badges
          const proof = r.details?.dataProof;
          let proofHtml = '';
          if (proof) {
            const badges = [];
            if (proof.extraction) {
              const e = proof.extraction;
              badges.push(`<span class="proof-badge" title="GSC Queries">Q:${e.gscQueries}</span>`);
              badges.push(`<span class="proof-badge" title="GSC Pages">P:${e.gscPages}</span>`);
              if (e.bingQueries) {
                badges.push(
                  `<span class="proof-badge proof-bing" title="Bing Queries">B:${e.bingQueries}</span>`
                );
              }
              if (e.cfDailyTraffic) {
                badges.push(
                  `<span class="proof-badge proof-cf" title="CF Days">CF:${e.cfDailyTraffic}d</span>`
                );
              }
              if (e.gscHistoricalDays) {
                badges.push(
                  `<span class="proof-badge proof-hist" title="Historical + Fresh days">${e.gscHistoricalDays}+${e.gscFreshDays}d</span>`
                );
              }
            }
            if (proof.consolidation) {
              const c = proof.consolidation;
              const clicks =
                c.totalClicks >= 1000 ? (c.totalClicks / 1000).toFixed(1) + 'k' : c.totalClicks;
              const imps =
                c.totalImpressions >= 1000
                  ? (c.totalImpressions / 1000).toFixed(1) + 'k'
                  : c.totalImpressions;
              badges.push(
                `<span class="proof-badge proof-clicks" title="Total Clicks">${clicks} clicks</span>`
              );
              badges.push(
                `<span class="proof-badge proof-imps" title="Total Impressions">${imps} imps</span>`
              );
              if (c.cfPageViews) {
                const pv =
                  c.cfPageViews >= 1000 ? (c.cfPageViews / 1000).toFixed(1) + 'k' : c.cfPageViews;
                badges.push(
                  `<span class="proof-badge proof-cf" title="CF Page Views">${pv} PV</span>`
                );
              }
              if (c.platformCount) {
                badges.push(
                  `<span class="proof-badge proof-plat" title="Connected Platforms">${c.platformCount} src</span>`
                );
              }
            }
            if (proof.workflow) {
              if (proof.workflow.stepsCompleted) {
                badges.push(
                  `<span class="proof-badge proof-steps" title="Steps completed">${proof.workflow.stepsCompleted} steps</span>`
                );
              }
            }
            proofHtml = badges.length ? `<div class="proof-row">${badges.join('')}</div>` : '';
          }

          return `<tr>
          <td>${_escapeHtml(relTime(r.timestamp))}<br><small style="color:#6b7280">${_escapeHtml(r.timestamp || '')}</small></td>
          <td><span class="src-badge" style="background:${srcColor(r.source)}">${_escapeHtml(r.source)}</span></td>
          <td>${_escapeHtml(r.workflow || '-')}</td>
          <td>${_escapeHtml(r.tenantId || '-')}</td>
          <td>${dur}</td>
          <td>${status}</td>
          <td>${r.error ? `<span style="color:#ef4444">${_escapeHtml(r.error).slice(0, 120)}</span>` : ''}</td>
          <td><small>${_escapeHtml(detailStr)}</small>${proofHtml}</td>
        </tr>`;
        })
        .join('');

      // Per-tenant status table
      const tenantRows = Object.entries(tenantStatus)
        .map(([tid, s]) => {
          if (s.error) {
            return `<tr><td>${_escapeHtml(tid)}</td><td colspan="6"><span style="color:#ef4444">${_escapeHtml(s.error)}</span></td></tr>`;
          }
          const dailyAge = s.daily ? relTime(s.daily) : '-';
          const weeklyAge = s.weekly ? relTime(s.weekly) : '-';
          const monthlyAge = s.monthly ? relTime(s.monthly) : '-';
          const stale = s.daily && Date.now() - new Date(s.daily).getTime() > 26 * 3600_000;
          const dailyClass = stale ? 'style="color:#ef4444;font-weight:bold"' : '';
          const lastRun = s.recentRuns?.[0];
          const lastRunInfo = lastRun
            ? `${lastRun.source}/${lastRun.workflow} ${relTime(lastRun.timestamp)}`
            : 'none';

          // Insight count badge
          const insightBadge =
            s.insightCount > 0
              ? `<span class="proof-badge${s.insightHighCount > 0 ? ' proof-clicks' : ''}" title="${Object.entries(
                s.insightTypes || {}
              )
                .map(([t, c]) => t + ':' + c)
                .join(
                  ', '
                )}">${s.insightCount} insight${s.insightCount !== 1 ? 's' : ''}${s.insightHighCount > 0 ? ' (' + s.insightHighCount + ' high)' : ''}</span>`
              : '<span style="color:#6b7280;font-size:0.75rem">none</span>';

          return `<tr>
          <td>${_escapeHtml(s.domain || tid)}</td>
          <td ${dailyClass}>${_escapeHtml(dailyAge)}${s.daily ? `<br><small style="color:#6b7280">${_escapeHtml(s.daily)}</small>` : ''}</td>
          <td>${_escapeHtml(weeklyAge)}</td>
          <td>${_escapeHtml(monthlyAge)}</td>
          <td>${insightBadge}</td>
          <td>${s.lastError ? `<span style="color:#ef4444">${_escapeHtml(s.lastError).slice(0, 100)}</span>` : '<span style="color:#22c55e">none</span>'}</td>
          <td><small>${_escapeHtml(lastRunInfo)}</small></td>
        </tr>`;
        })
        .join('');

      // Last cron execution info
      const cronInfo = lastCronExecution
        ? `<p style="color:#6b7280">Last cron batch: ${_escapeHtml(lastCronExecution.cron || 'manual')} at ${_escapeHtml(lastCronExecution.startedAt || '?')} — ${lastCronExecution.tenantsSucceeded || 0}/${lastCronExecution.tenantsProcessed || 0} tenants OK, ${(lastCronExecution.durationMs / 1000).toFixed(1)}s</p>`
        : '<p style="color:#6b7280">No cron executions recorded yet.</p>';

      return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Pipeline Status Dashboard</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:-apple-system,system-ui,'Segoe UI',Roboto,sans-serif;background:#0c0f17;color:#e8ecf4;padding:24px;line-height:1.5}
  h1{margin-bottom:8px;font-size:1.5rem}
  h2{margin:24px 0 12px;font-size:1.15rem;color:#94a3b8}
  a{color:#60a5fa}
  .stats-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;margin:16px 0}
  .stat-card{background:#151923;border:1px solid #262d3d;border-radius:8px;padding:16px;text-align:center}
  .stat-num{font-size:1.6rem;font-weight:700;color:#60a5fa}
  .stat-label{font-size:0.8rem;color:#94a3b8;margin-top:4px}
  table{width:100%;border-collapse:collapse;font-size:0.85rem;margin-bottom:24px}
  th,td{padding:8px 10px;border:1px solid #1e293b;text-align:left;vertical-align:top}
  th{background:#151923;color:#94a3b8;font-weight:600;white-space:nowrap}
  tr:nth-child(even){background:#12161f}
  .badge{padding:2px 8px;border-radius:4px;font-size:0.75rem;font-weight:600}
  .badge-ok{background:#14532d;color:#4ade80}
  .badge-err{background:#7f1d1d;color:#fca5a5}
  .src-badge{padding:2px 8px;border-radius:4px;font-size:0.72rem;font-weight:600;color:#fff}
  .proof-row{display:flex;flex-wrap:wrap;gap:3px;margin-top:4px}
  .proof-badge{display:inline-block;padding:1px 6px;border-radius:3px;font-size:0.68rem;font-weight:600;background:#1e293b;color:#94a3b8;border:1px solid #334155}
  .proof-clicks{background:#14532d;color:#4ade80;border-color:#166534}
  .proof-imps{background:#1e3a5f;color:#93c5fd;border-color:#1d4ed8}
  .proof-cf{background:#422006;color:#fbbf24;border-color:#92400e}
  .proof-bing{background:#312e81;color:#a5b4fc;border-color:#4338ca}
  .proof-hist{background:#164e63;color:#67e8f9;border-color:#155e75}
  .proof-plat{background:#3f3f46;color:#d4d4d8;border-color:#52525b}
  .proof-steps{background:#1a1a2e;color:#a78bfa;border-color:#4c1d95}
  small{font-size:0.75rem}
  .top-bar{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
  .top-bar a{font-size:0.85rem;margin-left:12px}
</style>
</head><body>
  <div class="top-bar">
    <h1>Pipeline Status Dashboard</h1>
    <div><a href="?format=json">JSON</a></div>
  </div>  ${stats.runsLast24h === 0 ? '<div style="background:#7f1d1d22;border:1px solid #ef4444;border-radius:6px;padding:10px 14px;margin-bottom:16px;color:#fca5a5;">⚠️ No pipeline runs in the last 24 hours. Check cron schedule and worker health.</div>' : ''}  ${statsHtml}
  ${cronInfo}

  <h2>Recent Pipeline Executions</h2>
  <table>
    <thead><tr>
      <th>When</th><th>Source</th><th>Workflow</th><th>Tenant</th><th>Duration</th><th>Status</th><th>Error</th><th>Details</th>
    </tr></thead>
    <tbody>${historyRows || '<tr><td colspan="8" style="color:#6b7280">No executions recorded yet. Trigger a run or wait for the next cron.</td></tr>'}</tbody>
  </table>

  <h2>Per-Tenant Cron Status</h2>
  <table>
    <thead><tr>
      <th>Tenant</th><th>Last Daily</th><th>Last Weekly</th><th>Last Monthly</th><th>Insights</th><th>Last Error</th><th>Most Recent Run</th>
    </tr></thead>
    <tbody>${tenantRows || '<tr><td colspan="7" style="color:#6b7280">No tenants found.</td></tr>'}</tbody>
  </table>

  <p style="color:#475569;font-size:0.75rem;margin-top:24px">Auto-refreshes every 60s &middot; <span id="ts">${new Date().toISOString()}</span></p>
  <script>setTimeout(()=>location.reload(),60000)</script>
</body></html>`;
    }

    // POST /admin/reset — reset analytics data (partial or full)
    if (method === 'POST' && path === '/admin/reset') {
      try {
        const body = await request.json().catch(() => ({}));
        const scopes = body.scopes || ['analytics', 'ai', 'content'];
        let deleted = 0;

        if (scopes.includes('analytics')) {
          const analyticsKeys = [
            'latest-consolidated',
            'previous-consolidated',
            'latest-opportunities',
            'latest-trends',
            'latest-clusters',
            'latest-anomalies',
          ];
          for (const key of analyticsKeys) {
            try {
              await _kvDel(key);
              deleted++;
            } catch {
              /* */
            }
          }
        }

        if (scopes.includes('ai')) {
          for (const key of ['latest-ai-result', 'learning-memory']) {
            try {
              await _kvDel(key);
              deleted++;
            } catch {
              /* */
            }
          }
        }

        if (scopes.includes('content')) {
          try {
            await _kvDel('latest-content-audit');
            deleted++;
          } catch {
            /* */
          }
        }

        if (scopes.includes('history')) {
          const prefixes = [
            'recommendations:',
            'analysis:',
            'notification:',
            'consolidated:',
            'execution:',
          ];
          for (const prefix of prefixes) {
            try {
              const list = await _histList({ prefix, limit: 100 });
              for (const key of list.keys) {
                await _histDel(key.name);
                deleted++;
              }
            } catch {
              /* */
            }
          }
        }

        if (scopes.includes('r2') && env.R2_ANALYTICS) {
          try {
            // In SaaS mode, only delete tenant-scoped R2 objects
            const listPrefix =
              tenant && tenant.deployMode === 'saas'
                ? { prefix: `${tenant.siteId}/`, limit: 100 }
                : { limit: 100 };
            const listed = await env.R2_ANALYTICS.list(listPrefix);
            for (const obj of listed.objects || []) {
              await env.R2_ANALYTICS.delete(obj.key);
              deleted++;
            }
          } catch {
            /* */
          }
        }

        return new Response(
          JSON.stringify({
            success: true,
            deleted,
            scopes,
            timestamp: new Date().toISOString(),
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[Reset] Error:', error);
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Internal server error',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error('[DataManagement] Error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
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
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const { createActionTracker } = await import('../../ai/action-tracker.mjs');

    // POST /__test/seed - seed a recommendation batch
    if (request.method === 'POST' && path === '/__test/seed') {
      let body;
      try {
        body = await request.json();
      } catch (err) {
        const raw = await request.text().catch(() => '<unreadable>');
        logger.error('Test seed JSON parse error:', err && err.message, 'raw:', raw);
        return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (!body || !body.batchId || !Array.isArray(body.recommendations)) {
        return new Response(JSON.stringify({ error: 'Invalid seed payload' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      await env.KV_HISTORY.put(
        `recommendations:${body.batchId}`,
        JSON.stringify({
          id: body.batchId,
          status: 'active',
          recommendations: body.recommendations,
        })
      );
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /__test/measure - trigger measurement for a recommendation
    if (request.method === 'POST' && path === '/__test/measure') {
      let body;
      try {
        body = await request.json();
      } catch (err) {
        const raw = await request.text().catch(() => '<unreadable>');
        logger.error('Test measure JSON parse error:', err && err.message, 'raw:', raw);
        return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const { recId, currentMetrics, baselineMetrics } = body || {};
      if (!recId || !currentMetrics || !baselineMetrics) {
        return new Response(JSON.stringify({ error: 'Invalid measure payload' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const tracker = createActionTracker(env);
      const impact = await tracker.measureImpact(recId, currentMetrics, baselineMetrics);
      return new Response(JSON.stringify({ success: true, impact }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /__test/clear - clear test keys
    if (request.method === 'POST' && path === '/__test/clear') {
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
          logger.error('Test clear JSON parse error:', err && err.message, 'raw:', raw);
          return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      } else {
        logger.error('Test clear received empty body');
        return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const prefix = body.prefix || 'recommendations:';
      const list = await env.KV_HISTORY.list({ prefix, limit: 500 });
      for (const k of list.keys) {
        await env.KV_HISTORY.delete(k.name);
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Test route not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error('Test route error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'text/html' },
    });
  } catch (error) {
    return new Response('Dashboard unavailable', { status: 500 });
  }
}
