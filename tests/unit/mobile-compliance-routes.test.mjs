/**
 * Mobile & Compliance Routes — Unit Tests
 *
 * Covers: handlePwaManifest, handleMobileConfig, handleDataResidency,
 * handleAuditExport (JSONL + CEF), handleDpaStatus, handleComplianceSummary.
 *
 * All heavy dependencies are mocked so tests are fully self-contained.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Module mocks (hoisted) ───────────────────────────────────────────────────

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
    listAllTenants: vi.fn(async () => ['tenant-a', 'tenant-b']),
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
    verifyAdminToken: vi.fn((auth, env) => auth === 'Bearer ' + (env?.ADMIN_TOKEN || 'admin-secret')),
}));

const configStore = {};
vi.mock('@internal/cloudflare-wl-platform/config', () => ({
    loadConfig: vi.fn(async (_env, siteId) => configStore[siteId] ?? null),
    listConfigRevisions: vi.fn(async (_env, siteId) => {
        if (siteId === 'audit-enabled') {
            return [
                {
                    revisionId: 'rev-001',
                    revisionSeq: 2,
                    siteId: 'audit-enabled',
                    createdAtMs: 1744300000000,
                    actor: 'admin@example.com',
                    source: 'user-settings',
                    reason: 'branding_update',
                    scope: 'instance-branding',
                    category: 'white-label',
                    changedPaths: ['branding.productName', 'branding.primaryColor'],
                    validation: { valid: true, errorCount: 0, warningCount: 0 },
                },
                {
                    revisionId: 'rev-002',
                    revisionSeq: 1,
                    siteId: 'audit-enabled',
                    createdAtMs: 1744200000000,
                    actor: 'system',
                    source: 'config-loader',
                    reason: '',
                    scope: 'tenant-config',
                    category: 'config',
                    changedPaths: ['site.domain'],
                    validation: { valid: true, errorCount: 0, warningCount: 0 },
                },
            ];
        }
        return [];
    }),
}));

// ── Import after mocks ───────────────────────────────────────────────────────
import {
    handlePwaManifest,
    handlePwaRegisterScript,
    handleServiceWorkerScript,
    handleMobileConfig,
    handleMobilePushPublicKey,
    handleMobileWhiteLabelAudit,
    handleDataResidency,
    handleAuditExport,
    handleDpaStatus,
    handleComplianceSummary,
} from '../../src/workers/routes/mobile-compliance-routes.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
    return {
        ADMIN_TOKEN: 'admin-secret',
        DEFAULT_TENANT_ID: 'default-tenant',
        KV_ANALYTICS: { get: async () => null, put: async () => { } },
        KV_CONFIG: { get: async () => null, put: async () => { } },
        ...overrides,
    };
}

function req(path = '/', method = 'GET', token = 'admin-secret') {
    return new Request('https://app.example.com' + path, {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    });
}

function anonReq(path = '/') {
    return new Request('https://app.example.com' + path);
}

beforeEach(() => {
    // Reset config store between tests
    for (const k of Object.keys(configStore)) delete configStore[k];
});

// ── handlePwaManifest ────────────────────────────────────────────────────────

describe('handlePwaManifest', () => {
    it('returns a valid manifest with branding fallbacks when no mobile config', async () => {
        configStore['t1'] = {
            branding: { productName: 'AcmeDash', primaryColor: '#ff0000' },
            mobile: {},
        };
        const r = req('/manifest.webmanifest?tenantId=t1');
        const res = await handlePwaManifest(r, makeEnv());
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/manifest\+json/);
        const body = await res.json();
        expect(body.name).toBe('AcmeDash');
        expect(body.theme_color).toBe('#ff0000');
        expect(body.display).toBe('standalone');
    });

    it('uses mobile.pwaName / pwaThemeColor when set', async () => {
        configStore['t2'] = {
            branding: { productName: 'Fallback', primaryColor: '#000' },
            mobile: {
                pwaName: 'MyBrandedApp',
                pwaShortName: 'MyApp',
                pwaThemeColor: '#abcdef',
                pwaDisplayMode: 'fullscreen',
            },
        };
        const r = req('/manifest.webmanifest?tenantId=t2');
        const res = await handlePwaManifest(r, makeEnv());
        const body = await res.json();
        expect(body.name).toBe('MyBrandedApp');
        expect(body.short_name).toBe('MyApp');
        expect(body.theme_color).toBe('#abcdef');
        expect(body.display).toBe('fullscreen');
    });

    it('includes icons array when pwaIconUrl192 and pwaIconUrl512 are set', async () => {
        configStore['t3'] = {
            branding: {},
            mobile: {
                pwaIconUrl192: 'https://cdn.partner.com/icon-192.png',
                pwaIconUrl512: 'https://cdn.partner.com/icon-512.png',
            },
        };
        const r = req('/manifest.webmanifest?tenantId=t3');
        const res = await handlePwaManifest(r, makeEnv());
        const body = await res.json();
        expect(body.icons).toHaveLength(2);
        expect(body.icons[0].sizes).toBe('192x192');
        expect(body.icons[1].purpose).toMatch(/maskable/);
    });

    it('returns manifest with defaults when tenantId is absent', async () => {
        const r = anonReq('/manifest.webmanifest');
        const res = await handlePwaManifest(r, makeEnv());
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.name).toBe('App'); // last-resort default
        expect(body.display).toBe('standalone');
    });
});

describe('service worker helpers', () => {
    it('serves a PWA registration helper script', async () => {
        const res = handlePwaRegisterScript();
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/javascript/);
        const text = await res.text();
        expect(text).toContain("serviceWorker.register('/sw.js')");
    });

    it('serves a consuming-app service worker script', async () => {
        const res = handleServiceWorkerScript();
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/javascript/);
        expect(res.headers.get('service-worker-allowed')).toBe('/');
        const text = await res.text();
        expect(text).toContain("self.addEventListener('install'");
        expect(text).toContain("self.addEventListener('fetch'");
    });
});

// ── handleMobileConfig ───────────────────────────────────────────────────────

describe('handleMobileConfig', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/mobile/config?tenantId=t1');
        const res = await handleMobileConfig(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns 400 when tenantId is missing', async () => {
        const r = req('/api/mobile/config');
        const res = await handleMobileConfig(r, makeEnv({ DEFAULT_TENANT_ID: '' }));
        expect(res.status).toBe(400);
    });

    it('returns mobile config summary for tenant', async () => {
        configStore['t4'] = {
            branding: { productName: 'BrandX', primaryColor: '#1234' },
            mobile: {
                platform: 'pwa',
                pwaEnabled: true,
                pwaName: 'BrandX App',
                pushSenderName: 'BrandX Alerts',
                appStoreDeveloper: 'BrandX Ltd',
            },
        };
        const r = req('/api/mobile/config?tenantId=t4');
        const res = await handleMobileConfig(r, makeEnv());
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.tenantId).toBe('t4');
        expect(body.platform).toBe('pwa');
        expect(body.pwaEnabled).toBe(true);
        expect(body.pwaName).toBe('BrandX App');
        expect(body.pushSenderName).toBe('BrandX Alerts');
        expect(body.appStoreDeveloper).toBe('BrandX Ltd');
    });
});

describe('handleMobilePushPublicKey', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/mobile/push/public-key?tenantId=t1');
        const res = await handleMobilePushPublicKey(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns the VAPID public key from env secret name', async () => {
        configStore['push-tenant'] = {
            mobile: { pushVapidPublicKey: 'PUSH_VAPID_PARTNER_A' },
        };

        const r = req('/api/mobile/push/public-key?tenantId=push-tenant');
        const res = await handleMobilePushPublicKey(
            r,
            makeEnv({ PUSH_VAPID_PARTNER_A: 'BEXAMPLE_PUBLIC_KEY' })
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.keyName).toBe('PUSH_VAPID_PARTNER_A');
        expect(body.publicKey).toBe('BEXAMPLE_PUBLIC_KEY');
    });
});

describe('handleMobileWhiteLabelAudit', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/admin/mobile/audit?tenantId=t1');
        const res = await handleMobileWhiteLabelAudit(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns gap list for a tenant audit request', async () => {
        configStore['audit-mobile-1'] = {
            branding: { productName: 'Partner App' },
            mobile: { pwaEnabled: true, pwaName: '' },
        };

        const r = req('/api/admin/mobile/audit?tenantId=audit-mobile-1');
        const res = await handleMobileWhiteLabelAudit(r, makeEnv());
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.tenantId).toBe('audit-mobile-1');
        expect(Array.isArray(body.gaps)).toBe(true);
    });

    it('returns aggregate audit when tenantId is omitted', async () => {
        configStore['tenant-a'] = { mobile: { pwaEnabled: false } };
        configStore['tenant-b'] = { mobile: { pwaEnabled: false } };

        const r = req('/api/admin/mobile/audit');
        const res = await handleMobileWhiteLabelAudit(r, makeEnv());
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.tenantCount).toBe(2);
        expect(Array.isArray(body.audits)).toBe(true);
    });
});

// ── handleDataResidency ──────────────────────────────────────────────────────

describe('handleDataResidency', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/compliance/data-residency?tenantId=t1');
        const res = await handleDataResidency(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns 400 when tenantId is missing', async () => {
        const r = req('/api/compliance/data-residency');
        const res = await handleDataResidency(r, makeEnv({ DEFAULT_TENANT_ID: '' }));
        expect(res.status).toBe(400);
    });

    it('returns global residency for unconfigured tenant', async () => {
        configStore['t5'] = { compliance: {} };
        const r = req('/api/compliance/data-residency?tenantId=t5');
        const res = await handleDataResidency(r, makeEnv());
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.dataResidencyRegion).toBe('global');
        expect(body.dataResidencyEnforced).toBe(false);
    });

    it('returns eu residency when configured', async () => {
        configStore['t6'] = {
            compliance: { dataResidencyRegion: 'eu', dataResidencyEnforced: true },
        };
        const r = req('/api/compliance/data-residency?tenantId=t6');
        const res = await handleDataResidency(r, makeEnv());
        const body = await res.json();
        expect(body.dataResidencyRegion).toBe('eu');
        expect(body.dataResidencyEnforced).toBe(true);
        expect(body.requiresInfraEnforcement).toBe(true);
    });

    it('coerces unknown region to global', async () => {
        configStore['t7'] = {
            compliance: { dataResidencyRegion: 'mars' },
        };
        const r = req('/api/compliance/data-residency?tenantId=t7');
        const res = await handleDataResidency(r, makeEnv());
        const body = await res.json();
        expect(body.dataResidencyRegion).toBe('global');
    });
});

// ── handleAuditExport ────────────────────────────────────────────────────────

describe('handleAuditExport', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/compliance/audit-export?tenantId=audit-enabled');
        const res = await handleAuditExport(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns 403 when auditLogExportEnabled=false', async () => {
        configStore['t8'] = { compliance: { auditLogExportEnabled: false } };
        const r = req('/api/compliance/audit-export?tenantId=t8');
        const res = await handleAuditExport(r, makeEnv());
        expect(res.status).toBe(403);
    });

    it('returns JSONL export when enabled', async () => {
        configStore['audit-enabled'] = {
            compliance: { auditLogExportEnabled: true, auditLogSiemFormat: 'jsonl' },
        };
        const r = req('/api/compliance/audit-export?tenantId=audit-enabled&format=jsonl');
        const res = await handleAuditExport(r, makeEnv());
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/ndjson/);
        const text = await res.text();
        const lines = text.trim().split('\n');
        expect(lines.length).toBeGreaterThanOrEqual(1);
        const first = JSON.parse(lines[0]);
        expect(first.revisionId).toBe('rev-001');
        expect(first.tenantId).toBe('audit-enabled');
    });

    it('returns CEF export when format=cef', async () => {
        configStore['audit-enabled'] = {
            compliance: { auditLogExportEnabled: true, auditLogSiemFormat: 'jsonl' },
        };
        const r = req('/api/compliance/audit-export?tenantId=audit-enabled&format=cef');
        const res = await handleAuditExport(r, makeEnv());
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/text\/plain/);
        const text = await res.text();
        expect(text).toMatch(/^CEF:0\|/);
        expect(text).toMatch(/rev-001/);
        expect(text).toMatch(/suser=admin@example.com/);
    });

    it('JSONL lines each contain tenantId field', async () => {
        configStore['audit-enabled'] = {
            compliance: { auditLogExportEnabled: true },
        };
        const r = req('/api/compliance/audit-export?tenantId=audit-enabled');
        const res = await handleAuditExport(r, makeEnv());
        const text = await res.text();
        for (const line of text.trim().split('\n')) {
            const obj = JSON.parse(line);
            expect(obj.tenantId).toBe('audit-enabled');
        }
    });
});

// ── handleDpaStatus ──────────────────────────────────────────────────────────

describe('handleDpaStatus', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/compliance/dpa-status?tenantId=t1');
        const res = await handleDpaStatus(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns dpaConfigured=false when dpaUrl is empty', async () => {
        configStore['t9'] = { compliance: {} };
        const r = req('/api/compliance/dpa-status?tenantId=t9');
        const res = await handleDpaStatus(r, makeEnv());
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.dpaConfigured).toBe(false);
        expect(body.posture).toEqual({});
    });

    it('returns posture fields when compliance URLs are set', async () => {
        configStore['t10'] = {
            compliance: {
                dpaUrl: 'https://partner.com/dpa',
                dpaVersion: '2026-01',
                securityPostureUrl: 'https://trust.partner.com',
                soc2ReportUrl: 'https://partner.com/soc2',
            },
        };
        const r = req('/api/compliance/dpa-status?tenantId=t10');
        const res = await handleDpaStatus(r, makeEnv());
        const body = await res.json();
        expect(body.dpaConfigured).toBe(true);
        expect(body.posture.dpaUrl).toBe('https://partner.com/dpa');
        expect(body.posture.dpaVersion).toBe('2026-01');
        expect(body.posture.soc2ReportUrl).toBe('https://partner.com/soc2');
        // Empty fields should NOT appear in posture
        expect(body.posture.penTestReportUrl).toBeUndefined();
    });

    it('includes auditLog and residency fields', async () => {
        configStore['t11'] = {
            compliance: {
                auditLogExportEnabled: true,
                auditLogSiemFormat: 'cef',
                auditLogRetentionDays: 365,
                dataResidencyRegion: 'eu',
                incidentNotificationEmail: 'sec@partner.com',
            },
        };
        const r = req('/api/compliance/dpa-status?tenantId=t11');
        const res = await handleDpaStatus(r, makeEnv());
        const body = await res.json();
        expect(body.auditLogExportEnabled).toBe(true);
        expect(body.auditLogSiemFormat).toBe('cef');
        expect(body.auditLogRetentionDays).toBe(365);
        expect(body.dataResidencyRegion).toBe('eu');
        expect(body.incidentNotificationEmail).toBe('sec@partner.com');
    });
});

// ── handleComplianceSummary ──────────────────────────────────────────────────

describe('handleComplianceSummary', () => {
    it('returns 401 without auth', async () => {
        const r = anonReq('/api/compliance/summary');
        const res = await handleComplianceSummary(r, makeEnv());
        expect(res.status).toBe(401);
    });

    it('returns rollup with correct counts across all tenants', async () => {
        // listAllTenants returns ['tenant-a', 'tenant-b']
        configStore['tenant-a'] = {
            compliance: { dpaUrl: 'https://a.com/dpa', auditLogExportEnabled: true, dataResidencyRegion: 'eu' },
        };
        configStore['tenant-b'] = {
            compliance: { dpaUrl: '', auditLogExportEnabled: false, dataResidencyRegion: 'global' },
        };
        const r = req('/api/compliance/summary');
        const res = await handleComplianceSummary(r, makeEnv());
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.tenantCount).toBe(2);
        expect(body.dpaConfiguredCount).toBe(1);
        expect(body.auditExportEnabledCount).toBe(1);
        expect(body.nonGlobalResidencyCount).toBe(1);
        expect(body.tenants).toHaveLength(2);
    });
});
