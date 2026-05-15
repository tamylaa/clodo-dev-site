/**
 * User Outbound API Handlers
 *
 * GET  /my/outbound/summary  — Funnel counts + activation status for the tenant
 * POST /my/outbound/activate — Activate (or resume) outbound for the tenant
 * POST /my/outbound/pause    — Pause all outbound sends (pipeline preserved)
 *
 * All routes require an authenticated session. site_id is derived from the
 * session email — tenants cannot scope to another site_id.
 *
 * @module api/user-outbound-handler
 */

import { getSessionUser } from '../workers/session.mjs';
import { serveAuthGatePage } from '../render/shared/auth-gate-entry.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { checkRateLimit } from '../workers/middleware.mjs';
import {
    getOutboundSummary,
    activateOutbound,
    pauseOutbound,
    setDiscoveryMode,
    setRequireApproval,
    getPendingApprovals,
    approveQueuedProspect,
    overrideQueuedProspect,
    rejectQueuedProspect,
    escalateQueuedProspect,
    setQueuedProspectContext,
    editQueuedProspectDetails,
    recordGlobalOverrideDecision,
    recordGlobalEscalationRequest,
    recordGlobalIrrelevantMark,
    saveGlobalOutboundContext,
    saveGlobalOutboundEditDetails,
    markApprovalEmitted,
} from '../outbound/outbound-funnel-query.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-outbound' });

const OUTBOUND_V2_CONFIG_PREFIX = 'outbound:v2:config:';
const OUTBOUND_CONTROL_CONTEXT_MAX = 500;
const OUTBOUND_CONTROL_RATE_LIMIT_MAX = 100;
const OUTBOUND_CONTROL_RATE_LIMIT_WINDOW_SECONDS = 3600;
const FREE_DATA_ACQUIRE_BATCH = 500;
const FREE_DATA_HIGH_INTENT_SCORE = 75;
const FREE_DATA_CURRENTNESS_WINDOW_DAYS = 30;

function _ratioPercent(numerator, denominator) {
    const safeDenominator = Number(denominator || 0);
    if (!Number.isFinite(safeDenominator) || safeDenominator <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((Number(numerator || 0) / safeDenominator) * 100)));
}

async function _buildFreeDataMetrics(db, siteId) {
    const [poolRow, tenantRow] = await Promise.all([
        db.prepare(
            `SELECT
                COUNT(*) AS pool_total,
                SUM(CASE WHEN id NOT IN (SELECT prospect_id FROM lead_claims WHERE site_id = ?) THEN 1 ELSE 0 END) AS pool_available
             FROM lead_sources
             WHERE status = 'qualified'
               AND site_id IS NULL
               AND contact_email IS NOT NULL`
        ).bind(siteId).first(),
        db.prepare(
            `SELECT
                COUNT(*) AS total_claimed,
                SUM(CASE WHEN ls.score >= ? THEN 1 ELSE 0 END) AS high_intent,
                SUM(CASE WHEN ls.contact_email IS NOT NULL THEN 1 ELSE 0 END) AS reachable,
                SUM(CASE WHEN julianday(lc.claimed_at) >= julianday('now') - ? THEN 1 ELSE 0 END) AS current_30d,
                                SUM(CASE WHEN lc.status IN ('engaged', 'converted') THEN 1 ELSE 0 END) AS engaged,
                                SUM(CASE WHEN lc.status = 'converted' THEN 1 ELSE 0 END) AS converted
             FROM lead_claims lc
             JOIN lead_sources ls ON ls.id = lc.prospect_id
             WHERE lc.site_id = ?
               AND lc.status != 'rejected'`
        ).bind(FREE_DATA_HIGH_INTENT_SCORE, FREE_DATA_CURRENTNESS_WINDOW_DAYS, siteId).first(),
    ]);

    const poolTotal = Number(poolRow?.pool_total || 0);
    const poolAvailable = Number(poolRow?.pool_available || 0);
    const totalClaimed = Number(tenantRow?.total_claimed || 0);
    const highIntent = Number(tenantRow?.high_intent || 0);
    const reachable = Number(tenantRow?.reachable || 0);
    const current30d = Number(tenantRow?.current_30d || 0);
    const engaged = Number(tenantRow?.engaged || 0);
    const converted = Number(tenantRow?.converted || 0);
    const totalUniverse = Math.max(1, totalClaimed + poolAvailable);

    return {
        pool: {
            total: poolTotal,
            available: poolAvailable,
            next_batch: Math.min(FREE_DATA_ACQUIRE_BATCH, poolAvailable),
        },
        tenant: {
            total: totalClaimed,
            high_intent: highIntent,
            reachable,
            current_30d: current30d,
            engaged,
            converted,
            quality: {
                intent: _ratioPercent(highIntent, totalClaimed),
                accuracy: _ratioPercent(reachable, totalClaimed),
                currentness: _ratioPercent(current30d, totalClaimed),
                reach: _ratioPercent(totalClaimed, totalUniverse),
            },
        },
    };
}

function _sanitizeOutboundCadence(value) {
    const n = Number.parseInt(value, 10);
    if (n === 10 || n === 25 || n === 50 || n === 100) return n;
    return 25;
}

function _sanitizeOutboundPrompt(value) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, 500);
}

async function _getOutboundV2Config(env, siteId) {
    const fallback = { cadence: 25, pool_prompt: '' };
    if (!env?.KV_ANALYTICS) return fallback;
    try {
        const raw = await env.KV_ANALYTICS.get(`${OUTBOUND_V2_CONFIG_PREFIX}${siteId}`, 'json');
        return {
            cadence: _sanitizeOutboundCadence(raw?.cadence),
            pool_prompt: _sanitizeOutboundPrompt(raw?.pool_prompt),
        };
    } catch {
        return fallback;
    }
}

async function _setOutboundV2Config(env, siteId, patch = {}) {
    if (!env?.KV_ANALYTICS) return;
    const current = await _getOutboundV2Config(env, siteId);
    const next = {
        cadence: patch.cadence != null ? _sanitizeOutboundCadence(patch.cadence) : current.cadence,
        pool_prompt: patch.pool_prompt != null ? _sanitizeOutboundPrompt(patch.pool_prompt) : current.pool_prompt,
        updated_at: new Date().toISOString(),
    };
    await env.KV_ANALYTICS.put(`${OUTBOUND_V2_CONFIG_PREFIX}${siteId}`, JSON.stringify(next));
}

async function _recordOutboundControlEvent(db, siteId, control, payload = {}) {
    try {
        await db.prepare(
            `INSERT INTO outbound_control_events
             (site_id, control, status, detail, context_text, queue_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`
        )
            .bind(
                siteId,
                String(control || '').slice(0, 40),
                String(payload.status || 'triggered').slice(0, 24),
                String(payload.detail || '').slice(0, 220),
                String(payload.contextText || '').slice(0, OUTBOUND_CONTROL_CONTEXT_MAX),
                Number.isInteger(payload.queueId) ? payload.queueId : null,
            )
            .run();
    } catch (err) {
        // Rollout safety: controls must remain functional even before migration 0026 lands.
        logger.warn('[UserOutbound] outbound_control_events write skipped', {
            siteId,
            control,
            error: String(err),
        });
    }
}

function _extractQueueId(body) {
    if (!body || body.queue_id == null) return null;
    const n = Number.parseInt(body.queue_id, 10);
    return Number.isInteger(n) && n > 0 ? n : null;
}

function _sanitizeUsageWindowDays(value) {
    const n = Number.parseInt(value, 10);
    if (!Number.isInteger(n)) return 7;
    if (n < 1) return 1;
    if (n > 90) return 90;
    return n;
}

async function _getOutboundControlUsageRollup(db, siteId, days) {
    const rowsResult = await db.prepare(
        `SELECT control, status, COUNT(*) AS event_count, MAX(created_at) AS last_at
         FROM outbound_control_events
         WHERE site_id = ?
           AND created_at >= datetime('now', ?)
         GROUP BY control, status
         ORDER BY event_count DESC, control ASC, status ASC`
    ).bind(siteId, `-${days} days`).all();

    const rows = Array.isArray(rowsResult?.results) ? rowsResult.results : [];
    const controls = Object.create(null);
    let totalEvents = 0;

    for (const row of rows) {
        const control = String(row?.control || 'unknown');
        const status = String(row?.status || 'triggered');
        const count = Number.parseInt(row?.event_count ?? row?.count ?? 0, 10) || 0;
        const lastAt = row?.last_at || null;
        if (!controls[control]) {
            controls[control] = {
                control,
                total: 0,
                statuses: Object.create(null),
                last_at: null,
            };
        }
        controls[control].total += count;
        controls[control].statuses[status] = (controls[control].statuses[status] || 0) + count;
        if (lastAt && (!controls[control].last_at || String(lastAt) > String(controls[control].last_at))) {
            controls[control].last_at = lastAt;
        }
        totalEvents += count;
    }

    const byControl = Object.values(controls).sort((a, b) => b.total - a.total || a.control.localeCompare(b.control));
    return {
        window_days: days,
        total_events: totalEvents,
        by_control: byControl,
    };
}

function _formatControlName(value) {
    return String(value || 'unknown').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

async function _enforceOutboundControlRateLimit(env, siteId) {
    const rl = await checkRateLimit(
        env,
        `outbound-control:${siteId}`,
        OUTBOUND_CONTROL_RATE_LIMIT_MAX,
        OUTBOUND_CONTROL_RATE_LIMIT_WINDOW_SECONDS
    );
    if (rl?.allowed !== false) {
        return null;
    }

    return new Response(JSON.stringify({
        ok: false,
        error: 'Too many control operations. Please retry later.',
        code: 'RATE_LIMITED',
        retry_after: Number(rl.retryAfter || OUTBOUND_CONTROL_RATE_LIMIT_WINDOW_SECONDS),
    }), {
        status: 429,
        headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(rl.retryAfter || OUTBOUND_CONTROL_RATE_LIMIT_WINDOW_SECONDS),
        },
    });
}

// ── GET /my/outbound/summary ───────────────────────────────────────────

export async function handleGetOutboundSummary(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const [summary, v2Config] = await Promise.all([
            getOutboundSummary(env.DB, siteId),
            _getOutboundV2Config(env, siteId),
        ]);
        const mergedSummary = { ...summary, ...v2Config };
        return new Response(JSON.stringify({ ok: true, data: mergedSummary }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    } catch (err) {
        logger.error('[UserOutbound] summary error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    }
}

// ── GET /my/outbound/control-usage ────────────────────────────────────
// Query (optional): ?days=7 (1..90)

export async function handleGetOutboundControlUsage(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const url = new URL(request.url);
        const days = _sanitizeUsageWindowDays(url.searchParams.get('days'));

        const rollup = await _getOutboundControlUsageRollup(env.DB, siteId, days);

        return new Response(JSON.stringify({
            ok: true,
            ...rollup,
        }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    } catch (err) {
        logger.error('[UserOutbound] control usage error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── GET /my/outbound/reports/weekly ────────────────────────────────
// Human-readable weekly report for control usage and steering quality.

export async function handleGetOutboundWeeklyReportPage(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return serveAuthGatePage(request, env, 'Journey Weekly Report');
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response('Database unavailable', { status: 503 });
        }

        const rollup = await _getOutboundControlUsageRollup(env.DB, siteId, 7);
        const findTotal = (control) => {
            const row = rollup.by_control.find((r) => r.control === control);
            return row ? row.total : 0;
        };
        const totalEvents = rollup.total_events || 0;
        const overrideRate = totalEvents > 0 ? (findTotal('override') / totalEvents) * 100 : 0;
        const irrelevantRate = totalEvents > 0 ? (findTotal('mark_irrelevant') / totalEvents) * 100 : 0;

        const rows = rollup.by_control.map((row) => {
            const statuses = Object.entries(row.statuses || {})
                .map(([key, value]) => `${_formatControlName(key)}: ${value}`)
                .join(' | ');
            return `<tr><td>${_formatControlName(row.control)}</td><td>${row.total}</td><td>${statuses || '-'}</td><td>${row.last_at || '-'}</td></tr>`;
        }).join('');

        const html = `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Journey Weekly Report</title>
    <style>
        body { font-family: Segoe UI, Arial, sans-serif; margin: 24px; color: #0f172a; }
        h1 { margin: 0 0 12px; }
        .meta { color: #475569; margin-bottom: 20px; }
        .cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
        .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
        .label { color: #64748b; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
        .value { font-size: 24px; font-weight: 700; margin-top: 4px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { text-align: left; border-bottom: 1px solid #e2e8f0; padding: 8px 6px; font-size: 14px; }
        th { color: #334155; }
        @media (max-width: 760px) { .cards { grid-template-columns: 1fr; } }
    </style>
</head>
<body>
    <h1>Journey Weekly Report</h1>
    <div class="meta">Window: last 7 days | Site: ${siteId}</div>
    <div class="cards">
        <div class="card"><div class="label">Journey Control Events</div><div class="value">${totalEvents}</div></div>
        <div class="card"><div class="label">Override Rate</div><div class="value">${overrideRate.toFixed(1)}%</div></div>
        <div class="card"><div class="label">Irrelevant Deflection Rate</div><div class="value">${irrelevantRate.toFixed(1)}%</div></div>
    </div>
    <table>
        <thead><tr><th>Journey Control</th><th>Total</th><th>Status Mix</th><th>Last Seen</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4">No journey control events in this window.</td></tr>'}</tbody>
    </table>
</body>
</html>`;

        return new Response(html, {
            headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'private, no-cache',
            },
        });
    } catch (err) {
        logger.error('[UserOutbound] weekly report error:', err);
        return new Response('Internal error', { status: 500 });
    }
}

// ── POST /my/outbound/activate ─────────────────────────────────────────

export async function handleActivateOutbound(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let discoveryMode = 'default';
        let cadence = 25;
        let poolPrompt = '';
        try {
            const body = await request.json();
            if (body?.discovery_mode === 'global_pool' || body?.discovery_mode === 'custom') {
                discoveryMode = body.discovery_mode;
            }
            cadence = _sanitizeOutboundCadence(body?.cadence);
            poolPrompt = _sanitizeOutboundPrompt(body?.pool_prompt);
        } catch {
            // body is optional — default mode applies
        }

        await activateOutbound(env.DB, siteId, discoveryMode);
        await _setOutboundV2Config(env, siteId, { cadence, pool_prompt: poolPrompt });
        logger.info('[UserOutbound] activated', { siteId, discoveryMode, cadence });

        return new Response(JSON.stringify({ ok: true, status: 'active', discovery_mode: discoveryMode, cadence, pool_prompt: poolPrompt }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] activate error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/pause ────────────────────────────────────────────

export async function handlePauseOutbound(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        await pauseOutbound(env.DB, siteId);
        logger.info('[UserOutbound] paused', { siteId });

        return new Response(JSON.stringify({ ok: true, status: 'paused' }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] pause error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/acquire-free-data ───────────────────────────────

export async function handleAcquireFreeData(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const rateLimited = await _enforceOutboundControlRateLimit(env, siteId);
        if (rateLimited) {
            return rateLimited;
        }

        const insertResult = await env.DB.prepare(
            `INSERT OR IGNORE INTO lead_claims (prospect_id, site_id, status, claimed_at)
             SELECT ls.id, ?, 'reserved', strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
             FROM lead_sources ls
             LEFT JOIN lead_claims lc
               ON lc.prospect_id = ls.id
              AND lc.site_id = ?
             WHERE ls.status = 'qualified'
               AND ls.site_id IS NULL
               AND ls.contact_email IS NOT NULL
               AND lc.id IS NULL
             ORDER BY ls.score DESC, ls.id ASC
             LIMIT ?`
        ).bind(siteId, siteId, FREE_DATA_ACQUIRE_BATCH).run();

        const acquired = Number(insertResult?.meta?.changes || 0);
        const [metrics, summary] = await Promise.all([
            _buildFreeDataMetrics(env.DB, siteId),
            getOutboundSummary(env.DB, siteId),
        ]);

        await _recordOutboundControlEvent(env.DB, siteId, 'acquire_free_data', {
            status: acquired > 0 ? 'applied' : 'empty',
            detail: `acquired=${acquired}`,
        });

        return new Response(JSON.stringify({
            ok: true,
            acquired,
            batch_size: FREE_DATA_ACQUIRE_BATCH,
            metrics,
            summary,
        }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    } catch (err) {
        logger.error('[UserOutbound] acquire free data error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── GET /my/outbound ───────────────────────────────────────────────────
// Render the dedicated V2 outbound workspace page (HTML)

export async function handleGetOutboundPage(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return serveAuthGatePage(request, env, 'Outbound Workspace');
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response('Database unavailable', { status: 503 });
        }

        const url = new URL(request.url);
        const siteParam = url.searchParams.get('site') ?? '';
        const [summary, v2Config] = await Promise.all([
            getOutboundSummary(env.DB, siteId),
            _getOutboundV2Config(env, siteId),
        ]);
        const mergedSummary = { ...summary, ...v2Config };

        const { renderOutboundWorkspacePage } = await import('../render/outbound/outbound-workspace-entry.mjs');
        const workerUrl = new URL(request.url).origin;
        const html = renderOutboundWorkspacePage({ summary: mergedSummary, workerUrl, siteParam });

        return new Response(html, {
            headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'private, no-cache',
            },
        });
    } catch (err) {
        logger.error('[UserOutbound] outbound page error:', err);
        return new Response('Internal error', { status: 500 });
    }
}

// ── POST /my/outbound/settings ─────────────────────────────────────────
// Body (partial): { require_approval?: boolean, discovery_mode?: string, cadence?: number, pool_prompt?: string }

export async function handleOutboundSettings(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let body;
        try { body = await request.json(); } catch { body = {}; }

        const hasApproval = typeof body?.require_approval === 'boolean';
        const hasDiscoveryMode =
            body?.discovery_mode === 'default' ||
            body?.discovery_mode === 'global_pool' ||
            body?.discovery_mode === 'custom';
        const hasCadence = body?.cadence != null;
        const hasPoolPrompt = body?.pool_prompt != null;

        if (!hasApproval && !hasDiscoveryMode && !hasCadence && !hasPoolPrompt) {
            return new Response(JSON.stringify({ ok: false, error: 'at least one outbound setting field is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (hasApproval) {
            await setRequireApproval(env.DB, siteId, body.require_approval);
        }
        if (hasDiscoveryMode) {
            await setDiscoveryMode(env.DB, siteId, body.discovery_mode);
        }
        if (hasCadence || hasPoolPrompt) {
            await _setOutboundV2Config(env, siteId, {
                cadence: hasCadence ? body.cadence : undefined,
                pool_prompt: hasPoolPrompt ? body.pool_prompt : undefined,
            });
        }
        logger.info('[UserOutbound] settings updated', {
            siteId,
            require_approval: hasApproval ? body.require_approval : undefined,
            discovery_mode: hasDiscoveryMode ? body.discovery_mode : undefined,
            cadence: hasCadence ? _sanitizeOutboundCadence(body.cadence) : undefined,
            pool_prompt: hasPoolPrompt ? _sanitizeOutboundPrompt(body.pool_prompt) : undefined,
        });

        return new Response(JSON.stringify({
            ok: true,
            require_approval: hasApproval ? body.require_approval : undefined,
            discovery_mode: hasDiscoveryMode ? body.discovery_mode : undefined,
            cadence: hasCadence ? _sanitizeOutboundCadence(body.cadence) : undefined,
            pool_prompt: hasPoolPrompt ? _sanitizeOutboundPrompt(body.pool_prompt) : undefined,
        }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] settings error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── GET /my/outbound/pending ───────────────────────────────────────────
// ?limit=25&offset=0

export async function handleGetPendingApprovals(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const url = new URL(request.url);
        const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '25', 10), 100);
        const offset = Math.max(parseInt(url.searchParams.get('offset') ?? '0', 10), 0);

        const result = await getPendingApprovals(env.DB, siteId, { limit, offset });
        return new Response(JSON.stringify({ ok: true, ...result }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    } catch (err) {
        logger.error('[UserOutbound] pending error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/approve ──────────────────────────────────────────
// Body: { id: number }  or  { ids: number[] }  for batch

export async function handleApproveProspect(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let body;
        try { body = await request.json(); } catch { body = {}; }

        // Accept single id or batch ids[]
        const ids = body?.ids ?? (body?.id != null ? [body.id] : []);
        if (!ids.length) {
            return new Response(JSON.stringify({ ok: false, error: 'id or ids required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const emitted = [];
        for (const queueId of ids) {
            const row = await approveQueuedProspect(env.DB, queueId, siteId);
            if (!row) continue;

            // Emit to marketing pipeline via service binding if available
            if (env.MARKETING?.fetch) {
                try {
                    await env.MARKETING.fetch(new Request('https://visibility-marketing/outbound/emit', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ event: 'OUTBOUND_PROSPECT_ENRICHED', prospect: row }),
                    }));
                    await markApprovalEmitted(env.DB, row.id);
                } catch (emitErr) {
                    logger.warn('[UserOutbound] approve emit failed', { queueId, error: String(emitErr) });
                }
            }
            emitted.push(row.id);
        }

        logger.info('[UserOutbound] approved', { siteId, count: emitted.length });
        return new Response(JSON.stringify({ ok: true, approved: emitted.length }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] approve error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/reject ───────────────────────────────────────────
// Body: { id: number }

export async function handleRejectProspect(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let body;
        try { body = await request.json(); } catch { body = {}; }

        // Accept single id or batch ids[]
        const ids = body?.ids ?? (body?.id != null ? [body.id] : []);
        if (!ids.length) {
            return new Response(JSON.stringify({ ok: false, error: 'id or ids required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const rejected = [];
        for (const queueId of ids) {
            await rejectQueuedProspect(env.DB, queueId, siteId);
            rejected.push(queueId);
        }

        logger.info('[UserOutbound] rejected', { siteId, count: rejected.length });
        return new Response(JSON.stringify({ ok: true, rejected: rejected.length }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] reject error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── GET /my/outbound/record/:id ────────────────────────────────────────
// Fetch full prospect detail for inspector panel

export async function handleGetProspectDetail(request, env, tenant, prospectId) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (!prospectId) {
            return new Response(JSON.stringify({ ok: false, error: 'prospect id required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const prospect = await env.DB.prepare(
            `SELECT id, email, company_name, title, company_size, industry, icp_score, source, discovered_at
                 FROM outbound_approval_queue
                 WHERE id = ? AND site_id = ? AND status = 'pending'`
        ).bind(prospectId, siteId).first();

        if (!prospect) {
            return new Response(JSON.stringify({ ok: false, error: 'not found' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        return new Response(JSON.stringify({ ok: true, data: prospect }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    } catch (err) {
        logger.error('[UserOutbound] detail error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── GET /my/outbound/pending ───────────────────────────────────────────
// Render pending approvals page (HTML)

export async function handleGetPendingPage(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return serveAuthGatePage(request, env, 'Outbound Approvals');
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response('Database unavailable', { status: 503 });
        }

        const url = new URL(request.url);
        const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '25', 10), 100);
        const offset = Math.max(parseInt(url.searchParams.get('offset') ?? '0', 10), 0);
        const siteParam = url.searchParams.get('site') ?? '';

        const result = await getPendingApprovals(env.DB, siteId, { limit, offset });

        // Import and call the render function
        const { renderPendingApprovalsPage } = await import('../render/outbound/pending-approvals-entry.mjs');

        const workerUrl = new URL(request.url).origin;
        const html = renderPendingApprovalsPage({
            workerUrl,
            siteParam,
            records: result.data ?? [],
            total: result.total ?? 0,
            limit,
            offset,
        });

        return new Response(html, {
            headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'private, no-cache',
            },
        });
    } catch (err) {
        logger.error('[UserOutbound] pending page error:', err);
        return new Response('Internal error', { status: 500 });
    }
}

// ── POST /my/outbound/override ─────────────────────────────────────────
// Body (optional): { queue_id?: number, reason?: string }

export async function handleOverrideDecision(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const limited = await _enforceOutboundControlRateLimit(env, siteId);
        if (limited) return limited;

        let body;
        try { body = await request.json(); } catch { body = {}; }
        const queueId = _extractQueueId(body);
        const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 220) : '';

        let approvedId = null;
        let mutated = false;
        if (queueId != null) {
            const row = await overrideQueuedProspect(env.DB, queueId, siteId, {
                reason: reason || 'manual_override',
                actorEmail: sessionUser?.email || '',
            });
            if (row?.id != null) {
                approvedId = row.id;
                mutated = true;
            }
            if (row && env.MARKETING?.fetch) {
                try {
                    await env.MARKETING.fetch(new Request('https://visibility-marketing/outbound/emit', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ event: 'OUTBOUND_PROSPECT_ENRICHED', prospect: row }),
                    }));
                    await markApprovalEmitted(env.DB, row.id);
                } catch (emitErr) {
                    logger.warn('[UserOutbound] override emit failed', { queueId, error: String(emitErr) });
                }
            }
        } else {
            mutated = await recordGlobalOverrideDecision(env.DB, siteId, {
                reason: reason || 'manual_override',
                actorEmail: sessionUser?.email || '',
            });
        }

        await _recordOutboundControlEvent(env.DB, siteId, 'override', {
            status: mutated ? 'applied' : 'triggered',
            detail: reason || 'override_triggered',
            queueId,
        });

        return new Response(JSON.stringify({ ok: true, queue_id: queueId, approved_id: approvedId, mutated }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] override error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/context ──────────────────────────────────────────
// Body: { context: string }

export async function handleAddOutboundContext(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const limited = await _enforceOutboundControlRateLimit(env, siteId);
        if (limited) return limited;

        let body;
        try { body = await request.json(); } catch { body = {}; }
        const queueId = _extractQueueId(body);
        const contextText = typeof body?.context === 'string' ? body.context.trim().slice(0, OUTBOUND_CONTROL_CONTEXT_MAX) : '';

        if (!contextText) {
            return new Response(JSON.stringify({ ok: false, error: 'context is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let mutated = false;
        if (queueId != null) {
            mutated = await setQueuedProspectContext(env.DB, queueId, siteId, {
                contextText,
                actorEmail: sessionUser?.email || '',
            });
        } else {
            mutated = await saveGlobalOutboundContext(env.DB, siteId, {
                contextText,
                actorEmail: sessionUser?.email || '',
            });
        }

        await _recordOutboundControlEvent(env.DB, siteId, 'add_context', {
            status: mutated ? 'applied' : 'saved',
            detail: 'human_context_saved',
            contextText,
            queueId,
        });

        return new Response(JSON.stringify({ ok: true, context_saved: true, queue_id: queueId, mutated }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] context error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/mark-irrelevant ──────────────────────────────────
// Body (optional): { queue_id?: number, reason?: string }

export async function handleMarkOutboundIrrelevant(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const limited = await _enforceOutboundControlRateLimit(env, siteId);
        if (limited) return limited;

        let body;
        try { body = await request.json(); } catch { body = {}; }
        const queueId = _extractQueueId(body);
        const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 220) : '';

        const rejected = queueId != null
            ? await rejectQueuedProspect(env.DB, queueId, siteId)
            : await recordGlobalIrrelevantMark(env.DB, siteId, {
                reason: reason || 'marked_irrelevant',
                actorEmail: sessionUser?.email || '',
            });

        await _recordOutboundControlEvent(env.DB, siteId, 'mark_irrelevant', {
            status: rejected ? 'applied' : 'triggered',
            detail: reason || 'marked_irrelevant',
            queueId,
        });

        return new Response(JSON.stringify({ ok: true, queue_id: queueId, rejected }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] mark irrelevant error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/escalate ──────────────────────────────────────────
// Body (optional): { queue_id?: number, reason?: string }

export async function handleEscalateOutboundReview(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const limited = await _enforceOutboundControlRateLimit(env, siteId);
        if (limited) return limited;

        let body;
        try { body = await request.json(); } catch { body = {}; }
        const queueId = _extractQueueId(body);
        const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 220) : '';

        const escalated = queueId != null
            ? await escalateQueuedProspect(env.DB, queueId, siteId, {
                reason: reason || 'escalate_review_requested',
                actorEmail: sessionUser?.email || '',
            })
            : await recordGlobalEscalationRequest(env.DB, siteId, {
                reason: reason || 'escalate_review_requested',
                actorEmail: sessionUser?.email || '',
            });

        await _recordOutboundControlEvent(env.DB, siteId, 'escalate', {
            status: escalated ? 'applied' : 'triggered',
            detail: reason || 'escalate_review_requested',
            queueId,
        });

        return new Response(JSON.stringify({ ok: true, queue_id: queueId, escalated }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] escalate error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// ── POST /my/outbound/edit-details ──────────────────────────────────────
// Body (optional): { subject?: string, delay_hours?: number, notes?: string }

export async function handleEditOutboundDetails(request, env, tenant) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser) {
            return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const siteId = tenant?.siteId || env.SITE_ID || 'default';
        if (!env.DB) {
            return new Response(JSON.stringify({ ok: false, error: 'Database unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const limited = await _enforceOutboundControlRateLimit(env, siteId);
        if (limited) return limited;

        let body;
        try { body = await request.json(); } catch { body = {}; }
        const queueId = _extractQueueId(body);
        const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 140) : '';
        const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 260) : '';
        const delayRaw = Number.parseInt(body?.delay_hours, 10);
        const delayHours = Number.isInteger(delayRaw) && delayRaw >= 0 && delayRaw <= 168 ? delayRaw : null;

        const contextBits = [];
        if (subject) contextBits.push(`subject=${subject}`);
        if (delayHours != null) contextBits.push(`delay_hours=${delayHours}`);
        if (notes) contextBits.push(`notes=${notes}`);

        const mutated = queueId != null
            ? await editQueuedProspectDetails(env.DB, queueId, siteId, {
                subject,
                delayHours,
                notes,
                actorEmail: sessionUser?.email || '',
            })
            : await saveGlobalOutboundEditDetails(env.DB, siteId, {
                subject,
                delayHours,
                notes,
                actorEmail: sessionUser?.email || '',
            });

        await _recordOutboundControlEvent(env.DB, siteId, 'edit', {
            status: mutated ? 'applied' : 'saved',
            detail: 'edit_details_requested',
            contextText: contextBits.join(' | '),
            queueId,
        });

        return new Response(JSON.stringify({ ok: true, saved: true, queue_id: queueId, mutated }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        logger.error('[UserOutbound] edit details error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}
