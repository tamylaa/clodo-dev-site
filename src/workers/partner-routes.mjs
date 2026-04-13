/**
 * Partner Admin Routes
 *
 * API endpoints and portal HTML for reseller/partner portal operations.
 * Partners manage sub-tenants, configure branding, view usage rollups,
 * toggle sandbox mode, and review per-tenant SLA status - with zero
 * vendor infrastructure references exposed to end clients.
 *
 * Auth: Bearer ADMIN_TOKEN (or PARTNER_TOKEN when set in env).
 *       PARTNER_TOKEN takes precedence when configured; Admin token is the
 *       fallback so operators can use the same credential during roll-out.
 *
 * Routes (wired in index-notification.mjs):
 *   GET  /partner/admin                       -> partner portal SPA
 *   GET  /api/partner/tenants                 -> list managed tenants
 *   GET  /api/partner/tenants/:id             -> one tenant detail
 *   PATCH /api/partner/tenants/:id/branding   -> update branding fields
 *   GET  /api/partner/tenants/:id/usage       -> per-tenant usage summary
 *   POST /api/partner/tenants/:id/sandbox     -> toggle sandbox/production mode
 *   GET  /api/partner/usage-rollup            -> aggregate usage across all tenants
 *   GET  /api/sla/status                      -> per-tenant SLA + health
 */

import { verifyAdminToken } from './middleware.mjs';
import { listAllTenants, resolveTenantContextForSite } from '@internal/cloudflare-wl-platform/tenancy';
import { loadConfig, saveConfig, scheduleAuditRevision } from '@internal/cloudflare-wl-platform/config';
import { createAIMeter } from '../tenancy/ai-meter.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import {
    buildDomainControlConfigLayers,
    resolveDomainControlFromConfig,
} from '../tenancy/domain-control-service.mjs';
import {
    collectDomainAutomationStates,
    summarizeDomainObservability,
} from '../tenancy/domain-automation-orchestrator.mjs';
import { PARTNER_PORTAL_HTML } from './partner-portal-view.mjs';

// ─── Helpers ────────────────────────────────────────────────────────────────

const JSON_CT = { 'Content-Type': 'application/json; charset=utf-8' };

function json(data, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: JSON_CT });
}

function err(message, status = 400) {
    return json({ ok: false, error: message }, status);
}

/**
 * Verify partner auth. PARTNER_TOKEN (constant-time compare) takes
 * precedence over ADMIN_TOKEN when it is set.
 *
 * @param {Request} request
 * @param {Object} env
 * @returns {boolean}
 */
export function requirePartnerAuth(request, env) {
    const auth = request.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return false;
    const raw = auth.slice(7);
    if (!raw) return false;

    // Prefer explicit PARTNER_TOKEN
    if (env.PARTNER_TOKEN) {
        // Timing-safe length-invariant compare
        const expected = env.PARTNER_TOKEN;
        if (raw.length !== expected.length) return false;
        let diff = 0;
        for (let i = 0; i < expected.length; i++) {
            diff |= raw.charCodeAt(i) ^ expected.charCodeAt(i);
        }
        return diff === 0;
    }

    // Fall back to ADMIN_TOKEN (uses the same timing-safe helper)
    return verifyAdminToken(auth, env);
}

/**
 * Build a safe branding summary for a tenant config (no internal secrets).
 * @param {Object} env
 * @param {Object} config
 * @returns {Object}
 */
function extractBrandingSummary(env, config) {
    const brand = resolveBrand(env, { config });
    const dc = resolveDomainControlFromConfig(config || {});
    return {
        productName: brand.productName,
        productTagline: brand.tagline,
        appHostname: dc.appHostname || '',
        docsUrl: brand.docsUrl || dc.docsUrl || '',
        helpCenterUrl: brand.helpCenterUrl || dc.helpCenterUrl || '',
        supportPortalUrl: brand.supportPortalUrl || dc.supportPortalUrl || '',
        supportEmail: brand.supportEmail || dc.supportEmail || '',
        statusPageUrl: dc.statusPageUrl || '',
        incidentReportingUrl: dc.incidentReportingUrl || '',
        onboardingUrl: dc.onboardingUrl || '',
    };
}

/**
 * Build a safe operations summary for a tenant config.
 * @param {Object} config
 * @returns {Object}
 */
function extractOperationsSummary(config) {
    return {
        environment: config?.operations?.environment || 'production',
        slaUptimeTarget: config?.operations?.slaUptimeTarget ?? 99.9,
        slaResponseTimeMs: config?.operations?.slaResponseTimeMs ?? 5000,
        maintenanceWindowCron: config?.operations?.maintenanceWindowCron || '',
        alertEmail: config?.operations?.alertEmail || '',
    };
}

// ─── Partner Portal HTML ─────────────────────────────────────────────────────

// ─── Route Handlers ───────────────────────────────────────────────────────────

/**
 * Serve the partner admin portal SPA.
 */
export function handlePartnerPortal(_request, _env, _tenant) {
    return new Response(PARTNER_PORTAL_HTML, {
        status: 200,
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Frame-Options': 'DENY',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

/**
 * GET /api/partner/tenants - list all tenants with branding + operations summaries.
 */
export async function handlePartnerListTenants(request, env) {
    if (!requirePartnerAuth(request, env)) return err('Unauthorized', 401);

    try {
        const siteIds = await listAllTenants(env);
        const tenants = await Promise.all(
            siteIds.map(async (siteId) => {
                try {
                    const ctx = await resolveTenantContextForSite(env, siteId);
                    return {
                        id: siteId,
                        domain: ctx?.domain || '',
                        displayName: ctx?.displayName || siteId,
                        branding: extractBrandingSummary(env, ctx?.config),
                        operations: extractOperationsSummary(ctx?.config),
                        organizationId: ctx?.config?.tenantIsolation?.organizationId || '',
                    };
                } catch {
                    return { id: siteId, domain: '', displayName: siteId, branding: {}, operations: { environment: 'production' }, organizationId: '' };
                }
            })
        );

        return json({ ok: true, tenants });
    } catch (e) {
        return err('Failed to list tenants: ' + e.message, 500);
    }
}

/**
 * GET /api/partner/tenants/:tenantId - full config summary for one tenant.
 */
export async function handlePartnerGetTenantDetails(request, env, tenantId) {
    if (!requirePartnerAuth(request, env)) return err('Unauthorized', 401);
    if (!tenantId) return err('tenantId is required');

    try {
        const ctx = await resolveTenantContextForSite(env, tenantId);
        if (!ctx) return err('Tenant not found', 404);

        return json({
            ok: true,
            tenant: {
                id: tenantId,
                domain: ctx.domain || '',
                displayName: ctx.displayName || tenantId,
                branding: extractBrandingSummary(env, ctx.config),
                operations: extractOperationsSummary(ctx.config),
                organizationId: ctx.config?.tenantIsolation?.organizationId || '',
            },
        });
    } catch (e) {
        return err('Failed to get tenant: ' + e.message, 500);
    }
}

/**
 * PATCH /api/partner/tenants/:tenantId/branding
 * Update branding.productName, branding.productTagline, and domainControl fields.
 * Only the explicitly provided fields are overwritten; others are preserved.
 */
export async function handlePartnerUpdateTenantBranding(request, env, tenantId, ctx) {
    if (!requirePartnerAuth(request, env)) return err('Unauthorized', 401);
    if (!tenantId) return err('tenantId is required');

    let body;
    try {
        body = await request.json();
    } catch {
        return err('Invalid JSON body');
    }

    const kv = env.KV_CONFIG || env.KV_ANALYTICS;
    if (!kv) return err('Config KV not available', 500);

    try {
        const existing = await loadConfig(env, tenantId);
        if (!existing) return err('Tenant not found', 404);

        // Only allow safe branding + domainControl fields
        const ALLOWED_BRANDING = ['productName', 'productTagline', 'logoUrl', 'faviconUrl', 'primaryColor', 'accentColor'];
        const ALLOWED_DOMAIN = [
            'docsUrl', 'helpCenterUrl', 'supportPortalUrl', 'supportEmail',
            'statusPageUrl', 'incidentReportingUrl', 'onboardingUrl', 'appHostname',
        ];

        if (body.branding && typeof body.branding === 'object') {
            for (const key of ALLOWED_BRANDING) {
                if (key in body.branding) {
                    existing.branding = existing.branding || {};
                    existing.branding[key] = String(body.branding[key] || '');
                }
            }
        }

        if (body.domainControl && typeof body.domainControl === 'object') {
            const domainControlPatch = {};
            for (const key of ALLOWED_DOMAIN) {
                if (key in body.domainControl) {
                    domainControlPatch[key] = String(body.domainControl[key] || '');
                }
            }

            if (Object.keys(domainControlPatch).length > 0) {
                const currentDomainControl = resolveDomainControlFromConfig(existing || {});
                const domainLayers = buildDomainControlConfigLayers({
                    ...currentDomainControl,
                    ...domainControlPatch,
                });
                existing.domainControl = domainLayers.domainControl;
                existing.domainRouting = domainLayers.domainRouting;
                existing.domainBranding = domainLayers.domainBranding;
            }
        }

        await saveConfig(env, tenantId, existing);
        scheduleAuditRevision(env, tenantId, existing, ctx, {
            audit: { source: 'partner-portal', scope: 'branding', actor: 'partner' },
        });

        return json({
            ok: true,
            tenantId,
            branding: extractBrandingSummary(env, existing),
        });
    } catch (e) {
        return err('Failed to update branding: ' + e.message, 500);
    }
}

/**
 * GET /api/partner/tenants/:tenantId/usage - AI usage summary for one tenant.
 */
export async function handlePartnerGetTenantUsage(request, env, tenantId) {
    if (!requirePartnerAuth(request, env)) return err('Unauthorized', 401);
    if (!tenantId) return err('tenantId is required');

    try {
        const ctx = await resolveTenantContextForSite(env, tenantId);
        if (!ctx) return err('Tenant not found', 404);

        const meter = createAIMeter(ctx);
        const usage = await meter.getSummary();

        return json({ ok: true, tenantId, usage });
    } catch (e) {
        return err('Failed to get usage: ' + e.message, 500);
    }
}

/**
 * POST /api/partner/tenants/:tenantId/sandbox - toggle operations.environment.
 * Body: { environment: 'sandbox' | 'production' }
 */
export async function handlePartnerSandboxToggle(request, env, tenantId, ctx) {
    if (!requirePartnerAuth(request, env)) return err('Unauthorized', 401);
    if (!tenantId) return err('tenantId is required');

    let body;
    try {
        body = await request.json();
    } catch {
        return err('Invalid JSON body');
    }

    const environment = body?.environment;
    if (environment !== 'sandbox' && environment !== 'production') {
        return err('environment must be "sandbox" or "production"');
    }

    const kv = env.KV_CONFIG || env.KV_ANALYTICS;
    if (!kv) return err('Config KV not available', 500);

    try {
        const existing = await loadConfig(env, tenantId);
        if (!existing) return err('Tenant not found', 404);

        existing.operations = existing.operations || {};
        existing.operations.environment = environment;

        await saveConfig(env, tenantId, existing);
        scheduleAuditRevision(env, tenantId, existing, ctx, {
            audit: { source: 'partner-portal', scope: 'sandbox-toggle', actor: 'partner' },
        });

        return json({ ok: true, tenantId, environment });
    } catch (e) {
        return err('Failed to toggle environment: ' + e.message, 500);
    }
}

/**
 * GET /api/partner/usage-rollup - aggregate usage across all tenants.
 */
export async function handlePartnerUsageRollup(request, env) {
    if (!requirePartnerAuth(request, env)) return err('Unauthorized', 401);

    try {
        const siteIds = await listAllTenants(env);
        const domainStates = await collectDomainAutomationStates(env, siteIds);
        const observability = summarizeDomainObservability(domainStates);
        let totalAiCalls = 0;
        let totalAiTokens = 0;
        let sandboxTenants = 0;
        let productionTenants = 0;

        await Promise.all(
            siteIds.map(async (siteId) => {
                try {
                    const ctx = await resolveTenantContextForSite(env, siteId);
                    if (!ctx) return;

                    const env_type = ctx.config?.operations?.environment || 'production';
                    if (env_type === 'sandbox') {
                        sandboxTenants++;
                    } else {
                        productionTenants++;
                    }

                    const meter = createAIMeter(ctx);
                    const usage = await meter.getUsage();
                    totalAiCalls += usage.calls || 0;
                    totalAiTokens += usage.tokens || 0;
                } catch {
                    // Non-fatal: skip unresolvable tenant
                    productionTenants++;
                }
            })
        );

        return json({
            ok: true,
            totalTenants: siteIds.length,
            productionTenants,
            sandboxTenants,
            totalAiCalls,
            totalAiTokens,
            observability,
            period: new Date().toISOString().slice(0, 7),
        });
    } catch (e) {
        return err('Failed to compute rollup: ' + e.message, 500);
    }
}

/**
 * GET /api/sla/status - per-tenant SLA config + current operational health.
 * Does NOT reference vendor infrastructure URLs in its response - only
 * uses the tenant's own statusPageUrl / incidentReportingUrl fields.
 *
 * @param {Request} request
 * @param {Object} env
 * @param {import('../tenancy/tenant-context.mjs').TenantContext|null} tenant
 */
export async function handleSlaStatus(request, env, tenant) {
    const slaConfig = extractOperationsSummary(tenant?.config);
    const supportUrls = {
        statusPageUrl: tenant?.config?.domainControl?.statusPageUrl || '',
        incidentReportingUrl: tenant?.config?.domainControl?.incidentReportingUrl || '',
    };

    // Lightweight health probe (KV availability - non-blocking)
    let storageStatus = 'operational';
    try {
        await env.KV_ANALYTICS?.get('__sla_probe__');
    } catch {
        storageStatus = 'degraded';
    }

    const serviceStatus =
        slaConfig.environment === 'sandbox' ? 'sandbox' : storageStatus;

    return json({
        ok: true,
        environment: slaConfig.environment,
        sla: {
            uptimeTarget: slaConfig.slaUptimeTarget,
            responseTimeMs: slaConfig.slaResponseTimeMs,
            maintenanceWindowCron: slaConfig.maintenanceWindowCron || null,
        },
        serviceStatus,
        // Branded URLs - pointing to partner's own status page, never vendor infra
        ...(supportUrls.statusPageUrl
            ? { statusPageUrl: supportUrls.statusPageUrl }
            : {}),
        ...(supportUrls.incidentReportingUrl
            ? { incidentReportingUrl: supportUrls.incidentReportingUrl }
            : {}),
        timestamp: new Date().toISOString(),
    });
}

