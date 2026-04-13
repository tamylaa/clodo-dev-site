/**
 * Extracted control-plane handlers for tenant domain, isolation, auth, and communications routes.
 *
 * This keeps the route file focused on URL dispatch while leaving the concern-specific
 * config read/write flow in one place.
 */

import { saveConfig } from '@internal/cloudflare-wl-platform/config';
import { resolveAuthIdentity } from '../config/auth-identity.mjs';
import { resolveCommunications } from '../config/communications.mjs';
import { resolveTenantIsolation } from '../config/tenant-isolation.mjs';
import { resolveTenantContextForSite } from '@internal/cloudflare-wl-platform/tenancy';
import { buildAuthIdentitySummary } from './auth-identity-service.mjs';
import { buildCommunicationsSummary } from './communications-service.mjs';
import {
    buildDomainAutomationRunbook,
    getLiveDomainAutomationSummary,
} from './domain-automation-service.mjs';
import {
    buildDomainControlConfigLayers,
    buildDomainControlSummary,
    resolveDomainControlFromConfig,
} from './domain-control-service.mjs';
import { buildTenantIsolationSummary } from './tenant-isolation-service.mjs';

function requireHelpers(helpers = {}) {
    return {
        tenantExists: helpers.tenantExists,
        json: helpers.json,
        getTenantRegistryEntry: helpers.getTenantRegistryEntry,
        buildTenantSiteSeed: helpers.buildTenantSiteSeed,
        buildAuditContext: helpers.buildAuditContext,
    };
}

export async function getTenantDomainControl(
    env,
    siteId,
    searchParams = new URLSearchParams(),
    helpers = {}
) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const live = ['1', 'true', 'yes'].includes(String(searchParams.get('live') || '').toLowerCase());
    const resolvedDomainControl = resolveDomainControlFromConfig(tenant?.config || {});
    const summary = live
        ? await getLiveDomainAutomationSummary(resolvedDomainControl, env, {
            emailProvider: tenant?.config?.email?.provider,
        })
        : (() => {
            const baseSummary = buildDomainControlSummary(resolvedDomainControl, env);
            const runbook = buildDomainAutomationRunbook(baseSummary);
            return {
                ...baseSummary,
                runbook,
                nextStepPayloads: runbook.actions,
            };
        })();

    return json({
        siteId,
        ...summary,
    });
}

export async function updateTenantDomainControl(request, env, siteId, helpers = {}) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Invalid JSON body' }, 400);
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const registry = await getTenantRegistryEntry(env, siteId);
    const tenant = await resolveTenantContextForSite(env, siteId);
    const currentDomainControl = resolveDomainControlFromConfig(tenant?.config || {});
    const incomingDomainControl = body?.domainControl || body || {};
    const domainLayers = buildDomainControlConfigLayers({
        ...currentDomainControl,
        ...incomingDomainControl,
    });
    const validation = await saveConfig(
        env,
        siteId,
        {
            site: buildTenantSiteSeed(siteId, registry, tenant),
            ...domainLayers,
        },
        {
            merge: true,
            audit: buildAuditContext(request, {
                reason: 'domain_control_update',
                scope: 'domain-control',
                category: 'white-label',
            }),
        }
    );
    const summary = buildDomainControlSummary(domainLayers.domainControl, env);
    const runbook = buildDomainAutomationRunbook(summary);

    return json({
        success: true,
        siteId,
        validation,
        ...summary,
        runbook,
        nextStepPayloads: runbook.actions,
        message: `Domain control updated for tenant '${siteId}'`,
    });
}

export async function reconcileTenantDomainControl(
    request,
    env,
    siteId,
    searchParams = new URLSearchParams(),
    helpers = {}
) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    let body = {};
    if (request?.method === 'POST') {
        try {
            body = (await request.json()) || {};
        } catch {
            body = {};
        }
    }

    const apply =
        body?.apply === true ||
        ['1', 'true', 'yes'].includes(String(searchParams.get('apply') || '').toLowerCase());
    const tenant = await resolveTenantContextForSite(env, siteId);
    const registry = await getTenantRegistryEntry(env, siteId);
    const summary = await getLiveDomainAutomationSummary(resolveDomainControlFromConfig(tenant?.config || {}), env, {
        emailProvider: tenant?.config?.email?.provider,
    });

    let validation = null;
    if (apply) {
        const domainLayers = buildDomainControlConfigLayers(summary.domainControl || {});
        validation = await saveConfig(
            env,
            siteId,
            {
                site: buildTenantSiteSeed(siteId, registry, tenant),
                ...domainLayers,
            },
            {
                merge: true,
                audit: buildAuditContext(request, {
                    reason: 'domain_control_reconcile',
                    scope: 'domain-control',
                    category: 'white-label',
                }),
            }
        );
    }

    return json({
        success: true,
        siteId,
        applied: apply,
        validation,
        ...summary,
    });
}

export async function getTenantIsolation(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const summary = buildTenantIsolationSummary(tenant?.config?.tenantIsolation || {});

    return json({
        siteId,
        ...summary,
    });
}

export async function updateTenantIsolation(request, env, siteId, helpers = {}) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Invalid JSON body' }, 400);
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const registry = await getTenantRegistryEntry(env, siteId);
    const tenant = await resolveTenantContextForSite(env, siteId);
    const normalizedIsolation = resolveTenantIsolation(body?.tenantIsolation || body || {});
    const validation = await saveConfig(
        env,
        siteId,
        {
            site: buildTenantSiteSeed(siteId, registry, tenant),
            tenantIsolation: normalizedIsolation,
        },
        {
            merge: true,
            audit: buildAuditContext(request, {
                reason: 'tenant_isolation_update',
                scope: 'tenant-isolation',
                category: 'tenant-admin',
            }),
        }
    );
    const summary = buildTenantIsolationSummary(normalizedIsolation);

    return json({
        success: true,
        siteId,
        validation,
        ...summary,
        message: `Tenant isolation policy updated for tenant '${siteId}'`,
    });
}

export async function getTenantAuthIdentity(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const summary = buildAuthIdentitySummary(tenant?.config?.authIdentity || {});

    return json({
        siteId,
        ...summary,
    });
}

export async function updateTenantAuthIdentity(request, env, siteId, helpers = {}) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Invalid JSON body' }, 400);
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const registry = await getTenantRegistryEntry(env, siteId);
    const tenant = await resolveTenantContextForSite(env, siteId);
    const normalizedAuthIdentity = resolveAuthIdentity(body?.authIdentity || body || {});
    const validation = await saveConfig(
        env,
        siteId,
        {
            site: buildTenantSiteSeed(siteId, registry, tenant),
            authIdentity: normalizedAuthIdentity,
        },
        {
            merge: true,
            audit: buildAuditContext(request, {
                reason: 'tenant_auth_identity_update',
                scope: 'auth-identity',
                category: 'tenant-admin',
            }),
        }
    );
    const summary = buildAuthIdentitySummary(normalizedAuthIdentity);

    return json({
        success: true,
        siteId,
        validation,
        ...summary,
        message: `Auth identity policy updated for tenant '${siteId}'`,
    });
}

export async function getTenantCommunications(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const summary = buildCommunicationsSummary(
        tenant?.config?.communications || {},
        tenant?.config?.branding || {}
    );

    return json({
        siteId,
        ...summary,
    });
}

export async function updateTenantCommunications(request, env, siteId, helpers = {}) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Invalid JSON body' }, 400);
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const registry = await getTenantRegistryEntry(env, siteId);
    const tenant = await resolveTenantContextForSite(env, siteId);
    const normalizedCommunications = resolveCommunications(
        body?.communications || body || {},
        tenant?.config?.branding || {}
    );
    const validation = await saveConfig(
        env,
        siteId,
        {
            site: buildTenantSiteSeed(siteId, registry, tenant),
            communications: normalizedCommunications,
        },
        {
            merge: true,
            audit: buildAuditContext(request, {
                reason: 'tenant_communications_update',
                scope: 'communications',
                category: 'tenant-admin',
            }),
        }
    );
    const summary = buildCommunicationsSummary(
        normalizedCommunications,
        tenant?.config?.branding || {}
    );

    return json({
        success: true,
        siteId,
        validation,
        ...summary,
        message: `Communications policy updated for tenant '${siteId}'`,
    });
}
