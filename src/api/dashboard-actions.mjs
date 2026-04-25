/**
 * Dashboard Actions — Route handler for /dashboard/* actions
 *
 * Handles recommendation lifecycle actions, content crawling,
 * analysis triggering, and data reset — all accessible from
 * the dashboard UI without requiring an admin token.
 */
/* eslint-disable no-undef */

import { createActionTracker } from '../ai/action-tracker.mjs';
import { createActionContractEngine } from '../ai/action-contract.mjs';
import { createAnalyticsOrchestrator } from '../ai/analytics-orchestrator.mjs';
import { createAnalyticsConfigManager } from '../ai/config-manager.mjs';
import { parseContactsFromEnv } from '../notifications/index.js';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { CONTENT_AUDIT_LIMITS } from '../config/content-audit-limits.mjs';
import { SITEMAP_HEALTH_THRESHOLDS } from '../config/analysis-constants.mjs';
import { fetchSitemapUrls, fetchSitemapHealth } from '../extractors/sitemap-auditor.mjs';
import { buildPlatformReadiness } from '../insights/platform-readiness-detector.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { ACTION_ROUTES } from '../config/api-constants.mjs';
import {
  RECOMMENDATION_STATUS,
  RECOMMENDATION_PROOF_COPY,
  RESOLVED_RECOMMENDATION_STATUSES,
} from '../config/recommendation-lifecycle.mjs';
import { extractShopifyPlanContext, SHOPIFY_PLAN_LIMITS } from '../billing/shopify-plan-context.mjs';
import { jsonResp as _sharedJsonResp } from '../utils/api-envelope.mjs';
import { recordPipelineRun, extractDataProof } from '../observability/execution-tracker.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { getSessionUser } from '../workers/session.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'dashboard-actions' });

function _toIsoTimestamp(value) {
  if (!value && value !== 0) {
    return null;
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  // Preserve valid ISO strings as-is (avoid re-serializing through Date which adds .000Z)
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : value;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function _extractFreshnessTimestamp(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  // User cache shape: { data: consolidatedData, cachedAt, siteUrl, days }
  const nested = raw.data && typeof raw.data === 'object' ? raw.data : raw;

  return (
    _toIsoTimestamp(nested?.metadata?.extractedAt) ||
    _toIsoTimestamp(nested?.metadata?.timestamp) ||
    _toIsoTimestamp(raw?.metadata?.extractedAt) ||
    _toIsoTimestamp(raw?.metadata?.timestamp) ||
    _toIsoTimestamp(raw?.cachedAt) ||
    _toIsoTimestamp(nested?.cachedAt) ||
    _toIsoTimestamp(raw?.timestamp) ||
    _toIsoTimestamp(nested?.timestamp)
  );
}

const _BRAND_HOST = new URL(PLATFORM_DEFAULTS.siteUrl).hostname;

function _deriveContractScope(request, url) {
  const fromHeader =
    request.headers.get('X-Contract-Scope') || request.headers.get('x-contract-scope');
  const candidate = fromHeader || url.hostname || 'default-site';
  return String(candidate)
    .toLowerCase()
    .replace(/[^a-z0-9:_-]/g, '_');
}

function _validateContractPayload(body = {}) {
  const kpi = String(body.kpi || '').toLowerCase();
  const windowDays = Number(body.windowDays);
  const targetDelta = Number(body.targetDelta);
  const baselineMetrics = body.baselineMetrics || {};
  const allowedKpis = new Set(['impressions', 'clicks', 'ctr', 'position']);

  if (!body.hypothesis || String(body.hypothesis).trim().length < 8) {
    return { ok: false, error: 'hypothesis must be at least 8 characters' };
  }
  if (!allowedKpis.has(kpi)) {
    return { ok: false, error: 'kpi must be one of impressions|clicks|ctr|position' };
  }
  if (![7, 14, 28].includes(windowDays)) {
    return { ok: false, error: 'windowDays must be one of 7|14|28' };
  }
  if (!Number.isFinite(targetDelta)) {
    return { ok: false, error: 'targetDelta must be numeric' };
  }
  if (!Number.isFinite(Number(baselineMetrics[kpi]))) {
    return { ok: false, error: `baselineMetrics.${kpi} must be numeric` };
  }

  return {
    ok: true,
    payload: {
      hypothesis: String(body.hypothesis).trim(),
      kpi,
      targetDelta,
      windowDays,
      baselineMetrics,
      category: body.category || 'general',
    },
  };
}

function _looksLikeHttpUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }
  return /^https?:\/\//i.test(value.trim());
}

function _uniqueUrls(values = [], max = 8) {
  const out = [];
  const seen = new Set();
  for (const value of values) {
    if (!_looksLikeHttpUrl(value)) {
      continue;
    }
    const url = value.trim();
    if (seen.has(url)) {
      continue;
    }
    seen.add(url);
    out.push(url);
    if (out.length >= max) {
      break;
    }
  }
  return out;
}

function _extractVerificationTargets(rec) {
  const urls = [];
  const data = rec?.data || {};

  if (_looksLikeHttpUrl(rec?.url)) {
    urls.push(rec.url);
  }
  if (_looksLikeHttpUrl(rec?.page)) {
    urls.push(rec.page);
  }

  const affectedPages = Array.isArray(rec?.affectedPages) ? rec.affectedPages : [];
  for (const p of affectedPages) {
    if (typeof p === 'string' && _looksLikeHttpUrl(p)) {
      urls.push(p);
    } else if (p && typeof p === 'object') {
      for (const key of ['url', 'page', 'loc', 'canonical']) {
        if (_looksLikeHttpUrl(p[key])) {
          urls.push(p[key]);
        }
      }
    }
  }

  for (const key of ['examples', 'pages', 'redirectedPages', 'loops', 'longChains']) {
    const list = Array.isArray(data[key]) ? data[key] : [];
    for (const item of list) {
      if (typeof item === 'string' && _looksLikeHttpUrl(item)) {
        urls.push(item);
      } else if (item && typeof item === 'object') {
        for (const k of ['url', 'page', 'loc', 'canonical', 'redirectedTo']) {
          if (_looksLikeHttpUrl(item[k])) {
            urls.push(item[k]);
          }
        }
      }
    }
  }

  return _uniqueUrls(urls);
}

async function _probeUrl(url) {
  try {
    const head = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VisibilityAnalytics-ProofVerifier/1.0)' },
    });
    return {
      url,
      status: head.status,
      redirectTo:
        head.status >= 300 && head.status < 400 ? head.headers.get('location') || null : null,
      ok: head.status === 200,
    };
  } catch {
    try {
      const get = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VisibilityAnalytics-ProofVerifier/1.0)',
          Range: 'bytes=0-0',
        },
      });
      return {
        url,
        status: get.status,
        redirectTo:
          get.status >= 300 && get.status < 400 ? get.headers.get('location') || null : null,
        ok: get.status === 200,
      };
    } catch {
      return { url, status: 0, redirectTo: null, ok: false };
    }
  }
}

function _normPath(url) {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return (
      String(url || '')
        .split('?')[0]
        .split('#')[0]
        .replace(/\/+$/, '') || '/'
    );
  }
}

async function _verifyRecommendationProof(rec, env) {
  const targets = _extractVerificationTargets(rec);
  const checks = [];
  for (const u of targets.slice(0, 6)) {
    checks.push(await _probeUrl(u));
  }

  let pageIssueChecks = [];
  try {
    const contentAudit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');
    const pages = Array.isArray(contentAudit?.pages) ? contentAudit.pages : [];
    const targetPaths = new Set(targets.map(_normPath));
    const recTitle = String(rec?.title || '').toLowerCase();

    for (const page of pages) {
      const pagePath = _normPath(page.finalUrl || page.url);
      if (!targetPaths.has(pagePath)) {
        continue;
      }
      const issues = Array.isArray(page.issues) ? page.issues.map((i) => i.type) : [];
      if (recTitle.includes('canonical') && issues.includes('canonical_points_to_redirect')) {
        pageIssueChecks.push({
          page: page.url,
          check: 'canonical_points_to_redirect',
          passed: false,
        });
      }
      if (recTitle.includes('hreflang') && issues.includes('hreflang_missing_x_default')) {
        pageIssueChecks.push({
          page: page.url,
          check: 'hreflang_missing_x_default',
          passed: false,
        });
      }
      if (recTitle.includes('verification') || recTitle.includes('ownership')) {
        const hasTag = Boolean(page?.elements?.hasGoogleSiteVerification);
        pageIssueChecks.push({
          page: page.url,
          check: 'google_site_verification_tag',
          passed: hasTag,
        });
      }
    }
  } catch {
    pageIssueChecks = [];
  }

  const failedUrlChecks = checks.filter((c) => !c.ok);
  const failedIssueChecks = pageIssueChecks.filter((c) => c.passed === false);
  const hasChecks = checks.length > 0 || pageIssueChecks.length > 0;
  const passed = hasChecks && failedUrlChecks.length === 0 && failedIssueChecks.length === 0;

  return {
    verifiedAt: new Date().toISOString(),
    passed,
    summary: passed
      ? 'Proof checks passed: URLs returned HTTP 200 and issue-specific checks show no active blockers.'
      : 'Proof checks found unresolved blockers. Keep recommendation open and re-run verification after fixes.',
    checks: {
      urlChecks: checks,
      pageIssueChecks,
    },
    failedCount: failedUrlChecks.length + failedIssueChecks.length,
  };
}

/**
 * Handle dashboard action routes — accessible from the dashboard UI without admin token.
 */
export async function handleDashboardActions(request, env, ctx, tenant = null) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Verify the request comes from our own dashboard (same origin) or a service binding.
  // Service binding detection: no Origin header + non-public hostname = internal call.
  const publicHosts = [
    _BRAND_HOST,
    new URL(PLATFORM_DEFAULTS.appUrlFallback).hostname,
    'localhost',
  ];
  const hasOrigin = Boolean(request.headers.get('Origin'));
  const isServiceBinding = !publicHosts.includes(url.hostname) && !hasOrigin;

  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const isSameOrigin = origin.includes(url.hostname) || referer.includes(url.hostname) || !origin;

  if (!isSameOrigin && !isServiceBinding) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    // ── Data freshness endpoint (lightweight, for polling) ───────────────
    if (request.method === 'GET' && path === '/dashboard/freshness') {
      try {
        let ts = null;

        // /my cockpit: use user-scoped cache freshness when a valid session exists.
        const sessionUser = await getSessionUser(request, env).catch(() => null);
        if (sessionUser?.email) {
          const userRaw = await env.KV_ANALYTICS.get(
            `user:${sessionUser.email}:latest-consolidated`,
            'json'
          ).catch(() => null);
          ts = _extractFreshnessTimestamp(userRaw);
        }

        // /cockpit + admin fallback: use tenant/platform latest consolidated payload.
        if (!ts) {
          const analyticsRaw = await env.KV_ANALYTICS.get('latest-consolidated', 'json').catch(
            () => null
          );
          ts = _extractFreshnessTimestamp(analyticsRaw);
        }

        // Legacy fallback for older deployments that still store history snapshots.
        if (!ts) {
          const historyRaw = await env.KV_HISTORY.get('consolidated:default-site', 'json').catch(
            () => null
          );
          ts = _extractFreshnessTimestamp(historyRaw);
        }

        return new Response(JSON.stringify({ timestamp: ts }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
        });
      } catch {
        return new Response(JSON.stringify({ timestamp: null }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // ── Recommendation lifecycle actions ─────────────────────────────────

    // GET /dashboard/actions/progress-state/:id — Load in-flight action progress for resume
    if (request.method === 'GET' && path.startsWith(ACTION_ROUTES.PROGRESS_STATE)) {
      const parentId = decodeURIComponent(path.split(ACTION_ROUTES.PROGRESS_STATE)[1]);
      try {
        const progressKey = `page-progress:${parentId}`;
        const progress = await env.KV_HISTORY.get(progressKey, 'json');
        if (progress) {
          return new Response(JSON.stringify({ success: true, progress }), {
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true, progress: null }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        logger.error('[DashboardActions] Freshness error:', err);
        return new Response(JSON.stringify({ success: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // POST /dashboard/actions/progress-state/:id — Save in-flight action progress for resume
    if (path.startsWith(ACTION_ROUTES.PROGRESS_STATE)) {
      const parentId = decodeURIComponent(path.split(ACTION_ROUTES.PROGRESS_STATE)[1]);
      const body = await request.json().catch(() => ({}));
      try {
        const progressKey = `page-progress:${parentId}`;
        const existing = (await env.KV_HISTORY.get(progressKey, 'json')) || { pages: {} };
        // Merge: body can contain { currentPageIndex, stepStates, pages }
        if (body.currentPageIndex != null) {
          existing.currentPageIndex = body.currentPageIndex;
        }
        if (body.stepStates) {
          existing.stepStates = body.stepStates;
        }
        if (body.pages) {
          Object.assign(existing.pages || {}, body.pages);
        }
        existing.lastUpdated = new Date().toISOString();
        existing.priorityId = parentId;
        await env.KV_HISTORY.put(progressKey, JSON.stringify(existing), {
          expirationTtl: TTL.PROGRESS_HISTORY,
        });
        return new Response(JSON.stringify({ success: true, saved: true }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        logger.error('[DashboardActions] Progress state error:', err);
        return new Response(JSON.stringify({ success: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // ── Weekly Mission State ─────────────────────────────────────────────

    // GET /dashboard/weekly-mission/state — Load weekly mission state from KV
    if (request.method === 'GET' && path === '/dashboard/weekly-mission/state') {
      try {
        const weekKey = _getWeekKeyServer();
        const kvKey = `weekly-mission:${weekKey}`;
        const state = await env.KV_HISTORY.get(kvKey, 'json');
        return new Response(
          JSON.stringify({
            success: true,
            weekKey,
            state: state || { completed: [], startedAt: {} },
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        logger.error('[DashboardActions] Weekly mission GET error:', err);
        return new Response(JSON.stringify({ success: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // POST /dashboard/weekly-mission/state — Save/merge weekly mission state to KV
    if (path === '/dashboard/weekly-mission/state') {
      try {
        const body = await request.json().catch(() => ({}));
        const weekKey = body.weekKey || _getWeekKeyServer();
        const kvKey = `weekly-mission:${weekKey}`;
        const existing = (await env.KV_HISTORY.get(kvKey, 'json')) || {
          completed: [],
          startedAt: {},
        };

        // Merge completed arrays (union)
        if (body.completed && Array.isArray(body.completed)) {
          const merged = new Set([...existing.completed, ...body.completed]);
          existing.completed = [...merged];
        }
        // Merge started-at timestamps
        if (body.startedAt && typeof body.startedAt === 'object') {
          existing.startedAt = { ...(existing.startedAt || {}), ...body.startedAt };
        }
        // Merge completion records (enriched schema)
        if (body.completionRecords && Array.isArray(body.completionRecords)) {
          if (!existing.completionRecords) {
            existing.completionRecords = [];
          }
          const existingIds = new Set(existing.completionRecords.map((r) => r.taskId));
          for (const rec of body.completionRecords) {
            if (rec.taskId && !existingIds.has(rec.taskId)) {
              existing.completionRecords.push(rec);
              existingIds.add(rec.taskId);
            }
          }
        }
        existing.lastUpdated = new Date().toISOString();

        await env.KV_HISTORY.put(kvKey, JSON.stringify(existing), {
          expirationTtl: TTL.NOTIFICATION_HISTORY,
        });
        return new Response(JSON.stringify({ success: true, state: existing }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        logger.error('[DashboardActions] Weekly mission POST error:', err);
        return new Response(JSON.stringify({ success: false, error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // POST /dashboard/actions/start/:id — Start working on a recommendation
    if (path.startsWith(ACTION_ROUTES.START)) {
      const recId = decodeURIComponent(path.split(ACTION_ROUTES.START)[1]);
      const body = await request.json().catch(() => ({}));
      const contractScope = _deriveContractScope(request, url);
      const actionTracker = createActionTracker(env);
      await actionTracker.trackActionTaken(recId, {
        type: body.type || 'manual',
        description: body.description || 'Started from dashboard',
        title: body.title || undefined,
      });

      // Capture baseline at ACTION START — this is the "before" snapshot
      // so we can measure actual impact of the user's changes
      try {
        const _daSiteId =
          (url.searchParams.get('site') || '')
            .replace(/^(sc-domain:|https?:\/\/)/, '')
            .replace(/\/$/, '') || 'default';
        const existingBaseline = await env.KV_HISTORY.get(`baseline:${_daSiteId}:${recId}`, 'json');
        if (!existingBaseline) {
          const { captureGranularBaseline } = await import('../feedback/impact-tracker.mjs');
          const consolidatedData =
            (await env.KV_ANALYTICS.get('latest-consolidated', 'json')) || {};
          const rec = await actionTracker.getRecommendation(recId);
          if (rec) {
            await captureGranularBaseline(rec, consolidatedData, env, _daSiteId);
            logger.info(`[Dashboard] Baseline captured at action start for ${recId}`);
          }
        }
      } catch (err) {
        logger.warn('[Dashboard] Baseline capture at start failed (non-critical):', err.message);
      }

      // Optional inline contract attachment (admin/system-friendly API path)
      let contract = null;
      try {
        if (body.contract && typeof body.contract === 'object') {
          const v = _validateContractPayload(body.contract);
          if (v.ok) {
            contract = await actionTracker.attachContract(recId, v.payload, contractScope);
          }
        }
      } catch (err) {
        logger.warn('[Dashboard] Contract attachment at start failed (non-critical):', err.message);
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: 'acted',
          contractAttached: Boolean(contract),
          contract,
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // POST /dashboard/actions/progress/:id — Add a progress note
    if (path.startsWith(ACTION_ROUTES.PROGRESS)) {
      const recId = decodeURIComponent(path.split(ACTION_ROUTES.PROGRESS)[1]);
      const body = await request.json().catch(() => ({}));
      if (!body.note) {
        return new Response(JSON.stringify({ error: 'Note text is required' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const actionTracker = createActionTracker(env);
      const progressNote = await actionTracker.addProgressNote(recId, body.note);
      return new Response(JSON.stringify({ success: true, progressNote }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /dashboard/actions/complete/:id — Mark recommendation as completed
    // Handles both full IDs and sub-page IDs (parentId::page-N)
    if (path.startsWith(ACTION_ROUTES.COMPLETE)) {
      const rawId = decodeURIComponent(path.split(ACTION_ROUTES.COMPLETE)[1]);
      const body = await request.json().catch(() => ({}));
      const actionTracker = createActionTracker(env);

      // Check if this is a sub-page completion (e.g. "recId::page-0")
      const subPageMatch = rawId.match(/^(.+)::page-(\d+)$/);
      if (subPageMatch) {
        const parentId = subPageMatch[1];
        const pageIdx = parseInt(subPageMatch[2], 10);
        // Store sub-page progress under the parent recommendation
        try {
          const progressKey = `page-progress:${parentId}`;
          const existing = (await env.KV_HISTORY.get(progressKey, 'json')) || { pages: {} };
          existing.pages[pageIdx] = {
            status: RECOMMENDATION_STATUS.COMPLETED,
            completedAt: new Date().toISOString(),
            notes: body.notes || '',
          };
          existing.lastUpdated = new Date().toISOString();
          await env.KV_HISTORY.put(progressKey, JSON.stringify(existing), {
            expirationTtl: TTL.PROGRESS_HISTORY,
          });
        } catch (err) {
          logger.warn('[Dashboard] Sub-page progress save failed:', err.message);
        }
        return new Response(
          JSON.stringify({ success: true, status: 'page-completed', pageIndex: pageIdx }),
          {
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }

      // Full recommendation completion
      await actionTracker.markActionCompleted(rawId, body.notes || '', new Date().toISOString());

      let verification = null;
      if (body.verifyProof === true) {
        const rec = await actionTracker.getRecommendation(rawId);
        if (rec) {
          verification = await _verifyRecommendationProof(rec, env);
          if (verification.passed) {
            await actionTracker.updateRecommendationStatus(rawId, {
              status: RECOMMENDATION_STATUS.VERIFIED,
              verifiedAt: verification.verifiedAt,
              verification,
            });
          } else {
            await actionTracker.updateRecommendationStatus(rawId, {
              verification,
            });
          }
        }
      }

      // Phase 5: capture granular baseline for impact attribution (fallback — in case start didn't capture it)
      try {
        const _daSiteIdComplete =
          (url.searchParams.get('site') || '')
            .replace(/^(sc-domain:|https?:\/\/)/, '')
            .replace(/\/$/, '') || 'default';
        const existingBaseline = await env.KV_HISTORY.get(
          `baseline:${_daSiteIdComplete}:${rawId}`,
          'json'
        );
        if (!existingBaseline) {
          const { captureGranularBaseline } = await import('../feedback/impact-tracker.mjs');
          const consolidatedData =
            (await env.KV_ANALYTICS.get('latest-consolidated', 'json')) || {};
          const rec = await actionTracker.getRecommendation(rawId);
          if (rec) {
            await captureGranularBaseline(rec, consolidatedData, env, _daSiteIdComplete);
            logger.info(`[Dashboard] Fallback baseline captured at completion for ${rawId}`);
          }
        }
      } catch (err) {
        logger.warn('[Dashboard] Granular baseline capture failed (non-critical):', err.message);
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: verification?.passed
            ? RECOMMENDATION_STATUS.VERIFIED
            : RECOMMENDATION_STATUS.COMPLETED,
          verification,
          message: verification?.passed
            ? RECOMMENDATION_PROOF_COPY.VERIFIED_MESSAGE
            : RECOMMENDATION_PROOF_COPY.COMPLETE_MESSAGE,
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // POST /dashboard/actions/verify/:id — Run proof checks and mark recommendation verified when checks pass
    if (path.startsWith(ACTION_ROUTES.VERIFY)) {
      const recId = decodeURIComponent(path.split(ACTION_ROUTES.VERIFY)[1]);
      const actionTracker = createActionTracker(env);
      const rec = await actionTracker.getRecommendation(recId);
      if (!rec) {
        return new Response(JSON.stringify({ success: false, error: 'Recommendation not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const verification = await _verifyRecommendationProof(rec, env);
      if (verification.passed) {
        await actionTracker.updateRecommendationStatus(recId, {
          status: RECOMMENDATION_STATUS.VERIFIED,
          verifiedAt: verification.verifiedAt,
          verification,
        });
      } else {
        await actionTracker.updateRecommendationStatus(recId, {
          verification,
        });
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: verification.passed
            ? RECOMMENDATION_STATUS.VERIFIED
            : rec.status || RECOMMENDATION_STATUS.ACTED,
          verification,
          message: verification.passed
            ? RECOMMENDATION_PROOF_COPY.VERIFIED_MESSAGE
            : RECOMMENDATION_PROOF_COPY.VERIFY_FAILED_MESSAGE,
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // POST /dashboard/actions/dismiss/:id — Dismiss a recommendation with reason
    // Handles both full IDs and sub-page IDs (parentId::page-N)
    if (path.startsWith(ACTION_ROUTES.DISMISS)) {
      const rawId = decodeURIComponent(path.split(ACTION_ROUTES.DISMISS)[1]);
      const body = await request.json().catch(() => ({}));
      const actionTracker = createActionTracker(env);

      // Check if this is a sub-page skip
      const subPageMatch = rawId.match(/^(.+)::page-(\d+)$/);
      if (subPageMatch) {
        const parentId = subPageMatch[1];
        const pageIdx = parseInt(subPageMatch[2], 10);
        try {
          const progressKey = `page-progress:${parentId}`;
          const existing = (await env.KV_HISTORY.get(progressKey, 'json')) || { pages: {} };
          existing.pages[pageIdx] = {
            status: 'skipped',
            skippedAt: new Date().toISOString(),
            reason: body.reason || 'skipped_from_cockpit',
          };
          existing.lastUpdated = new Date().toISOString();
          await env.KV_HISTORY.put(progressKey, JSON.stringify(existing), {
            expirationTtl: TTL.PROGRESS_HISTORY,
          });
        } catch (err) {
          logger.warn('[Dashboard] Sub-page dismiss save failed:', err.message);
        }
        return new Response(
          JSON.stringify({ success: true, status: 'page-skipped', pageIndex: pageIdx }),
          {
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }

      await actionTracker.updateRecommendationStatus(rawId, {
        status: RECOMMENDATION_STATUS.DISMISSED,
        dismissedAt: new Date().toISOString(),
        reason: body.reason || 'not_relevant',
      });
      return new Response(
        JSON.stringify({ success: true, status: RECOMMENDATION_STATUS.DISMISSED }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // GET /dashboard/actions/lifecycle/:id — Get full lifecycle for a recommendation
    if (request.method === 'GET' && path.startsWith(ACTION_ROUTES.LIFECYCLE)) {
      const recId = decodeURIComponent(path.split(ACTION_ROUTES.LIFECYCLE)[1]);
      const actionTracker = createActionTracker(env);
      const lifecycle = await actionTracker.getRecommendationWithLifecycle(recId);
      if (!lifecycle) {
        return new Response(JSON.stringify({ error: 'Recommendation not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // Also load impact data if available
      let impact = null;
      try {
        const { getRecommendationImpact } = await import('../feedback/impact-tracker.mjs');
        const _daLifecycleSiteId =
          (url.searchParams.get('site') || '')
            .replace(/^(sc-domain:|https?:\/\/)/, '')
            .replace(/\/$/, '') || 'default';
        impact = await getRecommendationImpact(recId, env, _daLifecycleSiteId);
      } catch {
        /* */
      }

      return new Response(JSON.stringify({ success: true, lifecycle, impact }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /dashboard/actions/timeline/:id — Get timeline events
    if (request.method === 'GET' && path.startsWith(ACTION_ROUTES.TIMELINE)) {
      const recId = decodeURIComponent(path.split(ACTION_ROUTES.TIMELINE)[1]);
      const actionTracker = createActionTracker(env);

      // Get the recommendation
      const rec = await actionTracker.getRecommendation(recId);
      if (!rec) {
        return new Response(JSON.stringify({ success: false, error: 'Recommendation not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // Build timeline from recommendation data
      const timeline = [];
      if (rec.generatedAt || rec.createdAt) {
        timeline.push({
          type: 'generated',
          timestamp: rec.generatedAt || rec.createdAt,
          label: 'Generated',
        });
      }
      if (rec.viewedAt) {
        timeline.push({ type: 'viewed', timestamp: rec.viewedAt, label: 'Viewed' });
      }
      if (rec.actionedAt || rec.actedAt) {
        timeline.push({
          type: 'acted',
          timestamp: rec.actionedAt || rec.actedAt,
          label: 'Action Started',
          detail: rec.actionDescription || rec.action?.description,
        });
      }
      // Progress notes
      for (const note of rec.progressNotes || []) {
        timeline.push({
          type: 'note',
          timestamp: note.timestamp || note.addedAt,
          label: 'Progress Note',
          detail: note.note || note.text,
        });
      }
      if (rec.completedAt) {
        timeline.push({
          type: RECOMMENDATION_STATUS.COMPLETED,
          timestamp: rec.completedAt,
          label: 'Completed',
          detail: rec.completionNotes || rec.notes,
        });
      }
      if (rec.verifiedAt) {
        timeline.push({
          type: RECOMMENDATION_STATUS.VERIFIED,
          timestamp: rec.verifiedAt,
          label: RECOMMENDATION_PROOF_COPY.VERIFIED_TIMELINE_LABEL,
          detail: rec.verification?.summary || RECOMMENDATION_PROOF_COPY.VERIFIED_TIMELINE_DETAIL,
        });
      }
      if (rec.dismissedAt) {
        timeline.push({
          type: RECOMMENDATION_STATUS.DISMISSED,
          timestamp: rec.dismissedAt,
          label: 'Dismissed',
          detail: rec.dismissReason || rec.reason,
        });
      }

      // Load impact data
      let impact = null;
      try {
        const { getRecommendationImpact } = await import('../feedback/impact-tracker.mjs');
        const _daTimelineSiteId =
          (url.searchParams.get('site') || '')
            .replace(/^(sc-domain:|https?:\/\/)/, '')
            .replace(/\/$/, '') || 'default';
        impact = await getRecommendationImpact(recId, env, _daTimelineSiteId);
      } catch {
        /* */
      }

      return new Response(
        JSON.stringify({
          success: true,
          recommendation: rec,
          timeline: timeline.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)),
          impact,
        }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    // GET /dashboard/actions/summary — Get lifecycle summary for the feedback loop section
    if (request.method === 'GET' && path === '/dashboard/actions/summary') {
      try {
        const { computeQualityScores } = await import('../feedback/quality-scorer.mjs');
        const { getEffectivenessSummary } = await import('../feedback/impact-tracker.mjs');

        const [quality, effectiveness] = await Promise.allSettled([
          computeQualityScores(env, { days: 90 }),
          getEffectivenessSummary(env, { days: 90 }),
        ]);

        // Load all recommendations with their statuses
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
        const statusCounts = {
          generated: 0,
          viewed: 0,
          acted: 0,
          completed: 0,
          verified: 0,
          dismissed: 0,
          expired: 0,
        };
        for (const rec of allRecs) {
          const s = rec.status || RECOMMENDATION_STATUS.GENERATED;
          if (statusCounts[s] !== undefined) {
            statusCounts[s]++;
          }
        }

        return new Response(
          JSON.stringify({
            success: true,
            statusCounts,
            totalRecommendations: allRecs.length,
            completed: statusCounts.completed + statusCounts.verified,
            ready: statusCounts.generated + statusCounts.viewed,
            quality: quality.status === 'fulfilled' ? quality.value : null,
            effectiveness: effectiveness.status === 'fulfilled' ? effectiveness.value : null,
            activeRecommendations: allRecs.filter(
              (r) => !RESOLVED_RECOMMENDATION_STATUSES.includes(r.status)
            ),
          }),
          {
            headers: { 'Content-Type': 'application/json' },
          }
        );
      } catch (error) {
        logger.error('[Dashboard] Summary error:', error);
        return new Response(
          JSON.stringify({ success: true, statusCounts: {}, totalRecommendations: 0 }),
          {
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // ── PageSpeed On-Demand Testing ─────────────────────────────────

    // POST /dashboard/pagespeed-test — run PSI on specific URLs (or default top pages)
    if (path === '/dashboard/pagespeed-test' && request.method === 'POST') {
      try {
        const { runPageSpeedAudit } = await import('../extractors/pagespeed.mjs');
        const { AnalyticsOrchestrator } = await import('../ai/analytics-orchestrator.mjs');
        const body = await request.json().catch(() => ({}));
        const strategy = body.strategy || 'mobile';
        let urls = body.urls || [];

        // If no URLs provided, pick top pages from consolidated data
        if (urls.length === 0) {
          const consolidated = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
          const gscPages = consolidated?.gsc?.pages || [];
          urls = gscPages
            .filter((p) => p.page && (p.impressions || 0) > 0)
            .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
            .slice(0, 5)
            .map((p) => p.page);
        }

        // Ensure we have at least something
        if (urls.length === 0) {
          let siteUrl = env.SITE_URL || '';
          if (siteUrl.startsWith('sc-domain:')) {
            siteUrl = 'https://' + siteUrl.replace('sc-domain:', '');
          }
          if (!siteUrl) {
            return Response.json(
              { error: 'No URLs available and SITE_URL not configured' },
              { status: 400 }
            );
          }
          urls = [siteUrl];
        }

        // Cap at 10 pages to stay within Worker CPU limits
        urls = urls.slice(0, 10);

        const result = await runPageSpeedAudit(urls, {
          apiKey: env.PAGESPEED_API_KEY || null,
          strategy,
          concurrency: 2,
          timeout: 30000,
        });

        // Store as latest + append to history
        await env.KV_ANALYTICS.put('latest-pagespeed', JSON.stringify(result), {
          expirationTtl: TTL.CONTENT_AUDIT,
        });
        if (result.successfulPages > 0) {
          await AnalyticsOrchestrator.appendHistory(env, result);
        }

        return new Response(
          JSON.stringify({
            success: true,
            pagesAudited: result.successfulPages,
            pagesFailed: result.failedPages,
            avgScore: result.summary?.avgPerformanceScore,
            strategy,
            auditedAt: result.auditedAt,
            pages: (result.pages || []).map((p) => ({
              url: p.url,
              score: p.performanceScore,
              cwv: p.cwv,
            })),
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[PageSpeedTest] Error:', error);
        return new Response(JSON.stringify({ success: false, error: 'PageSpeed test failed' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // GET /dashboard/enrichment-status — poll background enrichment progress
    if (path === '/dashboard/enrichment-status' && request.method === 'GET') {
      try {
        const progress = await env.KV_ANALYTICS.get('enrichment-progress', 'json');
        if (!progress) {
          return new Response(
            JSON.stringify({ complete: true, completedSteps: 0, totalSteps: 0 }),
            {
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        return new Response(JSON.stringify(progress), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({ complete: true }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // GET /dashboard/pagespeed-history — return rolling PSI trend data
    if (path === '/dashboard/pagespeed-history' && request.method === 'GET') {
      try {
        const history = (await env.KV_ANALYTICS.get('pagespeed-history', 'json')) || [];
        return new Response(JSON.stringify({ success: true, history }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (error) {
        return new Response(
          JSON.stringify({ success: false, error: 'Failed to load PageSpeed history' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // POST /dashboard/classify-intents — run keyword intent classification against stored data
    if (path === '/dashboard/classify-intents' && request.method === 'POST') {
      try {
        const consolidatedData = (await env.KV_ANALYTICS.get('latest-consolidated', 'json')) || {};
        const queries = consolidatedData?.gsc?.queries || [];
        if (!queries.length) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'No queries in consolidated data. Run analytics first.',
            }),
            {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        const { classifyAllQueries } = await import('../ai/keyword-intent.mjs');
        const result = classifyAllQueries(consolidatedData);
        // Persist to KV so cockpit picks it up
        await env.KV_ANALYTICS.put('latest-intent-analysis', JSON.stringify(result), {
          expirationTtl: TTL.INTENT_ANALYSIS,
        });
        return new Response(
          JSON.stringify({
            success: true,
            totalClassified: result.totalClassified,
            distribution: result.distribution,
            highValueCount: result.highValueQueries?.length || 0,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        return new Response(
          JSON.stringify({ success: false, error: 'Intent classification failed' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // POST /dashboard/crawl-content — crawl website pages
    if (path === '/dashboard/crawl-content') {
      try {
        const { analyzePages } = await import('../extractors/content-analyzer.mjs');

        const body = await request.json().catch(() => ({}));
        let pageUrls = body.urls || [];

        if (pageUrls.length === 0) {
          const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
          const gscPages =
            consolidatedData?.gsc?.pages ||
            consolidatedData?.gscData?.pages ||
            consolidatedData?.pages ||
            [];
          pageUrls = gscPages.map((p) => p.page || p.url).filter(Boolean);
          pageUrls = [...new Set(pageUrls)];

          if (pageUrls.length === 0) {
            const siteUrl = env.SITE_URL || '';
            if (siteUrl) {
              pageUrls = [siteUrl];
            }
          }
        }

        logger.info(`[DashboardCrawl] Discovered ${pageUrls.length} pages to crawl`);

        if (pageUrls.length === 0) {
          return new Response(
            JSON.stringify({
              success: false,
              error:
                'No pages to crawl. Run analytics extraction first, or wait for the daily cron job to collect data.',
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        // Apply plan-aware crawl limit from Shopify subscription headers
        const planCtx = extractShopifyPlanContext(request);
        const requestedCrawlLimit = planCtx ? planCtx.limits.crawlPages : 20;
        const crawlLimit = Math.min(
          requestedCrawlLimit,
          CONTENT_AUDIT_LIMITS.DASHBOARD_CRAWL_MAX_PAGES
        );
        const limitedUrls = pageUrls.slice(0, crawlLimit);
        logger.info(
          `[DashboardCrawl] Plan=${planCtx?.planId || 'default'}, crawling ${limitedUrls.length}/${pageUrls.length} pages (requested=${requestedCrawlLimit}, applied=${crawlLimit})`
        );
        const audit = await analyzePages(limitedUrls, {
          concurrency: CONTENT_AUDIT_LIMITS.DASHBOARD_CRAWL_CONCURRENCY,
          env,
        });

        await env.KV_ANALYTICS.put('latest-content-audit', JSON.stringify(audit), {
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
            requestedCrawlLimit,
            appliedCrawlLimit: crawlLimit,
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[DashboardCrawl] Error:', error);
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Content crawl failed',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // POST /dashboard/trigger-analysis — trigger a full analytics cycle
    if (path === '/dashboard/trigger-analysis') {
      const taStart = Date.now();
      try {
        const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
        const configManager = createAnalyticsConfigManager(env);
        const siteConfig = await configManager.getSiteConfig('default-site');
        const workflowParams = {
          siteUrl:
            (tenant ? tenant.getSiteUrl?.() : null) || siteConfig.siteUrl || env.SITE_URL || '',
          contacts: siteConfig.contacts || parseContactsFromEnv(env),
        };

        const result = await orchestrator.executeWorkflow('quick-analysis', workflowParams);

        // Record execution with data proof
        const taProof = extractDataProof(result);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'dashboard',
          workflow: 'quick-analysis',
          durationMs: Date.now() - taStart,
          success: true,
          details: {
            hasData: Boolean(result.consolidate),
            hasRecommendations: Boolean(result.analyze),
            dataProof: taProof,
          },
        });

        // Auto-crawl content if no content audit exists yet (runs in background, non-blocking)
        let contentAuditRan = false;
        try {
          const existingAudit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');
          const auditAge = existingAudit?.analyzedAt
            ? Date.now() - new Date(existingAudit.analyzedAt).getTime()
            : Infinity;
          const THREE_DAYS = TTL_MS.THREE_DAYS;

          if (!existingAudit || auditAge > THREE_DAYS) {
            const { analyzePages } = await import('../extractors/content-analyzer.mjs');
            const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
            const gscPages =
              consolidatedData?.gsc?.pages ||
              consolidatedData?.gscData?.pages ||
              consolidatedData?.pages ||
              [];
            let pageUrls = [...new Set(gscPages.map((p) => p.page || p.url).filter(Boolean))];
            // Bootstrap from sitemap when GSC data is sparse (new/unindexed sites).
            if (pageUrls.length < SITEMAP_HEALTH_THRESHOLDS.GSC_SPARSE_THRESHOLD && env.SITE_URL) {
              try {
                const sitemapUrls = await fetchSitemapUrls(
                  env.SITE_URL,
                  CONTENT_AUDIT_LIMITS.AUTO_CRAWL_MAX_PAGES
                );
                const gscSet = new Set(pageUrls);
                for (const u of sitemapUrls) {
                  if (!gscSet.has(u)) {
                    pageUrls.push(u);
                  }
                  if (pageUrls.length >= CONTENT_AUDIT_LIMITS.AUTO_CRAWL_MAX_PAGES) {
                    break;
                  }
                }
              } catch {
                /* sitemap bootstrap non-critical */
              }
            }
            if (pageUrls.length === 0 && env.SITE_URL) {
              pageUrls = [env.SITE_URL];
            }

            if (pageUrls.length > 0) {
              const crawlLimit = CONTENT_AUDIT_LIMITS.AUTO_CRAWL_MAX_PAGES;
              const crawlConcurrency = CONTENT_AUDIT_LIMITS.AUTO_CRAWL_CONCURRENCY;
              logger.info(
                `[TriggerAnalysis] Auto-crawling ${Math.min(pageUrls.length, crawlLimit)} pages for content audit`
              );
              const audit = await analyzePages(pageUrls.slice(0, crawlLimit), {
                concurrency: crawlConcurrency,
                env,
              });
              await env.KV_ANALYTICS.put('latest-content-audit', JSON.stringify(audit), {
                expirationTtl: TTL.CONSOLIDATED_DATA,
              });
              logger.info(
                `[TriggerAnalysis] ✓ Content audit: ${audit.successfulPages} pages crawled`
              );
              contentAuditRan = true;
            }
          }
        } catch (crawlErr) {
          logger.warn('[TriggerAnalysis] Auto-crawl failed (non-critical):', crawlErr.message);
        }

        // Build platform readiness snapshot and persist so the cockpit can surface
        // prerequisite issues immediately without waiting for the next cron pipeline.
        let platformReadiness = null;
        try {
          const consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
          const latestContentAudit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');
          let sitemapHealthSnap = null;
          if (env.SITE_URL) {
            sitemapHealthSnap = await fetchSitemapHealth(env.SITE_URL).catch(() => null);
          }
          platformReadiness = buildPlatformReadiness({
            consolidatedData,
            sitemapHealth: sitemapHealthSnap,
            contentAudit: latestContentAudit,
            gscConnected: Boolean(consolidatedData?.gsc || consolidatedData?.gscData),
            cloudflareConnected: Boolean(consolidatedData?.cloudflare),
          });
          await env.KV_ANALYTICS.put(
            'platform-readiness',
            JSON.stringify({ ...platformReadiness, computedAt: new Date().toISOString() }),
            { expirationTtl: TTL.CONSOLIDATED_DATA }
          );
        } catch (prErr) {
          logger.warn(
            '[TriggerAnalysis] Platform readiness build failed (non-fatal):',
            prErr.message
          );
        }

        return new Response(
          JSON.stringify({
            success: true,
            message:
              'Analysis cycle completed.' +
              (contentAuditRan ? ' Content audit also refreshed.' : '') +
              ' Dashboard will show updated data on next refresh.',
            hasData: Boolean(result.consolidate),
            hasRecommendations: Boolean(result.analyze),
            contentAuditRan,
            platformReadiness: platformReadiness || undefined,
            timestamp: new Date().toISOString(),
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[DashboardTrigger] Error:', error);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'dashboard',
          workflow: 'quick-analysis',
          durationMs: Date.now() - taStart,
          success: false,
          error: error.message,
        });
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Analysis trigger failed',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // POST /dashboard/trigger-refresh — two-phase data refresh
    // Phase 1 (synchronous):  extract + consolidate → fast response (~15s)
    // Phase 2 (background):   AI analysis via ctx.waitUntil() → best-effort
    // If Phase 2 gets killed, worst case: old recommendations stay. Data is fresh.
    if (path === '/dashboard/trigger-refresh') {
      const trStart = Date.now();
      try {
        const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
        const configManager = createAnalyticsConfigManager(env);
        const siteConfig = await configManager.getSiteConfig('default-site');
        const workflowParams = {
          siteUrl:
            (tenant ? tenant.getSiteUrl?.() : null) || siteConfig.siteUrl || env.SITE_URL || '',
          contacts: siteConfig.contacts || parseContactsFromEnv(env),
        };

        // Phase 1: Extract + consolidate (synchronous, fast)
        const result = await orchestrator.executeWorkflow('refresh-only', workflowParams);

        // Record Phase 1 execution with data proof
        const trProof = extractDataProof(result);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'dashboard',
          workflow: 'refresh-only',
          durationMs: Date.now() - trStart,
          success: !result.extractionError,
          error: result.extractionError || null,
          details: { phase: 'sync', dataProof: trProof },
        });

        // Phase 2: Full enrichment in background (best-effort)
        // Uses already-consolidated data from KV, so no dependency on Phase 1 result object.
        // Runs analysis-only (now includes all enrichment steps) via waitUntil.
        if (ctx && ctx.waitUntil) {
          // Track progress in KV so the client can poll enrichment-status
          const enrichmentKey = 'enrichment-progress';
          const totalSteps = 11; // analysis-only step count
          await env.KV_ANALYTICS.put(
            enrichmentKey,
            JSON.stringify({
              startedAt: new Date().toISOString(),
              complete: false,
              completedSteps: 0,
              totalSteps,
            }),
            { expirationTtl: 300 }
          ); // 5 min TTL

          const bgOrchestrator = createAnalyticsOrchestrator(env, null, tenant);
          const bgStart = Date.now();
          ctx.waitUntil(
            bgOrchestrator
              .executeWorkflow('analysis-only', workflowParams)
              .then(async (r) => {
                logger.info(
                  '[DashboardRefresh] ✓ Background enrichment complete',
                  r.analyze ? 'with recs' : 'no recs'
                );
                const bgProof = extractDataProof(r);
                await env.KV_ANALYTICS.put(
                  enrichmentKey,
                  JSON.stringify({
                    complete: true,
                    completedSteps: totalSteps,
                    totalSteps,
                    finishedAt: new Date().toISOString(),
                    durationMs: Date.now() - bgStart,
                  }),
                  { expirationTtl: 300 }
                );
                await recordPipelineRun(env.KV_ANALYTICS, {
                  source: 'dashboard',
                  workflow: 'analysis-only',
                  durationMs: Date.now() - bgStart,
                  success: true,
                  details: {
                    phase: 'background',
                    hasRecommendations: Boolean(r.analyze),
                    dataProof: bgProof,
                  },
                });
              })
              .catch(async (err) => {
                logger.error(
                  '[DashboardRefresh] Background enrichment failed (non-fatal):',
                  err.message
                );
                await env.KV_ANALYTICS.put(
                  enrichmentKey,
                  JSON.stringify({
                    complete: true,
                    finishedAt: new Date().toISOString(),
                    durationMs: Date.now() - bgStart,
                  }),
                  { expirationTtl: 300 }
                ).catch(() => {});
                await recordPipelineRun(env.KV_ANALYTICS, {
                  source: 'dashboard',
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
              ? 'Refresh completed with errors — using cached data.'
              : 'Data refreshed. AI analysis updating in background — reload in ~30s for updated recommendations.',
            error: result.extractionError || undefined,
            analysisUpdating: true,
            timestamp: new Date().toISOString(),
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[DashboardRefresh] Error:', error);
        await recordPipelineRun(env.KV_ANALYTICS, {
          source: 'dashboard',
          workflow: 'refresh-only',
          durationMs: Date.now() - trStart,
          success: false,
          error: error.message,
        });
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Data refresh failed',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // POST /dashboard/reset — comprehensive data reset
    if (path === '/dashboard/reset') {
      try {
        const body = await request.json().catch(() => ({}));
        const scopes = body.scopes || ['analytics', 'ai', 'content'];
        let deleted = 0;
        const details = {};

        // Helper: paginated KV deletion by prefix
        async function deleteAllByPrefix(kvNamespace, prefix, namespaceName) {
          let count = 0;
          let cursor;
          do {
            const listOpts = { prefix, limit: 1000 };
            if (cursor) {
              listOpts.cursor = cursor;
            }
            const list = await kvNamespace.list(listOpts);
            for (const key of list.keys) {
              await kvNamespace.delete(key.name);
              count++;
            }
            cursor = list.list_complete === false ? list.cursor : null;
          } while (cursor);
          if (count > 0) {
            logger.info(
              `[Reset] Deleted ${count} keys with prefix "${prefix}" from ${namespaceName}`
            );
          }
          return count;
        }

        // Helper: delete specific KV keys
        async function deleteKeys(kvNamespace, keys, namespaceName) {
          let count = 0;
          for (const key of keys) {
            try {
              await kvNamespace.delete(key);
              count++;
            } catch {
              /* key may not exist */
            }
          }
          if (count > 0) {
            logger.info(`[Reset] Deleted ${count} named keys from ${namespaceName}`);
          }
          return count;
        }

        // SCOPE: analytics
        if (scopes.includes('analytics')) {
          const analyticsKeys = [
            'latest-consolidated',
            'previous-consolidated',
            'latest-opportunities',
            'latest-trends',
            'latest-clusters',
            'latest-anomalies',
            'catalog:gsc',
            'catalog:bing',
            'catalog:cloudflare',
            'extraction:last:gsc',
            'extraction:last:bing',
            'extraction:last:cloudflare',
            'backfill:status',
            'backfill:gsc',
            'backfill:bing',
            'backfill:cloudflare',
            'latest-indexing-report',
            'indexing:history',
          ];
          const count = await deleteKeys(env.KV_ANALYTICS, analyticsKeys, 'KV_ANALYTICS');
          deleted += count;
          details.analytics = count;
        }

        // SCOPE: ai
        if (scopes.includes('ai')) {
          const aiKeys = [
            'latest-ai-result',
            'learning-memory',
            'quality-scores',
            'recommendation-quality',
          ];
          const count = await deleteKeys(env.KV_ANALYTICS, aiKeys, 'KV_ANALYTICS');
          deleted += count;
          details.ai = count;
        }

        // SCOPE: content
        if (scopes.includes('content')) {
          const count = await deleteKeys(
            env.KV_ANALYTICS,
            ['latest-content-audit'],
            'KV_ANALYTICS'
          );
          deleted += count;
          details.content = count;
        }

        // SCOPE: history
        if (scopes.includes('history')) {
          let historyCount = 0;
          const prefixes = [
            'recommendations:',
            'analysis:',
            'notification:',
            'consolidated:',
            'execution:',
            'action:',
            'impact:',
            'baseline:',
            'impact-v2:',
          ];
          for (const prefix of prefixes) {
            try {
              historyCount += await deleteAllByPrefix(env.KV_HISTORY, prefix, 'KV_HISTORY');
            } catch {
              /* namespace may not have these */
            }
          }
          deleted += historyCount;
          details.history = historyCount;
        }

        // SCOPE: r2
        if (scopes.includes('r2') && env.R2_ANALYTICS) {
          let r2Count = 0;
          try {
            let cursor;
            do {
              const listOpts = { limit: 1000 };
              if (cursor) {
                listOpts.cursor = cursor;
              }
              const listed = await env.R2_ANALYTICS.list(listOpts);
              for (const obj of listed.objects || []) {
                await env.R2_ANALYTICS.delete(obj.key);
                r2Count++;
              }
              cursor = listed.truncated ? listed.cursor : null;
            } while (cursor);
          } catch (e) {
            logger.warn('[Reset] R2 deletion error:', e.message);
          }
          deleted += r2Count;
          details.r2 = r2Count;
        }

        // SCOPE: notifications (cleared when history is cleared)
        if (scopes.includes('history') && env.KV_NOTIFICATIONS) {
          let notifCount = 0;
          try {
            notifCount = await deleteAllByPrefix(env.KV_NOTIFICATIONS, '', 'KV_NOTIFICATIONS');
          } catch {
            /* */
          }
          deleted += notifCount;
          details.notifications = notifCount;
        }

        logger.info(
          `[Reset] Complete: ${deleted} total items deleted across scopes: ${scopes.join(', ')}`
        );

        return new Response(
          JSON.stringify({
            success: true,
            deleted,
            details,
            scopes,
            message: `Full reset complete. ${deleted} items deleted. Next cron run will repopulate from fresh API data.`,
            timestamp: new Date().toISOString(),
          }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (error) {
        logger.error('[DashboardReset] Error:', error);
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Reset failed',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // ── AI Engine Test Harness (GET) ──────────────────────────────────
    if (path === '/dashboard/test-ai-engine') {
      const { handleAIEngineTest } = await import('../workers/ai-engine-test.mjs');
      return await handleAIEngineTest(request, env);
    }

    // ── AI Engine proxy routes ─────────────────────────────────────────
    if (path.startsWith('/dashboard/ai-')) {
      const { AiEngineClient } = await import('../ai/ai-engine-client.mjs');
      const client = new AiEngineClient(env);

      const jsonResp = (data, status = 200) => _sharedJsonResp(data, status);

      try {
        // POST /dashboard/ai-check — availability + capabilities
        if (path === '/dashboard/ai-check') {
          if (!(await client.isAvailable())) {
            return jsonResp({
              success: true,
              available: false,
              message:
                'AI Engine not configured. Deploy ai-engine worker and set AI_ENGINE service binding or AI_ENGINE_URL.',
            });
          }
          const caps = await client.getCapabilities();
          return jsonResp({
            success: true,
            available: true,
            capabilities: caps.capabilities || [],
            providers: caps.providers || {},
          });
        }

        if (!(await client.isAvailable())) {
          return jsonResp({ success: false, error: 'AI Engine not configured' }, 503);
        }

        const consolidatedData = (await env.KV_ANALYTICS.get('latest-consolidated', 'json')) || {};
        const gsc = consolidatedData.gsc || consolidatedData.gscData || {};

        // POST /dashboard/ai-intent — keyword intent classification
        if (path === '/dashboard/ai-intent') {
          const keywords = (gsc.queries || gsc.keywords || [])
            .slice(0, 100)
            .map((q) => q.query || q.keyword)
            .filter(Boolean);
          if (!keywords.length) {
            return jsonResp(
              { success: false, error: 'No keywords available. Run "Pull Fresh Data" first.' },
              400
            );
          }
          const result = await client.classifyIntents(keywords, { siteUrl: env.SITE_URL || '' });
          return jsonResp({ success: true, ...result });
        }

        // POST /dashboard/ai-anomaly — anomaly diagnosis
        if (path === '/dashboard/ai-anomaly') {
          const anomalies =
            consolidatedData.anomalies || consolidatedData.anomalyResults?.anomalies || [];
          if (!anomalies.length) {
            return jsonResp(
              { success: false, error: 'No anomalies detected. Your metrics look stable!' },
              400
            );
          }
          const result = await client.diagnoseAnomalies(anomalies, consolidatedData);
          return jsonResp({ success: true, ...result });
        }

        // POST /dashboard/ai-cluster — semantic keyword clustering
        if (path === '/dashboard/ai-cluster') {
          const keywords = (gsc.queries || gsc.keywords || [])
            .slice(0, 200)
            .map((q) => ({
              query: q.query || q.keyword,
              clicks: q.clicks || 0,
              impressions: q.impressions || 0,
              ctr: q.ctr || 0,
              position: q.position || 0,
            }))
            .filter((k) => k.query);
          if (keywords.length < 5) {
            return jsonResp(
              { success: false, error: 'Need at least 5 keywords. Run analytics first.' },
              400
            );
          }
          const result = await client.clusterKeywords(keywords);
          return jsonResp({ success: true, ...result });
        }

        // POST /dashboard/ai-chat — conversational AI
        if (path === '/dashboard/ai-chat') {
          const body = await request.json().catch(() => ({}));
          if (!body.message) {
            return jsonResp({ success: false, error: 'Message is required.' }, 400);
          }
          const aiResult = (await env.KV_ANALYTICS.get('latest-ai-result', 'json')) || {};
          const analyticsContext = {
            summary: consolidatedData.summary || {},
            topQueries: (gsc.queries || []).slice(0, 20),
            topPages: (gsc.pages || []).slice(0, 10),
            anomalies:
              consolidatedData.anomalies || consolidatedData.anomalyResults?.anomalies || [],
            recommendations: (aiResult.recommendations || []).slice(0, 10),
          };
          const result = await client.converse(body.message, {
            ...analyticsContext,
            history: body.history || [],
          });
          return jsonResp({ success: true, ...result });
        }

        // POST /dashboard/ai-rewrite — content rewrite suggestions
        if (path === '/dashboard/ai-rewrite') {
          const audit = await env.KV_ANALYTICS.get('latest-content-audit', 'json');
          const pages = (audit?.pages || []).slice(0, 10).map((p) => ({
            url: p.url,
            title: p.title || p.seo?.title || '',
            description: p.description || p.seo?.metaDescription || '',
            h1: p.h1 || p.seo?.h1 || '',
            targetKeywords: (gsc.queries || [])
              .filter((q) => (q.page || q.url) === p.url)
              .slice(0, 5)
              .map((q) => q.query || q.keyword),
          }));
          if (!pages.length) {
            return jsonResp(
              { success: false, error: 'No content audit data. Click "Scan My Pages" first.' },
              400
            );
          }
          const result = await client.rewriteContent(pages, { siteUrl: env.SITE_URL || '' });
          return jsonResp({ success: true, ...result });
        }

        // POST /dashboard/ai-refine — recommendation refinement
        if (path === '/dashboard/ai-refine') {
          const aiResult = (await env.KV_ANALYTICS.get('latest-ai-result', 'json')) || {};
          const recs = (aiResult.recommendations || []).slice(0, 10).map((r) => ({
            title: r.title || r.recommendation,
            description: r.description || r.why || '',
            category: r.category || '',
            priority: r.priority || r.severity || 'medium',
            actions: r.actions || r.steps || [],
          }));
          if (!recs.length) {
            return jsonResp(
              { success: false, error: 'No recommendations to refine. Run analytics first.' },
              400
            );
          }
          const result = await client.refineRecommendations(recs, {
            summary: consolidatedData.summary || {},
          });
          return jsonResp({ success: true, ...result });
        }

        // POST /dashboard/ai-forecast — smart forecasting
        if (path === '/dashboard/ai-forecast') {
          const trends = consolidatedData.trends || consolidatedData.trendData || {};
          let timeSeries = (trends.dailyData || trends.timeSeries || []).map((d) => ({
            date: d.date,
            impressions: d.impressions || 0,
            clicks: d.clicks || 0,
            ctr: d.ctr || 0,
            position: d.position || 0,
          }));

          // Fallback: build time-series from GSC dailyTotals if trends is empty
          if (timeSeries.length < 7) {
            const gsc = consolidatedData.gsc || consolidatedData.gscData || {};
            const dailyTotals = gsc.dailyTotals || [];
            if (dailyTotals.length >= 7) {
              timeSeries = dailyTotals.map((d) => ({
                date: d.date,
                impressions: d.impressions || 0,
                clicks: d.clicks || 0,
                ctr: d.ctr || 0,
                position: d.position || 0,
              }));
            }
          }

          if (timeSeries.length < 7) {
            return jsonResp(
              { success: false, error: 'Need 7+ days of data for forecasting.' },
              400
            );
          }
          const result = await client.generateForecast(timeSeries, {
            forecastDays: 14,
            siteUrl: env.SITE_URL || '',
          });
          return jsonResp({ success: true, ...result });
        }
      } catch (error) {
        logger.error('[AI-Engine] Error on ' + path + ':', error);
        return jsonResp({ success: false, error: 'AI engine request failed' }, 500);
      }
    }

    // ── Action Contract routes ─────────────────────────────────────────────
    const _jsonResp = (data, status = 200) => _sharedJsonResp(data, status);
    const contractScope = _deriveContractScope(request, url);

    // POST /dashboard/actions/contract/evaluate/:id — Manually trigger evaluation
    // IMPORTANT: check this before generic /contract/:id to avoid route shadowing.
    if (request.method === 'POST' && path.startsWith(ACTION_ROUTES.CONTRACT_EVAL)) {
      const actionId = decodeURIComponent(path.split(ACTION_ROUTES.CONTRACT_EVAL)[1]);
      if (!actionId) {
        return _jsonResp({ error: 'Missing action ID' }, 400);
      }
      try {
        const body = await request.json();
        const { currentMetrics } = body;
        if (!currentMetrics) {
          return _jsonResp({ error: 'Missing currentMetrics in request body' }, 400);
        }
        const contractEngine = createActionContractEngine(env);
        const outcome = await contractEngine.evaluateContract(
          actionId,
          currentMetrics,
          contractScope
        );
        if (!outcome) {
          return _jsonResp({ error: 'Contract not found or already evaluated' }, 404);
        }
        return _jsonResp({ success: true, outcome });
      } catch (error) {
        logger.error('[Contract] Evaluate error:', error);
        return _jsonResp({ error: 'Failed to evaluate contract' }, 500);
      }
    }

    // POST /dashboard/actions/contract/:id — Attach a contract to an action
    if (request.method === 'POST' && path.startsWith(ACTION_ROUTES.CONTRACT)) {
      const actionId = decodeURIComponent(path.split(ACTION_ROUTES.CONTRACT)[1]);
      if (!actionId) {
        return _jsonResp({ error: 'Missing action ID' }, 400);
      }
      try {
        const body = await request.json();
        const validation = _validateContractPayload(body);
        if (!validation.ok) {
          return _jsonResp({ error: validation.error }, 400);
        }
        const contractEngine = createActionContractEngine(env);
        const contract = await contractEngine.createContract(
          actionId,
          validation.payload,
          contractScope
        );
        return _jsonResp({ success: true, contract });
      } catch (error) {
        logger.error('[Contract] Create error:', error);
        return _jsonResp({ error: 'Failed to create contract' }, 500);
      }
    }

    // GET /dashboard/actions/contract/:id — Get contract status + outcome
    if (request.method === 'GET' && path.startsWith(ACTION_ROUTES.CONTRACT)) {
      const actionId = decodeURIComponent(path.split(ACTION_ROUTES.CONTRACT)[1]);
      if (!actionId) {
        return _jsonResp({ error: 'Missing action ID' }, 400);
      }
      try {
        const contractEngine = createActionContractEngine(env);
        const contract = await contractEngine.getContract(actionId, contractScope);
        if (!contract) {
          return _jsonResp({ contract: null });
        }
        return _jsonResp({ contract });
      } catch (error) {
        logger.error('[Contract] Get error:', error);
        return _jsonResp({ error: 'Failed to get contract' }, 500);
      }
    }

    // GET /dashboard/actions/contracts — List all contracts with outcomes
    if (request.method === 'GET' && path === ACTION_ROUTES.CONTRACTS) {
      try {
        const contractEngine = createActionContractEngine(env);
        const statusFilter = url.searchParams.get('status') || null;
        const [contracts, outcomeScores] = await Promise.all([
          contractEngine.getAllContracts(statusFilter, contractScope),
          contractEngine.getOutcomeScores(contractScope),
        ]);
        return _jsonResp({ contracts, outcomeScores });
      } catch (error) {
        logger.error('[Contract] List error:', error);
        return _jsonResp({ error: 'Failed to list contracts' }, 500);
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error('[DashboardActions] Error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

/** Server-side week key (Monday-anchored, UTC-based for consistency in CF Workers) */
function _getWeekKeyServer() {
  const now = new Date();
  const dayOfWeek = now.getUTCDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now.getTime() + mondayOffset * TTL_MS.ONE_DAY);
  return 'wm-week-' + monday.toISOString().split('T')[0];
}
