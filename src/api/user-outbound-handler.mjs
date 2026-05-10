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
import {
    getOutboundSummary,
    activateOutbound,
    pauseOutbound,
    setRequireApproval,
    getPendingApprovals,
    approveQueuedProspect,
    rejectQueuedProspect,
    markApprovalEmitted,
} from '../outbound/outbound-funnel-query.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-outbound' });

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

        const summary = await getOutboundSummary(env.DB, siteId);
        return new Response(JSON.stringify({ ok: true, data: summary }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache' },
        });
    } catch (err) {
        logger.error('[UserOutbound] summary error:', err);
        return new Response(JSON.stringify({ ok: false, error: 'Internal error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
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
        try {
            const body = await request.json();
            if (body?.discovery_mode === 'global_pool' || body?.discovery_mode === 'custom') {
                discoveryMode = body.discovery_mode;
            }
        } catch {
            // body is optional — default mode applies
        }

        await activateOutbound(env.DB, siteId, discoveryMode);
        logger.info('[UserOutbound] activated', { siteId, discoveryMode });

        return new Response(JSON.stringify({ ok: true, status: 'active', discovery_mode: discoveryMode }), {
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
        const summary = await getOutboundSummary(env.DB, siteId);

        const { renderOutboundWorkspacePage } = await import('../render/outbound/outbound-workspace-entry.mjs');
        const workerUrl = new URL(request.url).origin;
        const html = renderOutboundWorkspacePage({ summary, workerUrl, siteParam });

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
// Body: { require_approval: boolean }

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

        if (typeof body?.require_approval !== 'boolean') {
            return new Response(JSON.stringify({ ok: false, error: 'require_approval (boolean) required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        await setRequireApproval(env.DB, siteId, body.require_approval);
        logger.info('[UserOutbound] approval toggle set', { siteId, require_approval: body.require_approval });

        return new Response(JSON.stringify({ ok: true, require_approval: body.require_approval }), {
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
