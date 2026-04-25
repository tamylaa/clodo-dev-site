/**
 * Partner Routes — Unit Tests
 *
 * Covers: requirePartnerAuth, handlePartnerPortal, handlePartnerListTenants,
 * handlePartnerGetTenantDetails, handlePartnerUpdateTenantBranding,
 * handlePartnerGetTenantUsage, handlePartnerSandboxToggle,
 * handlePartnerUsageRollup, handleSlaStatus.
 *
 * Heavy dependencies (tenant-context, config-loader, ai-meter) are mocked
 * via vi.mock so tests are self-contained.
 */

import { describe, it, expect, vi } from 'vitest';

// ── Module mocks (hoisted) ───────────────────────────────────────────────────

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
    listAllTenants: vi.fn(async () => ['tenant-alpha', 'tenant-beta']),
    unregisterTenant: vi.fn(async () => { }),
    resolveTenantContextForSite: vi.fn(async (_env, siteId) => ({
        siteId,
        domain: siteId + '.example.com',
        displayName: siteId,
        config: {
            branding: { productName: 'Alpha', productTagline: 'tagline' },
            domainControl: {
                docsUrl: 'https://docs.example.com',
                helpCenterUrl: '',
                supportPortalUrl: '',
                supportEmail: 'support@example.com',
                statusPageUrl: 'https://status.example.com',
                incidentReportingUrl: '',
                onboardingUrl: '',
            },
            operations: {
                environment: 'production',
                slaUptimeTarget: 99.9,
                slaResponseTimeMs: 3000,
                maintenanceWindowCron: '',
                alertEmail: '',
            },
            tenantIsolation: { organizationId: 'org-1' },
        },
    })),
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
    verifyAdminToken: vi.fn((auth, env) => auth === 'Bearer ' + (env?.ADMIN_TOKEN || 'admin-secret')),
}));

vi.mock('@internal/cloudflare-wl-platform/config', () => {
    const store = {};
    return {
        loadConfig: vi.fn(async (env, siteId) => store[siteId] || { branding: {}, domainControl: {}, operations: {} }),
        saveConfig: vi.fn(async (env, siteId, config) => { store[siteId] = config; }),
        scheduleAuditRevision: vi.fn(),
        listConfigRevisions: vi.fn(async (_env, _siteId, _opts = {}) => [
            {
                revisionId: 'rev-001',
                scope: 'domain-control',
                actor: 'ops@example.com',
                createdAtMs: Date.now(),
                createdAt: new Date().toISOString(),
            },
        ]),
        restoreConfigRevision: vi.fn(async (_env, _siteId, revisionId, options = {}) => ({
            revision: {
                revisionId,
                scope: 'domain-control',
                actor: 'ops@example.com',
                createdAtMs: Date.now(),
            },
            validation: { valid: true, warnings: [], restoreMode: options.restoreMode || 'before' },
        })),
        sanitizeConfigRevisionForDisplay: vi.fn((entry) => entry),
    };
});

vi.mock('../../src/tenancy/ai-meter.mjs', () => ({
    createAIMeter: vi.fn(() => ({
        getSummary: vi.fn(async () => ({ period: '2026-04', calls: 12, tokens: 4500 })),
        getUsage: vi.fn(async () => ({ calls: 12, tokens: 4500 })),
    })),
}));

vi.mock('../../src/tenancy/domain-automation-orchestrator.mjs', () => ({
    collectDomainAutomationStates: vi.fn(async (_env, siteIds) =>
        siteIds.map((siteId) => ({
            siteId,
            lastCheckedAt: '',
            lastObserved: {
                domainStatus: 'unconfigured',
                sslStatus: 'unconfigured',
                emailAuthStatus: 'unconfigured',
            },
        }))
    ),
    summarizeDomainObservability: vi.fn(() => ({
        domainStatus: {
            unconfigured: 2,
            pending_dns: 0,
            provisioning: 0,
            active: 0,
            error: 0,
            other: 0,
        },
        sslStatus: {
            unconfigured: 2,
            pending_dns: 0,
            provisioning: 0,
            active: 0,
            error: 0,
            other: 0,
        },
        emailAuthStatus: {
            unconfigured: 2,
            pending_dns: 0,
            verifying: 0,
            active: 0,
            error: 0,
            other: 0,
        },
        staleness: {
            fresh: 0,
            warming: 0,
            stale: 0,
            critical: 0,
            never_checked: 2,
        },
    })),
}));

// ── Import after mocks ───────────────────────────────────────────────────────
import {
    requirePartnerAuth,
    handlePartnerPortal,
    handlePartnerListTenants,
    handlePartnerGetTenantDetails,
    handlePartnerUpdateTenantBranding,
    handlePartnerGetTenantUsage,
    handlePartnerSandboxToggle,
    handlePartnerUsageRollup,
    handlePartnerTenantConfigHistory,
    handlePartnerTenantConfigRollback,
    handlePartnerTenantOffboardingExport,
    handlePartnerTenantOffboard,
    handlePartnerIncidentNotification,
    handleSlaStatus,
} from '../../src/workers/routes/partner-routes.mjs';
import {
    saveConfig,
    scheduleAuditRevision,
    restoreConfigRevision,
    listConfigRevisions,
} from '@internal/cloudflare-wl-platform/config';
import { resolveTenantContextForSite, unregisterTenant } from '@internal/cloudflare-wl-platform/tenancy';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
    return {
        ADMIN_TOKEN: 'admin-secret',
        KV_ANALYTICS: { get: async () => null, put: async () => { } },
        KV_CONFIG: { get: async () => null, put: async () => { } },
        ...overrides,
    };
}

function authedReq(path = '/', method = 'GET', body = null, token = 'admin-secret') {
    const opts = {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    };
    if (body) { opts.body = JSON.stringify(body); }
    return new Request('https://app.example.com' + path, opts);
}

// ── requirePartnerAuth ───────────────────────────────────────────────────────

describe('requirePartnerAuth', () => {
    it('returns true with valid ADMIN_TOKEN', () => {
        const req = authedReq('/');
        expect(requirePartnerAuth(req, makeEnv())).toBe(true);
    });

    it('returns false for wrong token', () => {
        const req = authedReq('/', 'GET', null, 'bad-token');
        expect(requirePartnerAuth(req, makeEnv())).toBe(false);
    });

    it('returns false when no Authorization header', () => {
        const req = new Request('https://app.example.com/');
        expect(requirePartnerAuth(req, makeEnv())).toBe(false);
    });

    it('prefers PARTNER_TOKEN over ADMIN_TOKEN when set', () => {
        const env = makeEnv({ PARTNER_TOKEN: 'partner-tok' });
        const good = authedReq('/', 'GET', null, 'partner-tok');
        const bad = authedReq('/', 'GET', null, 'admin-secret');
        expect(requirePartnerAuth(good, env)).toBe(true);
        expect(requirePartnerAuth(bad, env)).toBe(false);
    });

    it('PARTNER_TOKEN comparison is length-sensitive', () => {
        const env = makeEnv({ PARTNER_TOKEN: 'tok' });
        const req = authedReq('/', 'GET', null, 'tok-extra');
        expect(requirePartnerAuth(req, env)).toBe(false);
    });
});

// ── handlePartnerPortal ──────────────────────────────────────────────────────

describe('handlePartnerPortal', () => {
    it('returns 200 HTML with X-Frame-Options: DENY', async () => {
        const req = new Request('https://app.example.com/partner/admin');
        const res = await handlePartnerPortal(req, makeEnv(), null);
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toContain('text/html');
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
        const body = await res.text();
        expect(body).toContain('<!DOCTYPE html>');
        expect(body).toContain('Partner Admin');
    });

    it('has Cache-Control: no-store', async () => {
        const req = new Request('https://app.example.com/partner/admin');
        const res = await handlePartnerPortal(req, makeEnv(), null);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
    });
});

// ── handlePartnerListTenants ─────────────────────────────────────────────────

describe('handlePartnerListTenants', () => {
    it('returns tenant list with branding and operations', async () => {
        const req = authedReq('/api/partner/tenants');
        const res = await handlePartnerListTenants(req, makeEnv());
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(Array.isArray(body.tenants)).toBe(true);
        expect(body.tenants.length).toBeGreaterThan(0);
        const t = body.tenants[0];
        expect(t).toHaveProperty('branding');
        expect(t).toHaveProperty('operations');
        expect(t).toHaveProperty('onboardingChecklist');
        expect(t).toHaveProperty('certificateGate');
        expect(t.operations).toHaveProperty('environment');
        expect(t.operations).toHaveProperty('slaUptimeTarget');
    });

    it('returns 401 for unauthenticated request', async () => {
        const req = new Request('https://app.example.com/api/partner/tenants');
        const res = await handlePartnerListTenants(req, makeEnv());
        expect(res.status).toBe(401);
    });

    it('resolves partner branding from split domain layers when legacy domainControl is absent', async () => {
        resolveTenantContextForSite.mockImplementationOnce(async (_env, siteId) => ({
            siteId,
            domain: 'tenant-alpha.example.com',
            displayName: 'Tenant Alpha',
            config: {
                branding: { productName: 'Alpha', productTagline: 'tagline' },
                domainRouting: {
                    appHostname: 'app.clientbrand.com',
                    appOrigin: 'https://app.clientbrand.com',
                    domainStatus: 'active',
                    sslStatus: 'active',
                },
                domainBranding: {
                    docsUrl: 'https://docs.clientbrand.com',
                    statusPageUrl: 'https://status.clientbrand.com',
                },
                operations: {
                    environment: 'production',
                    slaUptimeTarget: 99.9,
                    slaResponseTimeMs: 3000,
                },
            },
        }));

        const req = authedReq('/api/partner/tenants');
        const res = await handlePartnerListTenants(req, makeEnv());
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(body.tenants[0].branding.appHostname).toBe('app.clientbrand.com');
        expect(body.tenants[0].branding.docsUrl).toBe('https://docs.clientbrand.com');
        expect(body.tenants[0].branding.statusPageUrl).toBe('https://status.clientbrand.com');
    });
});

// ── handlePartnerGetTenantDetails ────────────────────────────────────────────

describe('handlePartnerGetTenantDetails', () => {
    it('returns 200 with tenant detail for known tenant', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha');
        const res = await handlePartnerGetTenantDetails(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.tenant.id).toBe('tenant-alpha');
        expect(body.tenant.branding.docsUrl).toBe('https://docs.example.com');
        expect(body.tenant.operations.slaUptimeTarget).toBe(99.9);
        expect(body.tenant.onboardingChecklist).toBeDefined();
        expect(body.tenant.certificateGate).toBeDefined();
    });

    it('returns 400 when tenantId is missing', async () => {
        const req = authedReq('/api/partner/tenants/');
        const res = await handlePartnerGetTenantDetails(req, makeEnv(), '');
        expect(res.status).toBe(400);
    });

    it('returns 401 for unauthenticated request', async () => {
        const req = new Request('https://app.example.com/api/partner/tenants/foo');
        const res = await handlePartnerGetTenantDetails(req, makeEnv(), 'foo');
        expect(res.status).toBe(401);
    });
});

// ── handlePartnerUpdateTenantBranding ────────────────────────────────────────

describe('handlePartnerUpdateTenantBranding', () => {
    it('updates allowed branding fields and returns 200', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/branding', 'PATCH', {
            branding: { productName: 'New Name' },
            domainControl: { statusPageUrl: 'https://status.partner.com', onboardingUrl: 'https://start.partner.com' },
        });
        const res = await handlePartnerUpdateTenantBranding(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.branding).toBeDefined();
        expect(saveConfig).toHaveBeenCalledWith(
            expect.anything(),
            'tenant-alpha',
            expect.objectContaining({
                domainControl: expect.objectContaining({
                    statusPageUrl: 'https://status.partner.com',
                    onboardingUrl: 'https://start.partner.com',
                }),
                domainRouting: expect.any(Object),
                domainBranding: expect.objectContaining({
                    statusPageUrl: 'https://status.partner.com',
                    onboardingUrl: 'https://start.partner.com',
                }),
            })
        );
    });

    it('calls scheduleAuditRevision with provided ctx', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/branding', 'PATCH', { branding: { productName: 'Ctx Brand' } });
        const ctx = { waitUntil: vi.fn() };
        await handlePartnerUpdateTenantBranding(req, makeEnv(), 'tenant-alpha', ctx);
        expect(scheduleAuditRevision).toHaveBeenCalledWith(
            expect.anything(),
            'tenant-alpha',
            expect.anything(),
            ctx,
            expect.objectContaining({ audit: expect.objectContaining({ source: 'partner-portal', scope: 'branding' }) })
        );
    });

    it('returns 400 for invalid JSON', async () => {
        const req = new Request('https://app.example.com/api/partner/tenants/t/branding', {
            method: 'PATCH',
            headers: { Authorization: 'Bearer admin-secret', 'Content-Type': 'application/json' },
            body: 'not-json',
        });
        const res = await handlePartnerUpdateTenantBranding(req, makeEnv(), 't');
        expect(res.status).toBe(400);
    });

    it('returns 401 for unauthenticated request', async () => {
        const req = new Request('https://app.example.com/api/partner/tenants/t/branding', {
            method: 'PATCH',
            body: JSON.stringify({ branding: {} }),
        });
        const res = await handlePartnerUpdateTenantBranding(req, makeEnv(), 't');
        expect(res.status).toBe(401);
    });
});

// ── handlePartnerGetTenantUsage ──────────────────────────────────────────────

describe('handlePartnerGetTenantUsage', () => {
    it('returns usage summary for a tenant', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/usage');
        const res = await handlePartnerGetTenantUsage(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.usage).toBeDefined();
        expect(body.usage.calls).toBe(12);
    });

    it('returns 401 for unauthenticated request', async () => {
        const req = new Request('https://app.example.com/api/partner/tenants/t/usage');
        const res = await handlePartnerGetTenantUsage(req, makeEnv(), 't');
        expect(res.status).toBe(401);
    });
});

// ── handlePartnerSandboxToggle ───────────────────────────────────────────────

describe('handlePartnerSandboxToggle', () => {
    it('switches production tenant to sandbox', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/sandbox', 'POST', {
            environment: 'sandbox',
        });
        const res = await handlePartnerSandboxToggle(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.environment).toBe('sandbox');
    });

    it('calls scheduleAuditRevision with provided ctx', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/sandbox', 'POST', { environment: 'production' });
        const ctx = { waitUntil: vi.fn() };
        await handlePartnerSandboxToggle(req, makeEnv(), 'tenant-alpha', ctx);
        expect(scheduleAuditRevision).toHaveBeenCalledWith(
            expect.anything(),
            'tenant-alpha',
            expect.anything(),
            ctx,
            expect.objectContaining({ audit: expect.objectContaining({ source: 'partner-portal', scope: 'sandbox-toggle' }) })
        );
    });

    it('switches sandbox tenant to production', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/sandbox', 'POST', {
            environment: 'production',
        });
        const res = await handlePartnerSandboxToggle(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.environment).toBe('production');
    });

    it('returns 400 for invalid environment value', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/sandbox', 'POST', {
            environment: 'staging',
        });
        const res = await handlePartnerSandboxToggle(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(400);
    });

    it('returns 401 for unauthenticated request', async () => {
        const req = new Request('https://app.example.com/api/partner/tenants/t/sandbox', {
            method: 'POST',
            body: JSON.stringify({ environment: 'sandbox' }),
        });
        const res = await handlePartnerSandboxToggle(req, makeEnv(), 't');
        expect(res.status).toBe(401);
    });
});

// ── handlePartnerUsageRollup ─────────────────────────────────────────────────

describe('handlePartnerUsageRollup', () => {
    it('returns aggregated usage across tenants', async () => {
        const req = authedReq('/api/partner/usage-rollup');
        const res = await handlePartnerUsageRollup(req, makeEnv());
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(typeof body.totalTenants).toBe('number');
        expect(typeof body.totalAiCalls).toBe('number');
        expect(body.totalTenants).toBe(2); // 2 mock tenants
        expect(body.observability).toBeDefined();
        expect(body.observability.staleness.never_checked).toBe(2);
    });

    it('returns 401 for unauthenticated request', async () => {
        const req = new Request('https://app.example.com/api/partner/usage-rollup');
        const res = await handlePartnerUsageRollup(req, makeEnv());
        expect(res.status).toBe(401);
    });
});

// ── Config history + rollback ───────────────────────────────────────────────

describe('handlePartnerTenantConfigHistory', () => {
    it('returns sanitized config revisions', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/config-history?limit=20');
        const res = await handlePartnerTenantConfigHistory(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.count).toBe(1);
        expect(body.revisions[0].revisionId).toBe('rev-001');
        expect(listConfigRevisions).toHaveBeenCalled();
    });
});

describe('handlePartnerTenantConfigRollback', () => {
    it('rolls back a tenant revision', async () => {
        const req = authedReq(
            '/api/partner/tenants/tenant-alpha/config-history/rev-001/rollback',
            'POST',
            { restoreMode: 'before' }
        );
        const res = await handlePartnerTenantConfigRollback(req, makeEnv(), 'tenant-alpha', 'rev-001');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.revisionId).toBe('rev-001');
        expect(restoreConfigRevision).toHaveBeenCalled();
    });
});

// ── Offboarding export + consent gate ───────────────────────────────────────

describe('offboarding endpoints', () => {
    it('returns downloadable export payload', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/offboarding-export');
        const res = await handlePartnerTenantOffboardingExport(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Disposition')).toContain('offboarding-export');
        const body = await res.json();
        expect(body.tenantId).toBe('tenant-alpha');
        expect(body.usage).toBeDefined();
    });

    it('requires explicit consent phrase before offboarding', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/offboard', 'POST', {
            consent: true,
            confirmPhrase: 'WRONG',
            purgeSkipped: true,
            exportAcknowledged: true,
        });
        const res = await handlePartnerTenantOffboard(req, makeEnv(), 'tenant-alpha', { waitUntil: vi.fn() });
        expect(res.status).toBe(400);
    });

    it('stages offboarding when consent is valid and purgeSkipped=true', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/offboard', 'POST', {
            consent: true,
            confirmPhrase: 'OFFBOARD tenant-alpha',
            purgeSkipped: true,
            exportAcknowledged: true,
        });
        const res = await handlePartnerTenantOffboard(req, makeEnv(), 'tenant-alpha', { waitUntil: vi.fn() });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.status).toBe('staged');
        expect(unregisterTenant).not.toHaveBeenCalled();
    });

    it('executes deactivation when consent is valid and purgeSkipped=false', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/offboard', 'POST', {
            consent: true,
            confirmPhrase: 'OFFBOARD tenant-alpha',
            purgeSkipped: false,
            exportAcknowledged: true,
        });
        const res = await handlePartnerTenantOffboard(req, makeEnv(), 'tenant-alpha', { waitUntil: vi.fn() });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.status).toBe('deactivated');
        expect(unregisterTenant).toHaveBeenCalledWith(expect.any(Object), 'tenant-alpha');
    });
});

describe('handlePartnerIncidentNotification', () => {
    it('redacts vendor infrastructure references before returning incident email payload', async () => {
        const req = authedReq('/api/partner/tenants/tenant-alpha/incident-notification', 'POST', {
            subject: 'Cloudflare workers.dev outage',
            message: 'cloudflare workers.dev path degraded during wrangler deploy',
        });
        const res = await handlePartnerIncidentNotification(req, makeEnv(), 'tenant-alpha');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.redactionApplied).toBe(true);
        expect(body.redacted.subject.toLowerCase()).not.toContain('cloudflare');
        expect(body.redacted.text.toLowerCase()).not.toContain('workers.dev');
    });
});

// ── handleSlaStatus ──────────────────────────────────────────────────────────

describe('handleSlaStatus', () => {
    it('returns SLA config and service status for a configured tenant', async () => {
        const tenant = {
            config: {
                operations: { environment: 'production', slaUptimeTarget: 99.95, slaResponseTimeMs: 2500, maintenanceWindowCron: '' },
                domainControl: { statusPageUrl: 'https://status.partner.com', incidentReportingUrl: 'https://incidents.partner.com' },
            },
        };
        const req = new Request('https://app.example.com/api/sla/status');
        const res = await handleSlaStatus(req, makeEnv(), tenant);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.sla.uptimeTarget).toBe(99.95);
        expect(body.sla.responseTimeMs).toBe(2500);
        expect(body.environment).toBe('production');
        expect(body.statusPageUrl).toBe('https://status.partner.com/');
        expect(body.incidentReportingUrl).toBe('https://incidents.partner.com/');
        expect(body.docs).toBeDefined();
        expect(body.support).toBeDefined();
        expect(body.certificateGate).toBeDefined();
    });

    it('returns "sandbox" service status for sandbox tenants', async () => {
        const tenant = {
            config: {
                operations: { environment: 'sandbox', slaUptimeTarget: 99.9, slaResponseTimeMs: 5000 },
                domainControl: {},
            },
        };
        const req = new Request('https://app.example.com/api/sla/status');
        const res = await handleSlaStatus(req, makeEnv(), tenant);
        const body = await res.json();
        expect(body.serviceStatus).toBe('sandbox');
    });

    it('omits statusPageUrl / incidentReportingUrl when blank', async () => {
        const tenant = {
            config: {
                operations: { environment: 'production', slaUptimeTarget: 99.9, slaResponseTimeMs: 5000 },
                domainControl: { statusPageUrl: '', incidentReportingUrl: '' },
            },
        };
        const req = new Request('https://app.example.com/api/sla/status');
        const res = await handleSlaStatus(req, makeEnv(), tenant);
        const body = await res.json();
        expect(body).not.toHaveProperty('statusPageUrl');
        expect(body).not.toHaveProperty('incidentReportingUrl');
    });

    it('works with null tenant (defaults to production + 99.9%)', async () => {
        const req = new Request('https://app.example.com/api/sla/status');
        const res = await handleSlaStatus(req, makeEnv(), null);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.sla.uptimeTarget).toBe(99.9);
        expect(body.environment).toBe('production');
    });
});
