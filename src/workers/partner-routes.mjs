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
 *   GET  /api/partner/tenants/:id/config-history -> list tenant config revisions
 *   POST /api/partner/tenants/:id/config-history/:revisionId/rollback -> rollback to a revision snapshot
 *   GET  /api/partner/tenants/:id/offboarding-export -> download offboarding evidence bundle
 *   POST /api/partner/tenants/:id/offboard    -> consent-gated staged/execute offboarding
 *   GET  /api/partner/usage-rollup            -> aggregate usage across all tenants
 *   GET  /api/sla/status                      -> per-tenant SLA + health
 */

import { verifyAdminToken } from './middleware.mjs';
import { listAllTenants, resolveTenantContextForSite, unregisterTenant } from '@internal/cloudflare-wl-platform/tenancy';
import {
    loadConfig,
    saveConfig,
    scheduleAuditRevision,
    listConfigRevisions,
    restoreConfigRevision,
    sanitizeConfigRevisionForDisplay,
} from '@internal/cloudflare-wl-platform/config';
import { createAIMeter } from '../tenancy/ai-meter.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { consumeGlobalTenantRateLimit } from '../tenancy/global-tenant-rate-limit.mjs';
import {
    buildDomainControlConfigLayers,
    resolveDomainControlFromConfig,
} from '../tenancy/domain-control-service.mjs';
import {
    collectDomainAutomationStates,
    summarizeDomainObservability,
} from '../tenancy/domain-automation-orchestrator.mjs';
import {
    normalizeMobileOnboardingPatch,
    persistMobileOnboardingPatch,
} from '../config/mobile-onboarding.mjs';
import {
    buildPartnerOnboardingChecklist,
    evaluateProductionCertificateGate,
    resolveSupportExperienceLinks,
    sanitizeIncidentVendorInfrastructure,
} from '../tenancy/provisioning-gate.mjs';
import { PARTNER_PORTAL_HTML } from './partner-portal-view.mjs';

// ─── Helpers ────────────────────────────────────────────────────────────────

const JSON_CT = { 'Content-Type': 'application/json; charset=utf-8' };

function json(data, status = 200, headers = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...JSON_CT,
            ...headers,
        },
    });
}

function err(message, status = 400) {
    return json({ ok: false, error: message }, status);
}

function parsePositiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return fallback;
    }
    return Math.min(Math.floor(parsed), max);
}

async function enforcePartnerMutationQuota(env, tenantId, scope, weight = 1) {
    const quota = await consumeGlobalTenantRateLimit(env, {
        siteId: tenantId,
        scope,
        weight: parsePositiveInt(weight, 1, 10),
        limit: parsePositiveInt(env?.TENANT_MUTATION_RATE_LIMIT, 120, 5000),
        windowSeconds: parsePositiveInt(env?.TENANT_MUTATION_RATE_WINDOW_SECONDS, 60, 3600),
    });

    if (quota.allowed) {
        return null;
    }

    return json(
        {
            ok: false,
            error: 'Tenant mutation rate limit exceeded. Retry later.',
            rateLimit: {
                limit: quota.limit,
                remaining: quota.remaining,
                resetAtMs: quota.resetAtMs,
                retryAfterSeconds: quota.retryAfterSeconds,
                source: quota.source,
                scope: quota.key,
            },
        },
        429,
        {
            'Retry-After': String(Math.max(1, quota.retryAfterSeconds || 1)),
            'X-RateLimit-Limit': String(quota.limit || 0),
            'X-RateLimit-Remaining': String(quota.remaining || 0),
            'X-RateLimit-Reset': String(Math.floor((quota.resetAtMs || Date.now()) / 1000)),
        }
    );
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
    if (!auth.startsWith('Bearer ')) {return false;}
    const raw = auth.slice(7);
    if (!raw) {return false;}

    // Prefer explicit PARTNER_TOKEN
    if (env.PARTNER_TOKEN) {
        // Timing-safe length-invariant compare
        const expected = env.PARTNER_TOKEN;
        if (raw.length !== expected.length) {return false;}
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

function buildPartnerOnboardingStatus(env, config = {}) {
    const brand = resolveBrand(env, { config });
    return buildPartnerOnboardingChecklist(config, {
        brand,
        apiDocsUrl: '/api-docs',
        openapiUrl: '/api/openapi.json',
        openapiServer: String(config?.domainRouting?.appOrigin || config?.domainControl?.appOrigin || ''),
    });
}

function buildSlaDashboardPayload(env, tenant, tenantId = '') {
    const config = tenant?.config || {};
    const operations = extractOperationsSummary(config);
    const brand = resolveBrand(env, tenant || { config });
    const supportLinks = resolveSupportExperienceLinks(config, brand);
    const onboarding = buildPartnerOnboardingChecklist(config, {
        brand,
        apiDocsUrl: '/api-docs',
        openapiUrl: '/api/openapi.json',
    });
    const certificateGate = evaluateProductionCertificateGate(config, {
        checklist: onboarding,
    });

    return {
        ok: true,
        tenantId: tenantId || tenant?.siteId || '',
        environment: operations.environment,
        sla: {
            uptimeTarget: operations.slaUptimeTarget,
            responseTimeMs: operations.slaResponseTimeMs,
            maintenanceWindowCron: operations.maintenanceWindowCron || null,
        },
        serviceStatus: operations.environment === 'sandbox' ? 'sandbox' : 'operational',
        support: supportLinks,
        docs: {
            sections: onboarding.sections,
            missingSections: onboarding.missingSections,
            ready: onboarding.ready,
        },
        certificateGate,
        timestamp: new Date().toISOString(),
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
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}

    try {
        const siteIds = await listAllTenants(env);
        const tenants = await Promise.all(
            siteIds.map(async (siteId) => {
                try {
                    const ctx = await resolveTenantContextForSite(env, siteId);
                    const onboardingChecklist = buildPartnerOnboardingStatus(env, ctx?.config || {});
                    const certificateGate = evaluateProductionCertificateGate(ctx?.config || {}, {
                        checklist: onboardingChecklist,
                    });
                    return {
                        id: siteId,
                        domain: ctx?.domain || '',
                        displayName: ctx?.displayName || siteId,
                        branding: extractBrandingSummary(env, ctx?.config),
                        operations: extractOperationsSummary(ctx?.config),
                        organizationId: ctx?.config?.tenantIsolation?.organizationId || '',
                        onboardingChecklist,
                        certificateGate: {
                            allowed: certificateGate.allowed,
                            reason: certificateGate.reason,
                            missingSections: certificateGate.missingSections,
                        },
                    };
                } catch {
                    return {
                        id: siteId,
                        domain: '',
                        displayName: siteId,
                        branding: {},
                        operations: { environment: 'production' },
                        organizationId: '',
                        onboardingChecklist: {
                            sections: {
                                onboarding: false,
                                branding_setup: false,
                                tenant_management: false,
                                api_integration: false,
                            },
                            missingSections: [
                                'onboarding',
                                'branding_setup',
                                'tenant_management',
                                'api_integration',
                            ],
                            ready: false,
                        },
                        certificateGate: {
                            allowed: false,
                            reason: 'Tenant context unavailable',
                            missingSections: [
                                'onboarding',
                                'branding_setup',
                                'tenant_management',
                                'api_integration',
                            ],
                        },
                    };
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
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    try {
        const ctx = await resolveTenantContextForSite(env, tenantId);
        if (!ctx) {return err('Tenant not found', 404);}
        const onboardingChecklist = buildPartnerOnboardingStatus(env, ctx.config || {});
        const certificateGate = evaluateProductionCertificateGate(ctx.config || {}, {
            checklist: onboardingChecklist,
        });

        return json({
            ok: true,
            tenant: {
                id: tenantId,
                domain: ctx.domain || '',
                displayName: ctx.displayName || tenantId,
                branding: extractBrandingSummary(env, ctx.config),
                operations: extractOperationsSummary(ctx.config),
                organizationId: ctx.config?.tenantIsolation?.organizationId || '',
                onboardingChecklist,
                certificateGate,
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
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    const quotaError = await enforcePartnerMutationQuota(env, tenantId, 'partner:branding:update');
    if (quotaError) {
        return quotaError;
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return err('Invalid JSON body');
    }

    const kv = env.KV_CONFIG || env.KV_ANALYTICS;
    if (!kv) {return err('Config KV not available', 500);}

    try {
        const existing = await loadConfig(env, tenantId);
        if (!existing) {return err('Tenant not found', 404);}
        let mobilePatch = {};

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

        if (body.mobile && typeof body.mobile === 'object') {
            mobilePatch = normalizeMobileOnboardingPatch(body.mobile);
            if (Object.keys(mobilePatch).length > 0) {
                existing.mobile = {
                    ...(existing.mobile || {}),
                    ...mobilePatch,
                };
            }
        }

        await saveConfig(env, tenantId, existing);
        if (Object.keys(mobilePatch).length > 0) {
            await persistMobileOnboardingPatch(env, tenantId, mobilePatch).catch(() => false);
        }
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
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    try {
        const ctx = await resolveTenantContextForSite(env, tenantId);
        if (!ctx) {return err('Tenant not found', 404);}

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
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    const quotaError = await enforcePartnerMutationQuota(env, tenantId, 'partner:sandbox:toggle');
    if (quotaError) {
        return quotaError;
    }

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
    if (!kv) {return err('Config KV not available', 500);}

    try {
        const existing = await loadConfig(env, tenantId);
        if (!existing) {return err('Tenant not found', 404);}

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
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}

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
                    if (!ctx) {return;}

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
 * GET /api/partner/tenants/:tenantId/config-history
 */
export async function handlePartnerTenantConfigHistory(request, env, tenantId) {
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    try {
        const tenant = await resolveTenantContextForSite(env, tenantId);
        if (!tenant) {
            return err('Tenant not found', 404);
        }

        const url = new URL(request.url);
        const limit = parsePositiveInt(url.searchParams.get('limit'), 20, 100);
        const scope = String(url.searchParams.get('scope') || '').trim();
        let revisions = await listConfigRevisions(env, tenantId, {
            limit: scope ? Math.min(limit * 3, 100) : limit,
        });

        if (scope) {
            revisions = revisions
                .filter((entry) => entry?.scope === scope || entry?.category === scope)
                .slice(0, limit);
        }

        return json({
            ok: true,
            tenantId,
            count: revisions.length,
            revisions: revisions.map((entry) => sanitizeConfigRevisionForDisplay(entry)),
        });
    } catch (e) {
        return err('Failed to load config history: ' + e.message, 500);
    }
}

/**
 * POST /api/partner/tenants/:tenantId/config-history/:revisionId/rollback
 */
export async function handlePartnerTenantConfigRollback(request, env, tenantId, revisionId, _ctx) {
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}
    if (!revisionId) {return err('revisionId is required');}

    const quotaError = await enforcePartnerMutationQuota(env, tenantId, 'partner:config:rollback', 2);
    if (quotaError) {
        return quotaError;
    }

    let body = {};
    try {
        body = (await request.json()) || {};
    } catch {
        body = {};
    }

    const restoreMode = body?.restoreMode === 'after' ? 'after' : 'before';
    try {
        const result = await restoreConfigRevision(env, tenantId, revisionId, {
            restoreMode,
            audit: {
                actor:
                    request.headers.get('X-Actor-Email') ||
                    request.headers.get('X-Admin-Actor') ||
                    'partner',
                source: 'partner-portal',
                reason: `partner_config_rollback:${revisionId}`,
                scope: 'config-history',
                category: 'rollback',
                requestId: request.headers.get('X-Request-Id') || request.headers.get('CF-Ray') || '',
            },
        });

        return json({
            ok: true,
            tenantId,
            revisionId,
            restoreMode,
            restoredRevision: sanitizeConfigRevisionForDisplay(result.revision),
            validation: result.validation,
            message: `Rolled back tenant '${tenantId}' to ${restoreMode} snapshot for revision '${revisionId}'.`,
        });
    } catch (error) {
        const message = String(error?.message || 'Failed to restore config revision');
        const status = /not found/i.test(message) ? 404 : 400;
        return err(message, status);
    }
}

/**
 * GET /api/partner/tenants/:tenantId/offboarding-export
 */
export async function handlePartnerTenantOffboardingExport(request, env, tenantId) {
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    try {
        const tenant = await resolveTenantContextForSite(env, tenantId);
        if (!tenant) {
            return err('Tenant not found', 404);
        }

        const config = await loadConfig(env, tenantId).catch(() => tenant?.config || {});
        const usage = await createAIMeter(tenant).getSummary().catch(() => ({ period: '', calls: 0, tokens: 0 }));
        const revisions = await listConfigRevisions(env, tenantId, { limit: 20 }).catch(() => []);

        const payload = {
            tenantId,
            exportedAt: new Date().toISOString(),
            tenant: {
                siteId: tenant.siteId || tenantId,
                domain: tenant.domain || '',
                displayName: tenant.displayName || tenantId,
            },
            usage,
            config,
            recentRevisions: revisions.map((entry) => sanitizeConfigRevisionForDisplay(entry)),
        };

        return new Response(JSON.stringify(payload, null, 2), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="${tenantId}-offboarding-export-${Date.now()}.json"`,
                'Cache-Control': 'no-store',
            },
        });
    } catch (e) {
        return err('Failed to generate offboarding export: ' + e.message, 500);
    }
}

/**
 * POST /api/partner/tenants/:tenantId/offboard
 */
export async function handlePartnerTenantOffboard(request, env, tenantId, ctx) {
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    const quotaError = await enforcePartnerMutationQuota(env, tenantId, 'partner:offboarding', 3);
    if (quotaError) {
        return quotaError;
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return err('Invalid JSON body');
    }

    const expectedPhrase = `OFFBOARD ${tenantId}`;
    const providedPhrase = String(body?.confirmPhrase || '').trim();
    const consent = body?.consent === true;
    const purgeSkipped = body?.purgeSkipped !== false;
    const exportAcknowledged = body?.exportAcknowledged === true;

    if (!consent) {
        return err('Explicit consent is required to offboard this tenant.', 400);
    }
    if (providedPhrase.toUpperCase() !== expectedPhrase.toUpperCase()) {
        return err(`Confirmation phrase mismatch. Type "${expectedPhrase}" to continue.`, 400);
    }

    const auditActor =
        request.headers.get('X-Actor-Email') ||
        request.headers.get('X-Admin-Actor') ||
        'partner';

    const nowIso = new Date().toISOString();
    const eventRecord = {
        tenantId,
        consent,
        exportAcknowledged,
        purgeSkipped,
        actor: auditActor,
        confirmPhrase: expectedPhrase,
        requestedAt: nowIso,
        source: 'partner-portal',
        action: purgeSkipped ? 'offboarding_staged' : 'offboarding_executed',
    };

    try {
        await env?.KV_ANALYTICS?.put?.(
            `tenant-offboarding:${tenantId}:${Date.now()}`,
            JSON.stringify(eventRecord),
            { expirationTtl: 60 * 60 * 24 * 30 }
        );
    } catch {
        // Non-fatal for offboarding execution.
    }

    try {
        const existing = await loadConfig(env, tenantId).catch(() => null);
        if (existing && typeof existing === 'object') {
            existing.lifecycle = existing.lifecycle || {};
            existing.lifecycle.offboarding = {
                status: purgeSkipped ? 'staged' : 'executed',
                requestedAt: nowIso,
                consent,
                exportAcknowledged,
                purgeSkipped,
                actor: auditActor,
            };
            await saveConfig(env, tenantId, existing);
            scheduleAuditRevision(env, tenantId, existing, ctx, {
                audit: {
                    source: 'partner-portal',
                    scope: 'offboarding',
                    actor: auditActor,
                },
            });
        }
    } catch {
        // Continue with deactivation even if lifecycle note persistence fails.
    }

    if (!purgeSkipped) {
        await unregisterTenant(env, tenantId);
    }

    return json({
        ok: true,
        tenantId,
        status: purgeSkipped ? 'staged' : 'deactivated',
        purgeSkipped,
        exportAcknowledged,
        message: purgeSkipped
            ? `Offboarding staged for tenant '${tenantId}'. Data purge skipped by operator choice.`
            : `Tenant '${tenantId}' deactivated after explicit consent confirmation.`,
    });
}

/**
 * POST /api/partner/tenants/:tenantId/incident-notification
 * Accepts incident context and returns sanitized payload with vendor
 * infrastructure references removed before email delivery.
 */
export async function handlePartnerIncidentNotification(request, env, tenantId) {
    if (!requirePartnerAuth(request, env)) {return err('Unauthorized', 401);}
    if (!tenantId) {return err('tenantId is required');}

    let body = {};
    try {
        body = (await request.json()) || {};
    } catch {
        return err('Invalid JSON body');
    }

    const tenant = await resolveTenantContextForSite(env, tenantId).catch(() => null);
    if (!tenant) {
        return err('Tenant not found', 404);
    }

    const quotaError = await enforcePartnerMutationQuota(
        env,
        tenantId,
        'partner:incident:notify',
        2
    );
    if (quotaError) {
        return quotaError;
    }

    const rawSubject = String(body.subject || 'Service incident update').trim();
    const rawMessage = String(body.message || '').trim();
    const safeSubject = sanitizeIncidentVendorInfrastructure(rawSubject);
    const safeMessage = sanitizeIncidentVendorInfrastructure(rawMessage);
    const support = resolveSupportExperienceLinks(tenant.config || {}, resolveBrand(env, tenant));

    if (!safeMessage) {
        return err('message is required');
    }

    const incidentEmail = {
        to: support.supportEmail || tenant?.config?.operations?.alertEmail || '',
        subject: safeSubject,
        text: safeMessage,
        statusPageUrl: support.statusPageUrl || '',
        incidentReportingUrl: support.incidentReportingUrl || '',
    };

    return json(
        {
            ok: true,
            tenantId,
            redacted: incidentEmail,
            redactionApplied: safeSubject !== rawSubject || safeMessage !== rawMessage,
        },
        200,
        { 'Cache-Control': 'no-store' }
    );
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
    const payload = buildSlaDashboardPayload(env, tenant, tenant?.siteId || '');
    const supportUrls = payload.support || {};

    // Lightweight health probe (KV availability - non-blocking)
    let storageStatus = 'operational';
    try {
        await env.KV_ANALYTICS?.get('__sla_probe__');
    } catch {
        storageStatus = 'degraded';
    }

    const serviceStatus =
        payload.environment === 'sandbox' ? 'sandbox' : storageStatus;

    return json({
        ...payload,
        serviceStatus,
        ...(supportUrls.statusPageUrl ? { statusPageUrl: supportUrls.statusPageUrl } : {}),
        ...(supportUrls.incidentReportingUrl ? { incidentReportingUrl: supportUrls.incidentReportingUrl } : {}),
        timestamp: new Date().toISOString(),
    });
}

