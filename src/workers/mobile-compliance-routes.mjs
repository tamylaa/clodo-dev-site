/**
 * Mobile & Compliance Routes
 *
 * Handles partner-branded mobile surfaces (PWA web app manifest, mobile meta
 * tags) and compliance/data-residency endpoints (audit log export, DPA posture,
 * data residency declaration).  All responses are vendor-neutral — partner
 * config drives every identity field.
 *
 * Routes (wired in index-notification.mjs):
 *   GET  /manifest.webmanifest                  → tenant PWA manifest (JSON)
 *   GET  /api/mobile/config                     → mobile config summary (auth required)
 *   GET  /api/compliance/data-residency         → declared residency posture (auth)
 *   GET  /api/compliance/audit-export           → SIEM-compatible audit log export (auth)
 *   GET  /api/compliance/dpa-status             → DPA / security posture summary (auth)
 *
 * Auth: Bearer ADMIN_TOKEN (or PARTNER_TOKEN) for all /api/* routes.
 *       /manifest.webmanifest is public (used by browsers installing the PWA).
 */

import { requirePartnerAuth } from './partner-routes.mjs';
import { loadConfig, listConfigRevisions } from '@internal/cloudflare-wl-platform/config';
import { listAllTenants } from '@internal/cloudflare-wl-platform/tenancy';
import { DATA_RESIDENCY_REGION_VALUES } from '../config/mobile.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const JSON_CT = { 'Content-Type': 'application/json; charset=utf-8' };
const MANIFEST_CT = { 'Content-Type': 'application/manifest+json; charset=utf-8' };

function json(data, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: JSON_CT });
}

function err(message, status = 400) {
    return json({ ok: false, error: message }, status);
}

/** Resolve tenantId from query string with a safe fallback to env default. */
function resolveTenant(request, env) {
    const url = new URL(request.url);
    return url.searchParams.get('tenantId') || env.DEFAULT_TENANT_ID || '';
}

// ─────────────────────────────────────────────────────────────────────────────
// PWA Web App Manifest
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /manifest.webmanifest
 *
 * Generates a partner-branded Web App Manifest from the tenant's `mobile`
 * config section.  Falls back to the `branding` section for name / colors when
 * `mobile` fields are empty.  Public — no auth required.
 */
export async function handlePwaManifest(request, env) {
    const tenantId = resolveTenant(request, env);
    const config = tenantId ? await loadConfig(env, tenantId) : null;
    // Only use resolved brand values when a tenant config is present; otherwise
    // the platform defaults in resolveBrand() would mask the 'App' last-resort
    // fallback that browsers expect from an unconfigured manifest route.
    const brand = config ? resolveBrand(env, { config }) : {};
    const mobile = config?.mobile || {};

    const name = mobile.pwaName || brand.productName || 'App';
    const shortName = mobile.pwaShortName || name.slice(0, 12);
    const themeColor = mobile.pwaThemeColor || brand.primaryColor || '#3b82f6';
    const bgColor = mobile.pwaBackgroundColor || '#ffffff';
    const displayMode = mobile.pwaDisplayMode || 'standalone';
    const orientation = mobile.pwaOrientation || 'any';
    const startUrl = mobile.pwaStartUrl || '/';
    const scope = mobile.pwaScope || '/';
    const description = mobile.pwaDescription || brand.tagline || '';

    const icons = [];
    if (mobile.pwaIconUrl192) {
        icons.push({ src: mobile.pwaIconUrl192, sizes: '192x192', type: 'image/png' });
    }
    if (mobile.pwaIconUrl512) {
        icons.push({
            src: mobile.pwaIconUrl512,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable any',
        });
    }
    // Always include a fallback favicon as a minimal icon if no app icons configured
    if (icons.length === 0 && brand.faviconUrl) {
        icons.push({ src: brand.faviconUrl, sizes: 'any', type: 'image/png' });
    }

    const manifest = {
        name,
        short_name: shortName,
        theme_color: themeColor,
        background_color: bgColor,
        display: displayMode,
        orientation,
        start_url: startUrl,
        scope,
        ...(description && { description }),
        ...(icons.length > 0 && { icons }),
    };

    return new Response(JSON.stringify(manifest, null, 2), {
        status: 200,
        headers: {
            ...MANIFEST_CT,
            'Cache-Control': 'public, max-age=3600',
        },
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Mobile Config Summary
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/mobile/config?tenantId=...
 *
 * Returns the tenant's mobile config summary for partner admin UIs.
 * Auth required.
 */
export async function handleMobileConfig(request, env) {
    if (!requirePartnerAuth(request, env)) {
        return err('Unauthorized', 401);
    }

    const tenantId = resolveTenant(request, env);
    if (!tenantId) return err('tenantId required', 400);

    const config = await loadConfig(env, tenantId);
    const mobile = config?.mobile || {};
    const brand = resolveBrand(env, { config });

    return json({
        ok: true,
        tenantId,
        platform: mobile.platform || 'none',
        pwaEnabled: Boolean(mobile.pwaEnabled),
        pwaName: mobile.pwaName || brand.productName || '',
        pwaShortName: mobile.pwaShortName || '',
        pwaThemeColor: mobile.pwaThemeColor || brand.primaryColor || '',
        pwaBackgroundColor: mobile.pwaBackgroundColor || '',
        pwaDisplayMode: mobile.pwaDisplayMode || 'standalone',
        pwaIconUrl192: mobile.pwaIconUrl192 || '',
        pwaIconUrl512: mobile.pwaIconUrl512 || '',
        appleWebAppCapable: Boolean(mobile.appleWebAppCapable),
        appleWebAppTitle: mobile.appleWebAppTitle || mobile.pwaName || brand.productName || '',
        pushSenderName: mobile.pushSenderName || '',
        appStoreId: mobile.appStoreId || '',
        playStoreId: mobile.playStoreId || '',
        appStoreDeveloper: mobile.appStoreDeveloper || '',
        notes: mobile.notes || '',
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Data Residency Declaration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/compliance/data-residency?tenantId=...
 *
 * Returns the tenant's elected data residency region and enforcement state.
 * Auth required.
 */
export async function handleDataResidency(request, env) {
    if (!requirePartnerAuth(request, env)) {
        return err('Unauthorized', 401);
    }

    const tenantId = resolveTenant(request, env);
    if (!tenantId) return err('tenantId required', 400);

    const config = await loadConfig(env, tenantId);
    const compliance = config?.compliance || {};

    const region = compliance.dataResidencyRegion || 'global';
    const validRegions = DATA_RESIDENCY_REGION_VALUES;

    return json({
        ok: true,
        tenantId,
        dataResidencyRegion: validRegions.includes(region) ? region : 'global',
        dataResidencyEnforced: Boolean(compliance.dataResidencyEnforced),
        dataResidencyNotes: compliance.dataResidencyNotes || '',
        // Instructs downstream infra whether to restrict KV/DO writes to the
        // declared region.  When enforced=false, this is contractual only.
        requiresInfraEnforcement: Boolean(compliance.dataResidencyEnforced),
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Audit Log Export (SIEM-compatible)
// ─────────────────────────────────────────────────────────────────────────────

/** Serialize one revision entry as a CEF v0 string. */
function toCEF(entry, tenantId) {
    const ts = entry.createdAtMs ? Math.floor(entry.createdAtMs / 1000) : 0;
    const severity = entry.validation?.valid === false ? 5 : 1;
    const name = entry.reason ? entry.reason.replace(/\s+/g, '_') : 'config_change';
    const ext = [
        `rt=${ts}`,
        `suser=${entry.actor || 'system'}`,
        `suid=${tenantId}`,
        `outcome=${entry.validation?.valid !== false ? 'success' : 'failure'}`,
        `act=${entry.source || 'config-loader'}`,
        `cs1Label=changedPaths`,
        `cs1=${(entry.changedPaths || []).join(',')}`,
        entry.scope ? `cs2Label=scope\ncs2=${entry.scope}` : '',
    ]
        .filter(Boolean)
        .join(' ');
    return `CEF:0|VisibilityAnalytics|ConfigAudit|1.0|${entry.revisionId || ''}|${name}|${severity}|${ext}`;
}

/**
 * GET /api/compliance/audit-export?tenantId=...&format=jsonl|cef&limit=100&since=ISO
 *
 * Exports config audit log in SIEM-compatible format (JSONL or CEF).
 * Auth required.  Gated by compliance.auditLogExportEnabled.
 */
export async function handleAuditExport(request, env) {
    if (!requirePartnerAuth(request, env)) {
        return err('Unauthorized', 401);
    }

    const url = new URL(request.url);
    const tenantId = url.searchParams.get('tenantId') || env.DEFAULT_TENANT_ID || '';
    if (!tenantId) return err('tenantId required', 400);

    const config = await loadConfig(env, tenantId);
    const compliance = config?.compliance || {};

    if (!compliance.auditLogExportEnabled) {
        return err('Audit log export is not enabled for this tenant', 403);
    }

    const format = (url.searchParams.get('format') || compliance.auditLogSiemFormat || 'jsonl').toLowerCase();
    const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit')) || 100), 500);
    const since = url.searchParams.get('since') ? Date.parse(url.searchParams.get('since')) : 0;

    const revisions = await listConfigRevisions(env, tenantId, { limit });
    const filtered = since
        ? revisions.filter((r) => (r.createdAtMs || 0) >= since)
        : revisions;

    if (format === 'cef') {
        const lines = filtered.map((r) => toCEF(r, tenantId)).join('\n');
        return new Response(lines, {
            status: 200,
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Content-Disposition': `attachment; filename="audit-${tenantId}-${Date.now()}.cef"`,
                'Cache-Control': 'no-store',
            },
        });
    }

    // Default: JSONL (one JSON object per line — Splunk/Datadog/BigQuery friendly)
    const lines = filtered
        .map((r) => JSON.stringify({ tenantId, ...r }))
        .join('\n');

    return new Response(lines, {
        status: 200,
        headers: {
            'Content-Type': 'application/x-ndjson; charset=utf-8',
            'Content-Disposition': `attachment; filename="audit-${tenantId}-${Date.now()}.jsonl"`,
            'Cache-Control': 'no-store',
        },
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// DPA & Security Posture
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/compliance/dpa-status?tenantId=...
 *
 * Returns the partner's DPA status and security posture evidence links for
 * use in sales cycles (all gated; NDA conditions captured in certificationNotes).
 * Auth required.
 */
export async function handleDpaStatus(request, env) {
    if (!requirePartnerAuth(request, env)) {
        return err('Unauthorized', 401);
    }

    const tenantId = resolveTenant(request, env);
    if (!tenantId) return err('tenantId required', 400);

    const config = await loadConfig(env, tenantId);
    const compliance = config?.compliance || {};

    // Only expose URLs that are non-empty to avoid surfacing unconfigured vendor defaults
    const posture = {};
    if (compliance.dpaUrl) posture.dpaUrl = compliance.dpaUrl;
    if (compliance.dpaVersion) posture.dpaVersion = compliance.dpaVersion;
    if (compliance.dpaAcceptedAt) posture.dpaAcceptedAt = compliance.dpaAcceptedAt;
    if (compliance.privacyPolicyUrl) posture.privacyPolicyUrl = compliance.privacyPolicyUrl;
    if (compliance.securityPostureUrl) posture.securityPostureUrl = compliance.securityPostureUrl;
    if (compliance.penTestReportUrl) posture.penTestReportUrl = compliance.penTestReportUrl;
    if (compliance.soc2ReportUrl) posture.soc2ReportUrl = compliance.soc2ReportUrl;
    if (compliance.certificationNotes) posture.certificationNotes = compliance.certificationNotes;

    return json({
        ok: true,
        tenantId,
        dpaConfigured: Boolean(compliance.dpaUrl),
        auditLogExportEnabled: Boolean(compliance.auditLogExportEnabled),
        auditLogSiemFormat: compliance.auditLogSiemFormat || 'jsonl',
        auditLogRetentionDays: Number(compliance.auditLogRetentionDays) || 90,
        dataResidencyRegion: compliance.dataResidencyRegion || 'global',
        incidentNotificationEmail: compliance.incidentNotificationEmail || '',
        posture,
        notes: compliance.notes || '',
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Aggregate Compliance Summary (partner-level, all tenants)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/compliance/summary
 *
 * Returns a compliance posture rollup across all managed tenants:
 * which have DPA configured, which have audit export enabled, which
 * have elected non-global data residency.  Auth required.
 */
export async function handleComplianceSummary(request, env) {
    if (!requirePartnerAuth(request, env)) {
        return err('Unauthorized', 401);
    }

    const tenants = await listAllTenants(env).catch(() => []);
    const results = await Promise.all(
        tenants.map(async (tenantId) => {
            const config = await loadConfig(env, tenantId).catch(() => null);
            const compliance = config?.compliance || {};
            return {
                tenantId,
                dpaConfigured: Boolean(compliance.dpaUrl),
                auditLogExportEnabled: Boolean(compliance.auditLogExportEnabled),
                dataResidencyRegion: compliance.dataResidencyRegion || 'global',
                dataResidencyEnforced: Boolean(compliance.dataResidencyEnforced),
            };
        })
    );

    return json({
        ok: true,
        tenantCount: tenants.length,
        dpaConfiguredCount: results.filter((r) => r.dpaConfigured).length,
        auditExportEnabledCount: results.filter((r) => r.auditLogExportEnabled).length,
        nonGlobalResidencyCount: results.filter((r) => r.dataResidencyRegion !== 'global').length,
        tenants: results,
    });
}
