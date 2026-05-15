import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fetchTenantMarketingMetrics,
    normalizeMarketingScopeToken,
} from '../../src/api/user-cockpit-marketing-metrics.mjs';

describe('user-cockpit-marketing-metrics', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('normalizes URL and sc-domain scope tokens', () => {
        expect(normalizeMarketingScopeToken('https://Example.com/path/')).toBe('example.com/path');
        expect(normalizeMarketingScopeToken('sc-domain:Example.com')).toBe('example.com');
    });

    it('fails open when marketing binding is unavailable', async () => {
        const result = await fetchTenantMarketingMetrics({
            env: {},
            outboundSiteId: 'example.com',
        });

        expect(result).toBeNull();
    });

    it('fails open when marketing response is not OK', async () => {
        const env = {
            MARKETING: {
                fetch: vi.fn(async () => new Response('nope', { status: 503 })),
            },
        };

        const result = await fetchTenantMarketingMetrics({
            env,
            outboundSiteId: 'example.com',
        });

        expect(result).toBeNull();
    });

    it('fails open when marketing fetch throws', async () => {
        const env = {
            MARKETING: {
                fetch: vi.fn(async () => {
                    throw new Error('network down');
                }),
            },
        };

        const result = await fetchTenantMarketingMetrics({
            env,
            outboundSiteId: 'example.com',
        });

        expect(result).toBeNull();
    });

    it('drops telemetry when payload scope is missing', async () => {
        const env = {
            MARKETING: {
                fetch: vi.fn(async () =>
                    new Response(
                        JSON.stringify({
                            data: {
                                totals: { sent: 20, opened: 8, clicked: 3, replied: 1 },
                                statusCounts: { delivered: 18 },
                            },
                        }),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    )
                ),
            },
        };

        const result = await fetchTenantMarketingMetrics({
            env,
            outboundSiteId: 'example.com',
        });

        expect(result).toBeNull();
    });

    it('drops telemetry when response scope mismatches requested site', async () => {
        const env = {
            MARKETING: {
                fetch: vi.fn(async () =>
                    new Response(
                        JSON.stringify({
                            data: {
                                siteId: 'other.com',
                                totals: { sent: 20, opened: 8, clicked: 3, replied: 1 },
                            },
                        }),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    )
                ),
            },
        };

        const result = await fetchTenantMarketingMetrics({
            env,
            outboundSiteId: 'example.com',
        });

        expect(result).toBeNull();
    });

    it('returns scoped metrics when response scope matches requested tenant', async () => {
        const env = {
            INTERNAL_SECRET: 'internal-secret',
            MARKETING: {
                fetch: vi.fn(async () =>
                    new Response(
                        JSON.stringify({
                            data: {
                                siteId: 'example.com',
                                totals: { sent: 20, opened: 8, clicked: 3, replied: 1 },
                                statusCounts: { delivered: 18 },
                            },
                        }),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    )
                ),
            },
        };

        const result = await fetchTenantMarketingMetrics({
            env,
            outboundSiteId: 'https://example.com/',
            windowDays: 45,
            caller: 'test-caller',
        });

        expect(result).toBeTruthy();
        expect(result.siteId).toBe('example.com');
        expect(result.windowDays).toBe(45);
        expect(result.totals.sent).toBe(20);
        expect(result.statusCounts.delivered).toBe(18);

        const request = env.MARKETING.fetch.mock.calls[0][0];
        const requestUrl = new URL(request.url);
        expect(requestUrl.searchParams.get('siteId')).toBe('example.com');
        expect(requestUrl.searchParams.get('windowDays')).toBe('45');
        expect(request.headers.get('cf-worker')).toBe('test-caller');
        expect(request.headers.get('X-Site-Id')).toBe('example.com');
    });
});
