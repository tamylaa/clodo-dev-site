/**
 * Webhook Subscription Route Handlers
 *
 * REST API for managing outbound webhook subscriptions.
 * Session-authenticated; tenant context resolved from request.
 *
 * Routes (mounted at /my/webhooks):
 *   GET    /my/webhooks            — list subscriptions
 *   POST   /my/webhooks            — create subscription (returns secret once)
 *   PATCH  /my/webhooks/:id        — update url / events / description / status
 *   DELETE /my/webhooks/:id        — delete subscription
 *
 * Routes (mounted at /api/webhooks/deliver — service-binding / admin only):
 *   POST   /api/webhooks/deliver   — trigger event delivery internally
 *
 * @module workers/webhook-routes
 */

import {
    listWebhookSubscriptions,
    createWebhookSubscription,
    updateWebhookSubscription,
    deleteWebhookSubscription,
    deliverWebhookEvent,
} from '../tenancy/webhook-delivery-service.mjs';

/**
 * Resolve the tenant ID from tenant context or fall back to env SITE_ID.
 *
 * @param {object|null} tenant
 * @param {object} env
 * @returns {string|null}
 */
function resolveTenantId(tenant, env) {
    return (
        tenant?.config?.site?.id ||
        tenant?.siteId ||
        String(env?.SITE_ID || '').trim() ||
        null
    );
}

/**
 * GET /my/webhooks
 * Returns all webhook subscriptions for the authenticated tenant.
 */
export async function handleListWebhooks(request, env, tenant) {
    const tenantId = resolveTenantId(tenant, env);
    if (!tenantId) {
        return Response.json({ ok: false, error: 'Tenant not resolved' }, { status: 500 });
    }
    try {
        const subscriptions = await listWebhookSubscriptions(env.KV_NOTIFICATIONS, tenantId);
        return Response.json({ ok: true, subscriptions });
    } catch (err) {
        return Response.json({ ok: false, error: err.message }, { status: err.status ?? 500 });
    }
}

/**
 * POST /my/webhooks
 * Create a new webhook subscription.
 * Body: { url: string, events?: string[], description?: string }
 * Returns the subscription + secret (shown once).
 */
export async function handleCreateWebhook(request, env, tenant) {
    const tenantId = resolveTenantId(tenant, env);
    if (!tenantId) {
        return Response.json({ ok: false, error: 'Tenant not resolved' }, { status: 500 });
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const { url, events, description } = body ?? {};
    if (!url) {
        return Response.json({ ok: false, error: 'url is required' }, { status: 400 });
    }

    try {
        const result = await createWebhookSubscription(env.KV_NOTIFICATIONS, tenantId, {
            url,
            events,
            description,
        });
        return Response.json(
            {
                ok: true,
                subscription: result.subscription,
                secret: result.secret,
                _note: 'The signing secret will not be shown again. Store it securely.',
            },
            { status: 201 }
        );
    } catch (err) {
        return Response.json({ ok: false, error: err.message }, { status: err.status ?? 500 });
    }
}

/**
 * PATCH /my/webhooks/:id
 * Update subscription url, events, description, or status (active/paused).
 * Body: { url?: string, events?: string[], description?: string, status?: string }
 */
export async function handleUpdateWebhook(request, env, tenant, subId) {
    const tenantId = resolveTenantId(tenant, env);
    if (!tenantId || !subId) {
        return Response.json({ ok: false, error: 'Tenant or subscription ID missing' }, { status: 400 });
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    try {
        const updated = await updateWebhookSubscription(env.KV_NOTIFICATIONS, tenantId, subId, body ?? {});
        return Response.json({ ok: true, subscription: updated });
    } catch (err) {
        return Response.json({ ok: false, error: err.message }, { status: err.status ?? 500 });
    }
}

/**
 * DELETE /my/webhooks/:id
 * Remove a webhook subscription.
 */
export async function handleDeleteWebhook(request, env, tenant, subId) {
    const tenantId = resolveTenantId(tenant, env);
    if (!tenantId || !subId) {
        return Response.json({ ok: false, error: 'Tenant or subscription ID missing' }, { status: 400 });
    }

    try {
        await deleteWebhookSubscription(env.KV_NOTIFICATIONS, tenantId, subId);
        return Response.json({ ok: true, deleted: subId });
    } catch (err) {
        return Response.json({ ok: false, error: err.message }, { status: err.status ?? 500 });
    }
}

/**
 * POST /api/webhooks/deliver  (internal / service-binding only)
 * Trigger delivery of a platform event to all matching subscriptions.
 * Body: { tenantId: string, event: string, data: object }
 */
export async function handleInternalWebhookDeliver(request, env, ctx) {
    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const { tenantId, event, data } = body ?? {};
    if (!tenantId || !event) {
        return Response.json({ ok: false, error: 'tenantId and event are required' }, { status: 400 });
    }

    // Load the tenant's communications config for event name mapping
    let webhookConfig = {};
    try {
        const { resolveTenantContextForSite } = await import('./tenant-context.mjs');
        const tenant = await resolveTenantContextForSite(env, tenantId);
        webhookConfig = tenant?.config?.communications?.webhooks ?? {};
    } catch {
        // Fall back to defaults — non-fatal
    }

    try {
        const result = await deliverWebhookEvent(
            env.KV_NOTIFICATIONS,
            tenantId,
            event,
            data ?? {},
            webhookConfig,
            ctx
        );
        return Response.json({ ok: true, ...result });
    } catch (err) {
        return Response.json({ ok: false, error: err.message }, { status: err.status ?? 500 });
    }
}
