/**
 * Phase A6/A7 — render diagnostics persistence + admin endpoint.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock session module BEFORE importing user-cockpit.
let mockSessionUser = null;
vi.mock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(async () => mockSessionUser),
    userSiteId: vi.fn(() => 'user-oauth'),
    getRememberedEmail: vi.fn(async () => null),
}));

import {
    persistRenderDiagnostics,
    handleRenderDiagnosticsAdmin,
} from '../../src/api/user-cockpit-handler.mjs';
import {
    createRenderTelemetry,
    SECTION_REASON,
    ISSUE_KIND,
} from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

function makeKv() {
    const store = new Map();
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
    };
}

describe('persistRenderDiagnostics', () => {
    beforeEach(() => {
        mockSessionUser = null;
    });

    it('returns false when KV_ANALYTICS missing', async () => {
        const t = createRenderTelemetry();
        t.recordSection('x', 'render', SECTION_REASON.RENDERED);
        const written = await persistRenderDiagnostics({}, 'u@x.com', t, {});
        expect(written).toBe(false);
    });

    it('returns false on empty snapshot (no sections, no issues)', async () => {
        const kv = makeKv();
        const t = createRenderTelemetry();
        const written = await persistRenderDiagnostics({ KV_ANALYTICS: kv }, 'u@x.com', t, {});
        expect(written).toBe(false);
        expect(kv.put).not.toHaveBeenCalled();
    });

    it('writes a ring-buffer entry when sections are present', async () => {
        const kv = makeKv();
        const t = createRenderTelemetry();
        t.recordSection('pulse', 'render', SECTION_REASON.RENDERED);
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });

        const written = await persistRenderDiagnostics(
            { KV_ANALYTICS: kv },
            'user@x.com',
            t,
            { siteUrl: 'https://x.com', siteDomain: 'x.com' }
        );
        expect(written).toBe(true);
        expect(kv.put).toHaveBeenCalledOnce();

        const [key, payload, opts] = kv.put.mock.calls[0];
        expect(key).toBe('render-diagnostics:user@x.com');
        const parsed = JSON.parse(payload);
        expect(parsed.entries).toHaveLength(1);
        expect(parsed.entries[0].siteDomain).toBe('x.com');
        expect(parsed.entries[0].sections[0].name).toBe('pulse');
        expect(opts.expirationTtl).toBeGreaterThan(0);
    });

    it('prepends to existing ring and caps at 10 entries', async () => {
        const kv = makeKv();
        const existing = {
            updatedAt: '2026-04-23T00:00:00.000Z',
            entries: Array.from({ length: 10 }, (_, i) => ({ at: `t${i}`, counts: {}, sections: [], issues: [{ kind: 'x' }] })),
        };
        kv.store.set('render-diagnostics:user@x.com', JSON.stringify(existing));

        const t = createRenderTelemetry();
        t.recordSection('new', 'empty', SECTION_REASON.DATA_MISSING);

        await persistRenderDiagnostics({ KV_ANALYTICS: kv }, 'user@x.com', t, {});
        const [, payload] = kv.put.mock.calls[0];
        const parsed = JSON.parse(payload);
        expect(parsed.entries).toHaveLength(10); // capped
        expect(parsed.entries[0].sections[0].name).toBe('new'); // newest first
    });
});

describe('handleRenderDiagnosticsAdmin', () => {
    beforeEach(() => {
        mockSessionUser = null;
    });

    it('returns 401 when no session', async () => {
        const res = await handleRenderDiagnosticsAdmin(
            new Request('https://x/api/admin/render-diagnostics?email=u@x.com'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(401);
    });

    it('returns 401 when session is non-admin', async () => {
        mockSessionUser = { email: 'user@x.com', role: 'user' };
        const res = await handleRenderDiagnosticsAdmin(
            new Request('https://x/api/admin/render-diagnostics?email=u@x.com'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(401);
    });

    it('returns 400 when email missing', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleRenderDiagnosticsAdmin(
            new Request('https://x/api/admin/render-diagnostics'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(400);
    });

    it('returns entries when admin queries a known user', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const kv = makeKv();
        kv.store.set(
            'render-diagnostics:target@x.com',
            JSON.stringify({
                updatedAt: '2026-04-23T00:00:00.000Z',
                entries: [{ at: 'now', counts: {}, sections: [], issues: [] }],
            })
        );
        const res = await handleRenderDiagnosticsAdmin(
            new Request('https://x/api/admin/render-diagnostics?email=target@x.com'),
            { KV_ANALYTICS: kv }
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.email).toBe('target@x.com');
        expect(body.entries).toHaveLength(1);
    });

    it('returns empty entries array when user has no blob', async () => {
        mockSessionUser = { email: 'admin@x.com', role: 'admin' };
        const res = await handleRenderDiagnosticsAdmin(
            new Request('https://x/api/admin/render-diagnostics?email=unknown@x.com'),
            { KV_ANALYTICS: makeKv() }
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.entries).toEqual([]);
    });
});
