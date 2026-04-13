import { describe, it, expect, vi } from 'vitest';
import { consumeGlobalTenantRateLimit } from '../../src/tenancy/global-tenant-rate-limit.mjs';

function makeKvStore() {
    const map = new Map();
    return {
        get: vi.fn(async (key, type) => {
            const value = map.get(key);
            if (value == null) return null;
            if (type === 'json') {
                return typeof value === 'string' ? JSON.parse(value) : value;
            }
            return typeof value === 'string' ? value : JSON.stringify(value);
        }),
        put: vi.fn(async (key, value) => {
            map.set(key, value);
        }),
    };
}

describe('global-tenant-rate-limit', () => {
    it('enforces limits via shared KV fallback', async () => {
        const env = { KV_GLOBAL_COUNTERS: makeKvStore() };

        const first = await consumeGlobalTenantRateLimit(env, {
            siteId: 'site-1',
            scope: 'partner:branding',
            limit: 2,
            windowSeconds: 60,
            nowMs: 1700000000000,
        });
        const second = await consumeGlobalTenantRateLimit(env, {
            siteId: 'site-1',
            scope: 'partner:branding',
            limit: 2,
            windowSeconds: 60,
            nowMs: 1700000001000,
        });
        const third = await consumeGlobalTenantRateLimit(env, {
            siteId: 'site-1',
            scope: 'partner:branding',
            limit: 2,
            windowSeconds: 60,
            nowMs: 1700000002000,
        });

        expect(first.allowed).toBe(true);
        expect(second.allowed).toBe(true);
        expect(third.allowed).toBe(false);
        expect(third.count).toBe(3);
        expect(third.source).toBe('kv');
    });

    it('prefers service binding when available', async () => {
        const env = {
            TENANT_RATE_LIMIT_COUNTER: {
                fetch: vi.fn(async () =>
                    new Response(
                        JSON.stringify({ allowed: false, count: 9, source: 'service-binding' }),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    )
                ),
            },
            KV_GLOBAL_COUNTERS: makeKvStore(),
        };

        const result = await consumeGlobalTenantRateLimit(env, {
            siteId: 'site-2',
            scope: 'tenant:update',
            limit: 5,
            windowSeconds: 120,
            nowMs: 1700000000000,
        });

        expect(result.allowed).toBe(false);
        expect(result.count).toBe(9);
        expect(result.source).toBe('service-binding');
    });

    it('bypasses when tenant id is missing', async () => {
        const result = await consumeGlobalTenantRateLimit({}, { scope: 'tenant:update' });
        expect(result.allowed).toBe(true);
        expect(result.source).toBe('bypass');
    });
});
