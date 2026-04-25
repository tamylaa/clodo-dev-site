/**
 * A9 admin observability endpoints — list / read / warm.
 *
 * Covers `handleAdminUserCockpitCacheList`,
 * `handleAdminUserConsolidatedRead`, and `handleAdminUserCockpitWarm`
 * exported from `src/api/user-cockpit-handler.mjs`.
 *
 * Warm happy-path is exercised at integration-test depth (live OAuth +
 * GSC fetch); here we only assert auth + input-validation branches.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

let mockSessionUser = null;
vi.mock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(async () => mockSessionUser),
    userSiteId: vi.fn((email) => `user-${email}`),
    getRememberedEmail: vi.fn(async () => null),
}));

import {
    handleAdminUserCockpitCacheList,
    handleAdminUserConsolidatedRead,
    handleAdminUserCockpitWarm,
} from '../../src/api/user-cockpit-handler.mjs';
import { CONSOLIDATED_SCHEMA_VERSION } from '../../src/config/consolidated-cache.mjs';

function makeKv(seed = {}) {
    const store = new Map(Object.entries(seed));
    return {
        store,
        get: vi.fn(async (key, type) => {
            if (!store.has(key)) return null;
            const v = store.get(key);
            return type === 'json' ? JSON.parse(v) : v;
        }),
        put: vi.fn(async (key, value) => {
            store.set(key, value);
        }),
        list: vi.fn(async ({ prefix, limit, cursor } = {}) => {
            const allKeys = Array.from(store.keys()).filter((k) => k.startsWith(prefix || ''));
            const startIdx = cursor ? Math.max(0, allKeys.indexOf(cursor) + 1) : 0;
            const slice = allKeys.slice(startIdx, startIdx + (limit || 1000));
            const next = startIdx + slice.length;
            return {
                keys: slice.map((name) => ({ name })),
                cursor: next < allKeys.length ? slice[slice.length - 1] : null,
                list_complete: next >= allKeys.length,
            };
        }),
    };
}

beforeEach(() => {
    mockSessionUser = null;
});

describe('handleAdminUserCockpitCacheList', () => {
    it('returns 401 when no session', async () => {
        const res = await handleAdminUserCockpitCacheList(
            new Request('https://x/api/admin/users/cockpit-cache'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(401);
    });

    it('returns 401 when session is non-admin', async () => {
        mockSessionUser = { email: 'u@x.com', role: 'user' };
        const res = await handleAdminUserCockpitCacheList(
            new Request('https://x/api/admin/users/cockpit-cache'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(401);
    });

    it('returns 500 when KV not bound', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleAdminUserCockpitCacheList(
            new Request('https://x/api/admin/users/cockpit-cache'),
            { KV_ANALYTICS: null }
        );
        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.error).toBe('kv-not-bound');
    });

    it('classifies entries correctly across schema versions', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const kv = makeKv({
            'user:current@x.com:latest-consolidated': JSON.stringify({
                _schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
                _writtenBy: 'user-cockpit-bg',
                _writtenAt: 1714000000000,
                siteUrl: 'https://current.example',
                days: 90,
                data: { metadata: { sourceHealth: [] } },
            }),
            'user:legacy@x.com:latest-consolidated': JSON.stringify({
                _schemaVersion: 'v1',
                cachedAt: 1714000000000,
            }),
            'user:bare@x.com:latest-consolidated': JSON.stringify({
                cachedAt: 1714000000000,
            }),
            // Unrelated user-scoped key — should not appear in the entries list.
            'user:noise@x.com:selected-site': 'https://noise.example',
        });

        const res = await handleAdminUserCockpitCacheList(
            new Request('https://x/api/admin/users/cockpit-cache?limit=100'),
            { KV_ANALYTICS: kv }
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.consolidatedEntries).toBe(3);
        expect(body.counts.current).toBe(1);
        expect(body.counts['legacy-v1']).toBe(1);
        expect(body.counts.unversioned).toBe(1);
        const emails = body.entries.map((e) => e.email).sort();
        expect(emails).toEqual(['bare@x.com', 'current@x.com', 'legacy@x.com']);
    });

    it('caps limit at the documented maximum', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const kv = makeKv();
        await handleAdminUserCockpitCacheList(
            new Request('https://x/api/admin/users/cockpit-cache?limit=99999'),
            { KV_ANALYTICS: kv }
        );
        const callArg = kv.list.mock.calls[0][0];
        expect(callArg.limit).toBeLessThanOrEqual(200);
    });
});

describe('handleAdminUserConsolidatedRead', () => {
    it('returns 401 when no session', async () => {
        const res = await handleAdminUserConsolidatedRead(
            new Request('https://x/api/admin/users/u@x.com/consolidated'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(401);
    });

    it('returns 400 when email path segment cannot be parsed', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleAdminUserConsolidatedRead(
            new Request('https://x/api/admin/no-email-here'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(400);
    });

    it('returns classification + sourceHealth summary for current payload', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const kv = makeKv({
            'user:t@x.com:latest-consolidated': JSON.stringify({
                _schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
                _writtenBy: 'user-cockpit-bg',
                _writtenAt: 1714000000000,
                siteUrl: 'https://t.example',
                days: 90,
                data: {
                    metadata: {
                        sourceHealth: [
                            { source: 'gsc', status: 'ok' },
                            { source: 'bing', status: 'skipped', reason: 'not-connected' },
                        ],
                    },
                },
            }),
        });
        const res = await handleAdminUserConsolidatedRead(
            new Request('https://x/api/admin/users/t@x.com/consolidated'),
            { KV_ANALYTICS: kv }
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.email).toBe('t@x.com');
        expect(body.classification).toBe('current');
        expect(body.isCurrent).toBe(true);
        expect(body.sourceHealth).toHaveLength(2);
        expect(body.sourceHealth[1].reason).toBe('not-connected');
        expect(body.payload).toBeUndefined(); // omitted by default
    });

    it('returns full payload when ?full=1 is set', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const kv = makeKv({
            'user:t@x.com:latest-consolidated': JSON.stringify({
                _schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
                data: { keep: 'me' },
            }),
        });
        const res = await handleAdminUserConsolidatedRead(
            new Request('https://x/api/admin/users/t@x.com/consolidated?full=1'),
            { KV_ANALYTICS: kv }
        );
        const body = await res.json();
        expect(body.payload).toBeDefined();
        expect(body.payload.data.keep).toBe('me');
    });

    it('reports classification=missing when key is absent', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleAdminUserConsolidatedRead(
            new Request('https://x/api/admin/users/ghost@x.com/consolidated'),
            { KV_ANALYTICS: makeKv() }
        );
        const body = await res.json();
        expect(body.classification).toBe('missing');
        expect(body.isCurrent).toBe(false);
    });
});

describe('handleAdminUserCockpitWarm — auth + input validation', () => {
    it('returns 401 when no session', async () => {
        const res = await handleAdminUserCockpitWarm(
            new Request('https://x/api/admin/users/u@x.com/warm', { method: 'POST' }),
            { KV_ANALYTICS: makeKv() },
            { withSiteId: () => ({ siteId: 'user-u@x.com' }) }
        );
        expect(res.status).toBe(401);
    });

    it('returns 400 when email path segment is missing', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleAdminUserCockpitWarm(
            new Request('https://x/api/admin/users/_/no-warm-here', { method: 'POST' }),
            { KV_ANALYTICS: makeKv() },
            { withSiteId: () => ({ siteId: 'user-u@x.com' }) }
        );
        expect(res.status).toBe(400);
    });

    it('returns 500 when tenant cannot be re-scoped', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleAdminUserCockpitWarm(
            new Request('https://x/api/admin/users/u@x.com/warm', { method: 'POST' }),
            { KV_ANALYTICS: makeKv() },
            null
        );
        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.error).toBe('tenant-context-missing');
    });
});
