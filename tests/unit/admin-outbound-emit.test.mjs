/**
 * Tests — handleAdminOutboundEmit
 *
 * Covers:
 *   - Unauthorized access rejection
 *   - Dry-run mode (no side effects)
 *   - KV dedupe (already-emitted skip)
 *   - Successful event emission + KV flag write
 *   - Event emission failure handling
 *   - Batch size capping
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock middleware auth — control per-test
const mockIsServiceBindingOrAdmin = vi.fn(() => true);
vi.mock('../../src/workers/middleware.mjs', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        isServiceBindingOrAdmin: (...args) => mockIsServiceBindingOrAdmin(...args),
        jsonError: actual.jsonError,
    };
});

// Mock event bus
const mockEmitPlatformEvent = vi.fn(async () => ({ forwarded: true }));
vi.mock('../../src/platform/event-bus.mjs', () => ({
    PLATFORM_EVENTS: { OUTBOUND_PROSPECT_ENRICHED: 'outbound.prospect.enriched' },
    emitPlatformEvent: (...args) => mockEmitPlatformEvent(...args),
}));

const { handleAdminOutboundEmit } = await import('../../src/workers/admin-outbound-dashboard.mjs');

// ── Helpers ──────────────────────────────────────────────────────────────

function createMockContext({ body = {}, prospects = [], kvStore = new Map() } = {}) {
    const dbQueries = [];
    const kvPuts = [];

    const env = {
        ADMIN_TOKEN: 'test-admin-token',
        DB: {
            prepare: vi.fn((sql) => ({
                bind: vi.fn(function (...params) {
                    dbQueries.push({ sql, params });
                    return this;
                }),
                all: vi.fn(async () => ({ results: prospects })),
            })),
        },
        KV_ANALYTICS: {
            get: vi.fn(async (key) => kvStore.get(key) ?? null),
            put: vi.fn(async (key, value, opts) => {
                kvPuts.push({ key, value, opts });
                kvStore.set(key, value);
            }),
        },
    };

    const c = {
        req: {
            raw: new Request('https://visibility.clodo.dev/admin/outbound/emit', {
                method: 'POST',
                headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}` },
                body: JSON.stringify(body),
            }),
            json: vi.fn(async () => body),
        },
        env,
        json: vi.fn((data) => new Response(JSON.stringify(data), {
            headers: { 'Content-Type': 'application/json' },
        })),
        _dbQueries: dbQueries,
        _kvPuts: kvPuts,
    };

    return c;
}

function makeProspect(overrides = {}) {
    return {
        id: 1,
        domain: 'example.com',
        company_name: 'Example Inc',
        contact_email: 'cto@example.com',
        contact_name: 'Jane Doe',
        source: 'hackernews',
        score: 75,
        raw_data: JSON.stringify({ auditScore: 62, auditGrade: 'C', issueCount: 5 }),
        tech_stack: JSON.stringify(['react', 'next.js']),
        description: 'A test company',
        ...overrides,
    };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('handleAdminOutboundEmit', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockIsServiceBindingOrAdmin.mockReturnValue(true);
        mockEmitPlatformEvent.mockResolvedValue({ forwarded: true });
        vi.spyOn(console, 'log').mockImplementation(() => { });
    });

    // ── Auth ─────────────────────────────────────────────────────────

    it('rejects unauthorized requests with 403', async () => {
        mockIsServiceBindingOrAdmin.mockReturnValue(false);
        const c = createMockContext();
        const res = await handleAdminOutboundEmit(c);
        const body = await res.json();
        expect(res.status).toBe(403);
        expect(body.error).toContain('Unauthorized');
    });

    it('allows admin-authenticated requests', async () => {
        const c = createMockContext({ prospects: [] });
        const res = await handleAdminOutboundEmit(c);
        expect(res.status).toBe(200);
    });

    // ── Dry Run ──────────────────────────────────────────────────────

    it('returns would-emit status in dry-run mode without side effects', async () => {
        const prospect = makeProspect();
        const c = createMockContext({ body: { dryRun: true }, prospects: [prospect] });
        const res = await handleAdminOutboundEmit(c);
        const body = JSON.parse(await res.text());
        expect(body.ok).toBe(true);
        expect(body.dryRun).toBe(true);
        expect(body.emitted).toBe(1);
        expect(body.prospects[0].status).toBe('would-emit');
        // No event emission should have occurred
        expect(mockEmitPlatformEvent).not.toHaveBeenCalled();
        // No KV flag should have been written
        expect(c._kvPuts).toHaveLength(0);
    });

    // ── KV Dedupe ────────────────────────────────────────────────────

    it('skips already-emitted prospects via KV flag', async () => {
        const prospect = makeProspect({ id: 42 });
        const kvStore = new Map([['emit:outbound:42', '2025-01-01T00:00:00.000Z']]);
        const c = createMockContext({ prospects: [prospect], kvStore });
        const res = await handleAdminOutboundEmit(c);
        const body = JSON.parse(await res.text());
        expect(body.skipped).toBe(1);
        expect(body.emitted).toBe(0);
        expect(body.prospects[0].status).toBe('skipped');
        expect(mockEmitPlatformEvent).not.toHaveBeenCalled();
    });

    // ── Successful Emission ──────────────────────────────────────────

    it('emits event and writes KV flag for new prospects', async () => {
        const prospect = makeProspect({ id: 7 });
        const c = createMockContext({ prospects: [prospect] });
        const res = await handleAdminOutboundEmit(c);
        const body = JSON.parse(await res.text());
        expect(body.ok).toBe(true);
        expect(body.emitted).toBe(1);
        expect(body.forwarded).toBe(1);
        expect(mockEmitPlatformEvent).toHaveBeenCalledTimes(1);
        // KV flag should be written
        expect(c._kvPuts).toHaveLength(1);
        expect(c._kvPuts[0].key).toBe('emit:outbound:7');
        expect(c._kvPuts[0].opts.expirationTtl).toBe(30 * 86400);
    });

    // ── Event Emission Failure ───────────────────────────────────────

    it('counts errors when emitPlatformEvent throws', async () => {
        mockEmitPlatformEvent.mockRejectedValueOnce(new Error('Event bus down'));
        const prospect = makeProspect({ id: 99 });
        const c = createMockContext({ prospects: [prospect] });
        const res = await handleAdminOutboundEmit(c);
        const body = JSON.parse(await res.text());
        expect(body.errors).toBe(1);
        expect(body.emitted).toBe(0);
        expect(body.prospects[0].error).toBe('Event bus down');
    });

    // ── Batch Size ───────────────────────────────────────────────────

    it('caps batch size at 100', async () => {
        const c = createMockContext({ body: { batchSize: 500 }, prospects: [] });
        await handleAdminOutboundEmit(c);
        // DB query should have been bound with 100
        const dbQuery = c._dbQueries[0];
        expect(dbQuery.params[0]).toBe(100);
    });

    it('defaults batch size to 20', async () => {
        const c = createMockContext({ body: {}, prospects: [] });
        await handleAdminOutboundEmit(c);
        const dbQuery = c._dbQueries[0];
        expect(dbQuery.params[0]).toBe(20);
    });

    // ── Mixed batch ──────────────────────────────────────────────────

    it('handles mix of skipped, emitted, and errored in one batch', async () => {
        const kvStore = new Map([['emit:outbound:1', 'already']]);
        mockEmitPlatformEvent
            .mockResolvedValueOnce({ forwarded: true })   // prospect 2
            .mockRejectedValueOnce(new Error('Timeout'));  // prospect 3

        const prospects = [
            makeProspect({ id: 1 }),  // will be skipped (already in KV)
            makeProspect({ id: 2 }),  // will succeed
            makeProspect({ id: 3 }),  // will error
        ];
        const c = createMockContext({ prospects, kvStore });
        const res = await handleAdminOutboundEmit(c);
        const body = JSON.parse(await res.text());
        expect(body.skipped).toBe(1);
        expect(body.emitted).toBe(1);
        expect(body.errors).toBe(1);
        expect(body.total).toBe(3);
    });

    // ── Malformed data tolerance ─────────────────────────────────────

    it('handles null raw_data and tech_stack gracefully', async () => {
        const prospect = makeProspect({ id: 5, raw_data: null, tech_stack: null });
        const c = createMockContext({ prospects: [prospect] });
        const res = await handleAdminOutboundEmit(c);
        const body = JSON.parse(await res.text());
        expect(body.emitted).toBe(1);
        expect(body.errors).toBe(0);
    });
});
