import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockLoadConfig = vi.fn();
const mockSaveConfig = vi.fn();
const mockEmitPlatformEvent = vi.fn();
const mockGetLiveDomainAutomationSummary = vi.fn();

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
    listAllTenants: vi.fn(async () => []),
    resolveTenantContextForSite: vi.fn(async () => null),
}));

vi.mock('@internal/cloudflare-wl-platform/config', () => ({
    loadConfig: (...args) => mockLoadConfig(...args),
    saveConfig: (...args) => mockSaveConfig(...args),
}));

vi.mock('../../src/platform/event-bus.mjs', () => ({
    emitPlatformEvent: (...args) => mockEmitPlatformEvent(...args),
}));

vi.mock('../../src/platform/logger.mjs', () => ({
    createLogger: vi.fn(() => ({
        warn: vi.fn(),
        info: vi.fn(),
        error: vi.fn(),
    })),
}));

vi.mock('../../src/tenancy/domain-control-service.mjs', () => ({
    resolveDomainControlFromConfig: vi.fn((config = {}) => ({ ...(config.domainControl || {}) })),
    buildDomainControlConfigLayers: vi.fn((domainControl = {}) => ({
        domainControl: { ...domainControl },
        domainRouting: {
            appHostname: domainControl.appHostname || '',
            appOrigin: domainControl.appOrigin || '',
            domainStatus: domainControl.domainStatus || 'unconfigured',
            sslStatus: domainControl.sslStatus || 'unconfigured',
        },
        domainBranding: {
            sendingDomain: domainControl.sendingDomain || '',
            emailAuthStatus: domainControl.emailAuthStatus || 'unconfigured',
        },
    })),
}));

vi.mock('../../src/tenancy/domain-automation-service.mjs', () => ({
    getLiveDomainAutomationSummary: (...args) => mockGetLiveDomainAutomationSummary(...args),
}));

import {
    runDomainAutomationForTenant,
    summarizeDomainObservability,
} from '../../src/tenancy/domain-automation-orchestrator.mjs';

function createKvNamespace(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        _store: store,
        async get(key, type) {
            const value = store.get(key);
            if (value === undefined) return null;
            if (type === 'json') {
                if (typeof value === 'string') {
                    try {
                        return JSON.parse(value);
                    } catch {
                        return null;
                    }
                }
                return value;
            }
            return value;
        },
        async put(key, value) {
            store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
        },
        async delete(key) {
            store.delete(key);
        },
    };
}

function createEnv(overrides = {}) {
    return {
        KV_ANALYTICS: createKvNamespace(),
        ...overrides,
    };
}

function createTenant(overrides = {}) {
    return {
        siteId: 'site-1',
        config: {
            domainControl: {
                appHostname: 'app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'pending_dns',
                sslStatus: 'pending_dns',
                emailAuthStatus: 'pending_dns',
            },
            email: {
                provider: 'resend',
            },
        },
        ...overrides,
    };
}

function buildLiveSummary(overrides = {}) {
    return {
        domainControl: {
            appHostname: 'app.clientbrand.com',
            sendingDomain: 'updates.clientbrand.com',
            domainStatus: 'active',
            sslStatus: 'active',
            emailAuthStatus: 'active',
        },
        automation: {
            checkedAt: '2026-04-13T01:00:00.000Z',
            supported: {
                cloudflare: true,
                emailAuth: true,
            },
            customHostname: {
                supported: true,
                ok: true,
            },
            emailAuth: {
                provider: 'resend',
                supported: true,
                ok: true,
            },
        },
        ...overrides,
    };
}

describe('domain-automation-orchestrator', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockLoadConfig.mockResolvedValue({
            domainControl: {
                appHostname: 'app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'pending_dns',
                sslStatus: 'pending_dns',
                emailAuthStatus: 'pending_dns',
            },
        });
        mockSaveConfig.mockResolvedValue({ warnings: [] });
        mockEmitPlatformEvent.mockResolvedValue({ ok: true });
        mockGetLiveDomainAutomationSummary.mockResolvedValue(buildLiveSummary());
    });

    it('skips checks when the tenant is inside the minimum interval window', async () => {
        const nowMs = Date.parse('2026-04-13T12:00:00.000Z');
        const recentState = {
            'domain-automation:state:site-1': JSON.stringify({
                siteId: 'site-1',
                lastCheckedAt: new Date(nowMs - 2 * 60 * 1000).toISOString(),
                lastObserved: {
                    domainStatus: 'active',
                    sslStatus: 'active',
                    emailAuthStatus: 'active',
                },
            }),
        };

        const env = createEnv({ KV_ANALYTICS: createKvNamespace(recentState) });
        const result = await runDomainAutomationForTenant(createTenant(), env, { nowMs });

        expect(result.skipped).toBe(true);
        expect(result.reason).toBe('rate_limited');
        expect(mockGetLiveDomainAutomationSummary).not.toHaveBeenCalled();
    });

    it('applies status deltas and emits lifecycle transition events', async () => {
        const env = createEnv();
        const result = await runDomainAutomationForTenant(createTenant(), env, {
            nowMs: Date.parse('2026-04-13T12:00:00.000Z'),
            force: true,
        });

        expect(result.checked).toBe(true);
        expect(result.applied).toBe(true);
        expect(result.changedFields).toEqual(
            expect.arrayContaining(['domainStatus', 'sslStatus', 'emailAuthStatus'])
        );
        expect(mockSaveConfig).toHaveBeenCalledTimes(1);
        expect(mockEmitPlatformEvent).toHaveBeenCalledWith(
            expect.anything(),
            'domain.lifecycle_transition',
            expect.objectContaining({
                siteId: 'site-1',
            }),
            expect.anything()
        );
    });

    it('remains idempotent when observed statuses already match persisted config', async () => {
        mockLoadConfig.mockResolvedValueOnce({
            domainControl: {
                appHostname: 'app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'active',
                sslStatus: 'active',
                emailAuthStatus: 'active',
            },
        });

        const env = createEnv();
        const result = await runDomainAutomationForTenant(createTenant(), env, {
            nowMs: Date.parse('2026-04-13T12:00:00.000Z'),
            force: true,
        });

        expect(result.checked).toBe(true);
        expect(result.applied).toBe(false);
        expect(mockSaveConfig).not.toHaveBeenCalled();
    });

    it('sends prolonged non-active alerts with cooldown protection', async () => {
        const nowMs = Date.parse('2026-04-13T12:00:00.000Z');
        const staleState = {
            'domain-automation:state:site-1': JSON.stringify({
                siteId: 'site-1',
                lastCheckedAt: new Date(nowMs - 7 * 60 * 60 * 1000).toISOString(),
                nonActiveSince: new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString(),
                lastAlertAt: new Date(nowMs - 8 * 60 * 60 * 1000).toISOString(),
                lastObserved: {
                    domainStatus: 'pending_dns',
                    sslStatus: 'pending_dns',
                    emailAuthStatus: 'pending_dns',
                },
            }),
        };

        const env = createEnv({
            DOMAIN_AUTOMATION_ALERT_WEBHOOK_URL: 'https://hooks.example.com/alert',
            KV_ANALYTICS: createKvNamespace(staleState),
        });

        mockGetLiveDomainAutomationSummary.mockResolvedValueOnce(
            buildLiveSummary({
                domainControl: {
                    appHostname: 'app.clientbrand.com',
                    sendingDomain: 'updates.clientbrand.com',
                    domainStatus: 'pending_dns',
                    sslStatus: 'provisioning',
                    emailAuthStatus: 'pending_dns',
                },
            })
        );

        const originalFetch = global.fetch;
        global.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

        try {
            const result = await runDomainAutomationForTenant(createTenant(), env, {
                nowMs,
            });

            expect(result.checked).toBe(true);
            expect(global.fetch).toHaveBeenCalledWith(
                'https://hooks.example.com/alert',
                expect.objectContaining({ method: 'POST' })
            );
            expect(mockEmitPlatformEvent).toHaveBeenCalledWith(
                expect.anything(),
                'domain.lifecycle_non_active_alert',
                expect.objectContaining({ siteId: 'site-1' }),
                expect.anything()
            );
        } finally {
            global.fetch = originalFetch;
        }
    });

    it('summarizes status and staleness buckets for observability dashboards', () => {
        const nowMs = Date.parse('2026-04-13T12:00:00.000Z');
        const summary = summarizeDomainObservability(
            [
                {
                    lastCheckedAt: '2026-04-13T11:00:00.000Z',
                    lastObserved: {
                        domainStatus: 'active',
                        sslStatus: 'active',
                        emailAuthStatus: 'active',
                    },
                },
                {
                    lastCheckedAt: '2026-04-10T12:00:00.000Z',
                    lastObserved: {
                        domainStatus: 'pending_dns',
                        sslStatus: 'provisioning',
                        emailAuthStatus: 'verifying',
                    },
                },
                {
                    lastCheckedAt: '',
                    lastObserved: {
                        domainStatus: 'unconfigured',
                        sslStatus: 'unconfigured',
                        emailAuthStatus: 'unconfigured',
                    },
                },
            ],
            nowMs
        );

        expect(summary.domainStatus.active).toBe(1);
        expect(summary.domainStatus.pending_dns).toBe(1);
        expect(summary.emailAuthStatus.verifying).toBe(1);
        expect(summary.staleness.fresh).toBe(1);
        expect(summary.staleness.stale).toBe(1);
        expect(summary.staleness.never_checked).toBe(1);
    });
});
