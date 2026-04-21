/**
 * Agent Queue API routes — Hono sub-app for /api/agent/*.
 *
 * Provides REST endpoints for the execution queue, orchestrator,
 * and MCP JSON-RPC transport.
 *
 * @module api/agent-routes
 */

import { Hono } from 'hono';
import { apiOk, apiError, apiBadRequest } from '../utils/api-envelope.mjs';
import { getMessage } from '../config/i18n-messages.mjs';

const agent = new Hono();

// ── Helper: resolve scope from auth context ──────────────────────────────

function _resolveScope(c) {
    // Prefer explicit query param, then auth context
    const scope =
        c.req.query('siteId') || c.req.query('scope') || c.get('siteId') || c.get('userEmail');
    return scope || null;
}

function _getKV(c) {
    return c.env?.KV_ANALYTICS || c.get('kv');
}

// ── Queue endpoints ──────────────────────────────────────────────────────

agent.get('/queue', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const { listActive, listPendingApproval, listInFlight, computeCumulativeImpact, getLedger } =
        await import('../agent/execution-queue.mjs');

    const status = c.req.query('status');

    if (status === 'pending') {
        return apiOk({ items: await listPendingApproval(kv, scope) }, { request: c.req.raw });
    }
    if (status === 'inflight') {
        return apiOk({ items: await listInFlight(kv, scope) }, { request: c.req.raw });
    }

    // Default: return everything needed for the Agent tab
    const [active, pending, inflight, ledger] = await Promise.all([
        listActive(kv, scope),
        listPendingApproval(kv, scope),
        listInFlight(kv, scope),
        getLedger(kv, scope),
    ]);
    const impact = computeCumulativeImpact(ledger);

    return apiOk(
        { active, pendingApproval: pending, inFlight: inflight, ledger, cumulativeImpact: impact },
        { request: c.req.raw }
    );
});

agent.get('/queue/:id', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const { getItem } = await import('../agent/execution-queue.mjs');
    const item = await getItem(kv, scope, c.req.param('id'));
    if (!item) { return apiError(getMessage('QUEUE_ITEM_NOT_FOUND'), 404, c.req.raw); }
    return apiOk(item, { request: c.req.raw });
});

agent.post('/queue/:id/approve', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const { approveItem } = await import('../agent/orchestrator.mjs');
    try {
        const result = await approveItem(c.env, kv, scope, c.req.param('id'));
        return apiOk(result, { request: c.req.raw });
    } catch (err) {
        return apiError(err.message || getMessage('QUEUE_ITEM_NOT_ACTIONABLE'), 400, c.req.raw);
    }
});

agent.post('/queue/:id/reject', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const body = await c.req.json().catch(() => ({}));
    const { rejectItem } = await import('../agent/orchestrator.mjs');
    try {
        const result = await rejectItem(c.env, kv, scope, c.req.param('id'), body.reason);
        return apiOk(result, { request: c.req.raw });
    } catch (err) {
        return apiError(err.message || getMessage('QUEUE_ITEM_NOT_ACTIONABLE'), 400, c.req.raw);
    }
});

agent.post('/queue/:id/rollback', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const { rollbackItem } = await import('../agent/orchestrator.mjs');
    try {
        const result = await rollbackItem(c.env, kv, scope, c.req.param('id'));
        return apiOk(result, { request: c.req.raw });
    } catch (err) {
        return apiError(err.message || getMessage('QUEUE_ITEM_NOT_ACTIONABLE'), 400, c.req.raw);
    }
});

// ── Ledger endpoint ──────────────────────────────────────────────────────

agent.get('/ledger', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const { getLedger, computeCumulativeImpact } = await import('../agent/execution-queue.mjs');
    const ledger = await getLedger(kv, scope);
    const impact = computeCumulativeImpact(ledger);
    return apiOk({ ledger, cumulativeImpact: impact }, { request: c.req.raw });
});

// ── Orchestrator admin endpoint ──────────────────────────────────────────

agent.post('/orchestrator/run', async (c) => {
    const kv = _getKV(c);
    const scope = _resolveScope(c);
    if (!scope) { return apiBadRequest(getMessage('MCP_SITE_ID_REQUIRED'), c.req.raw); }

    const { runOrchestrator } = await import('../agent/orchestrator.mjs');
    try {
        const result = await runOrchestrator(c.env, { scope });
        return apiOk(result, { request: c.req.raw });
    } catch (err) {
        return apiError(err.message || 'Orchestrator run failed', 500, c.req.raw);
    }
});

// ── MCP JSON-RPC endpoint ────────────────────────────────────────────────

agent.post('/mcp', async (c) => {
    const kv = _getKV(c);
    const { handleMCPRequest } = await import('../agent/mcp/mcp-server.mjs');
    return handleMCPRequest(c.req.raw, c.env, kv);
});

export { agent as agentRoutes };
