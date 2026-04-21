import { getDeployMode, resolveTenantContextForSite } from '@internal/cloudflare-wl-platform/tenancy';
import { TTL } from '../config/ttl.mjs';
import {
    acquireExtractionLock,
    buildCockpitVariantKey,
    releaseExtractionLock,
} from '../workers/cockpit-extraction-state.mjs';

export function extractDomainFromSiteUrl(siteUrl) {
    if (!siteUrl) {
        return '';
    }

    return String(siteUrl)
        .trim()
        .replace(/^sc-domain:/i, '')
        .replace(/^https?:\/\//i, '')
        .split('/')[0]
        .split(':')[0]
        .toLowerCase();
}

export async function resolveTenantContextForSiteUrl(env, siteUrl, fallbackTenant = null) {
    const domain = extractDomainFromSiteUrl(siteUrl);
    if (!domain || !env) {
        return fallbackTenant;
    }

    try {
        const deployMode = getDeployMode(env);
        if (deployMode !== 'saas') {
            return fallbackTenant || (await resolveTenantContextForSite(env, domain));
        }

        const kv = env.KV_CONFIG || env.KV_ANALYTICS;
        const mappedSiteId = kv ? await kv.get(`tenant-map:${domain}`) : null;
        const siteId = mappedSiteId || domain;
        return await resolveTenantContextForSite(env, siteId);
    } catch {
        return fallbackTenant;
    }
}

export async function mirrorConsolidatedDataToTenant(env, tenant, consolidatedData, options = {}) {
    if (!env?.KV_ANALYTICS || !tenant?.kvPut || !consolidatedData) {
        return false;
    }

    const metadata =
        consolidatedData.metadata && typeof consolidatedData.metadata === 'object'
            ? { ...consolidatedData.metadata }
            : {};

    metadata.selectedSiteUrl = options.siteUrl || metadata.selectedSiteUrl || null;
    metadata.mirroredAt = new Date().toISOString();
    metadata.mirroredFrom = options.source || 'user-workspace';
    metadata.days = Number.isFinite(Number(options.days)) ? Number(options.days) : metadata.days;

    await tenant.kvPut(
        'latest-consolidated',
        JSON.stringify({
            ...consolidatedData,
            metadata,
        }),
        { expirationTtl: TTL.CONSOLIDATED_DATA }
    );

    return true;
}

export async function scheduleTenantAnalysisSync(ctx, env, tenant, options = {}) {
    if (!ctx?.waitUntil || !env || !tenant?.siteId || !options.siteUrl) {
        return false;
    }

    const lockPrefix = `tenant-sync:${tenant.siteId}`;
    const variantKey = buildCockpitVariantKey(options.siteUrl, options.days || 90);
    const lock = await acquireExtractionLock(env, lockPrefix, variantKey, {
        source: options.source || 'user-tenant-sync',
        tenantSiteId: tenant.siteId,
        siteUrl: options.siteUrl,
        days: options.days || 90,
    });

    if (!lock.acquired) {
        return false;
    }

    ctx.waitUntil(
        (async () => {
            try {
                const { createAnalyticsOrchestrator } = await import('../ai/analytics-orchestrator.mjs');
                const orchestrator = createAnalyticsOrchestrator(env, tenant.config, tenant);
                await orchestrator.executeWorkflow('analysis-only', {
                    siteUrl: options.siteUrl,
                    days: options.days || 90,
                });
            } finally {
                await releaseExtractionLock(env, lockPrefix, variantKey, lock.token);
            }
        })()
    );

    return true;
}