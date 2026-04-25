import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveBrandMock = vi.fn(() => ({
    productName: 'Partner Lens',
    primaryColor: '#1357d8',
    accentColor: '#0ea5e9',
    tagline: 'Own your visibility',
}));

const buildOpenAPISpecMock = vi.fn(() => ({
    openapi: '3.1.0',
    info: { title: 'Partner Lens API', version: '2026-04-14' },
    servers: [{ url: 'https://api.partner.test' }],
    paths: {
        '/api/health': {},
        '/api/analytics': {},
    },
    tags: [{ name: 'health' }, { name: 'analytics' }],
}));

const getRateLimitUsageSnapshotMock = vi.fn(async () => ({
    ip: '127.0.0.1',
    asOfMs: 100,
    tiers: [
        {
            prefix: '/api/',
            maxRequests: 120,
            windowSeconds: 60,
            count: 3,
            remaining: 117,
            resetAtMs: 200,
        },
    ],
    requestedPaths: [],
}));

const listWebhookSubscriptionsMock = vi.fn(async () => []);
const deliverWebhookEventMock = vi.fn(async () => ({ delivered: 2, failed: 1 }));

vi.mock('@internal/cloudflare-wl-platform/brand', () => ({
    resolveBrand: (...args) => resolveBrandMock(...args),
}));

vi.mock('../../src/api/openapi-spec.mjs', () => ({
    buildOpenAPISpec: (...args) => buildOpenAPISpecMock(...args),
}));

vi.mock('../../src/workers/rate-limiter.mjs', () => ({
    getRateLimitUsageSnapshot: (...args) => getRateLimitUsageSnapshotMock(...args),
}));

vi.mock('../../src/tenancy/webhook-delivery-service.mjs', () => ({
    listWebhookSubscriptions: (...args) => listWebhookSubscriptionsMock(...args),
    deliverWebhookEvent: (...args) => deliverWebhookEventMock(...args),
}));

import {
    handleApiDocsPage,
    handleEmbedConfig,
    handleEmbeddedIntegrationMarketplacePage,
    handleIntegrationMarketplacePage,
    handleProvisioningGate,
    handleProvisioningCheck,
    handleRateLimitUsageDashboard,
    handleWebhookDeliveryOverview,
    handleWebhookDeliveryTest,
} from '../../src/workers/routes/integration-routes.mjs';

function makeRequest(path = '/', method = 'GET', body = null) {
    const init = { method };
    if (body) {
        init.headers = { 'Content-Type': 'application/json' };
        init.body = JSON.stringify(body);
    }
    return new Request(`https://app.partner.test${path}`, init);
}

function makeTenant(overrides = {}) {
    return {
        config: {
            site: { id: 'tenant-1' },
            domainRouting: {
                appOrigin: 'https://dash.partner.test',
                appHostname: 'dash.partner.test',
            },
            embed: {
                allowedEmbedOrigins: ['https://partner.host.test'],
            },
            mobile: {
                pwaEnabled: true,
            },
            ...overrides,
        },
    };
}

function makeEnv(overrides = {}) {
    return {
        DEFAULT_TENANT_ID: 'tenant-default',
        KV_NOTIFICATIONS: {
            list: vi.fn(async () => ({ keys: [] })),
            get: vi.fn(async () => null),
        },
        ...overrides,
    };
}

beforeEach(() => {
    resolveBrandMock.mockClear();
    buildOpenAPISpecMock.mockClear();
    getRateLimitUsageSnapshotMock.mockClear();
    listWebhookSubscriptionsMock.mockClear();
    deliverWebhookEventMock.mockClear();

    listWebhookSubscriptionsMock.mockResolvedValue([]);
    deliverWebhookEventMock.mockResolvedValue({ delivered: 2, failed: 1 });
    getRateLimitUsageSnapshotMock.mockResolvedValue({
        ip: '127.0.0.1',
        asOfMs: 100,
        tiers: [
            {
                prefix: '/api/',
                maxRequests: 120,
                windowSeconds: 60,
                count: 3,
                remaining: 117,
                resetAtMs: 200,
            },
        ],
        requestedPaths: [],
    });
});

describe('integration routes pages', () => {
    it('renders branded API docs page', async () => {
        const res = handleApiDocsPage(makeRequest('/api-docs'), makeEnv(), makeTenant());
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/text\/html/);
        const html = await res.text();
        expect(html).toContain('Partner Lens API Docs');
        expect(html).toContain('/api/openapi.json');
        expect(html).toContain('/api/integrations/provisioning-check');
    });

    it('renders integration marketplace page and embedded variant', async () => {
        const full = handleIntegrationMarketplacePage(makeRequest('/integrations'), makeEnv(), makeTenant());
        const embedded = handleEmbeddedIntegrationMarketplacePage(
            makeRequest('/embed/integrations'),
            makeEnv(),
            makeTenant()
        );

        expect(full.status).toBe(200);
        expect(embedded.status).toBe(200);

        const fullHtml = await full.text();
        const embeddedHtml = await embedded.text();

        expect(fullHtml).toContain('Integration Marketplace');
        expect(embeddedHtml).toContain('Embedded Integrations');
        expect(fullHtml).toContain("fetch('/.well-known/embed-config')");
    });
});

describe('handleEmbedConfig', () => {
    it('returns embed brand envelope for iframe consumers', async () => {
        const res = handleEmbedConfig(makeRequest('/.well-known/embed-config'), makeEnv(), makeTenant());
        expect(res.status).toBe(200);
        const body = await res.json();

        expect(body.productName).toBe('Partner Lens');
        expect(body.primaryColor).toBe('#1357d8');
        expect(body.appOrigin).toBe('https://dash.partner.test');
    });
});

describe('handleProvisioningCheck', () => {
    it('returns completion state and check list', async () => {
        listWebhookSubscriptionsMock.mockResolvedValue([{ id: 'sub-1' }]);

        const res = await handleProvisioningCheck(
            makeRequest('/api/integrations/provisioning-check'),
            makeEnv(),
            makeTenant()
        );

        expect(res.status).toBe(200);
        const body = await res.json();

        expect(body.ok).toBe(true);
        expect(body.complete).toBe(true);
        expect(body.checks.some((check) => check.surface === 'webhooks' && check.ok)).toBe(true);
        expect(body.routes.apiDocs).toBe('/api-docs');
    });

    it('reports gaps when embed origins and custom domain are missing', async () => {
        const tenant = makeTenant({
            embed: { allowedEmbedOrigins: [] },
            domainRouting: {},
            mobile: { pwaEnabled: false },
            operations: { environment: 'sandbox' },
        });

        const res = await handleProvisioningCheck(
            makeRequest('/api/integrations/provisioning-check'),
            makeEnv(),
            tenant
        );
        const body = await res.json();

        expect(body.complete).toBe(false);
        expect(body.checks.some((check) => check.surface === 'embed' && !check.ok)).toBe(true);
        expect(body.checks.some((check) => check.surface === 'domain' && !check.ok)).toBe(true);
        expect(body.checks.some((check) => check.surface === 'production-certificate-gate' && !check.ok)).toBe(true);
        expect(body.certificateGate.allowed).toBe(false);
        expect(body.docs).toBeDefined();
        expect(Array.isArray(body.docs.missingSections)).toBe(true);
    });

    it('returns dedicated provisioning gate envelope', async () => {
        const res = await handleProvisioningGate(
            makeRequest('/api/integrations/provisioning-gate'),
            makeEnv(),
            makeTenant()
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.certificateGate).toBeDefined();
        expect(body.docs).toBeDefined();
        expect(body.portalNav).toBeDefined();
    });
});

describe('handleRateLimitUsageDashboard', () => {
    it('returns edge usage snapshot and forwards path filters', async () => {
        const request = makeRequest('/api/integrations/usage-dashboard?paths=/api/reports,/my/webhooks');
        const res = await handleRateLimitUsageDashboard(request, makeEnv(), makeTenant());

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.rateLimits.ip).toBe('127.0.0.1');

        expect(getRateLimitUsageSnapshotMock).toHaveBeenCalledTimes(1);
        expect(getRateLimitUsageSnapshotMock.mock.calls[0][3]).toEqual(['/api/reports', '/my/webhooks']);
    });
});

describe('webhook delivery integration handlers', () => {
    it('returns delivery overview including latest attempt metadata', async () => {
        listWebhookSubscriptionsMock.mockResolvedValue([
            {
                id: 'sub-1',
                status: 'active',
                endpoint: 'https://hooks.partner.test/inbound',
            },
            {
                id: 'sub-2',
                status: 'paused',
                endpoint: 'https://hooks.partner.test/inbound-2',
            },
        ]);

        const kv = {
            list: vi.fn(async ({ prefix }) => {
                if (prefix === 'webhook:log:sub-1:') {
                    return {
                        keys: [{ name: 'webhook:log:sub-1:a' }],
                    };
                }
                return { keys: [] };
            }),
            get: vi.fn(async (key) => {
                if (key === 'webhook:log:sub-1:a') {
                    return {
                        event: 'digest.sent',
                        success: true,
                        timestamp: '2026-04-14T12:00:00.000Z',
                        deliveryId: 'delivery-1',
                    };
                }
                return null;
            }),
        };

        const res = await handleWebhookDeliveryOverview(
            makeRequest('/api/integrations/webhooks/delivery'),
            makeEnv({ KV_NOTIFICATIONS: kv }),
            makeTenant()
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.totals.active).toBe(1);
        expect(body.totals.paused).toBe(1);
        expect(body.subscriptions[0].latestDelivery?.deliveryId).toBe('delivery-1');
    });

    it('triggers test delivery for webhook subscriptions', async () => {
        const request = makeRequest('/api/integrations/webhooks/delivery/test', 'POST', {
            event: 'audit.completed',
            payload: { score: 91 },
        });

        const res = await handleWebhookDeliveryTest(request, makeEnv(), makeTenant(), {
            waitUntil: () => { },
        });

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.event).toBe('audit.completed');
        expect(body.delivered).toBe(2);
        expect(deliverWebhookEventMock).toHaveBeenCalledTimes(1);
    });
});
