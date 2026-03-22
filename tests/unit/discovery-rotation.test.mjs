/**
 * Tests — Discovery Rotation State Manager
 *
 * Tests KV-backed rotation index tracking, Reddit cursor storage,
 * and edge cases (missing KV, corrupt data, pool wrapping).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    getAndAdvanceIndex,
    getRedditCursor,
    setRedditCursor,
} from '../../src/outbound/discovery-rotation.mjs';

// ── Mock Helpers ─────────────────────────────────────────────────────────

function createMockKV() {
    const store = {};
    return {
        get: vi.fn(async (key) => store[key] ?? null),
        put: vi.fn(async (key, val) => { store[key] = val; }),
        delete: vi.fn(async (key) => { delete store[key]; }),
        _store: store,
    };
}

// ═══════════════════════════════════════════════════════════════════════
// getAndAdvanceIndex
// ═══════════════════════════════════════════════════════════════════════

describe('getAndAdvanceIndex', () => {
    let kv;

    beforeEach(() => { kv = createMockKV(); });

    it('returns 0 on first call (no prior state)', async () => {
        const idx = await getAndAdvanceIndex(kv, 'hn', 6);
        expect(idx).toBe(0);
    });

    it('stores next index in KV after call', async () => {
        await getAndAdvanceIndex(kv, 'hn', 6);
        const stored = JSON.parse(kv._store['outbound:rotation:hn']);
        expect(stored.index).toBe(1);
    });

    it('returns stored index on subsequent calls', async () => {
        kv._store['outbound:rotation:hn'] = JSON.stringify({ index: 3 });

        const idx = await getAndAdvanceIndex(kv, 'hn', 6);
        expect(idx).toBe(3);

        // Next call should advance
        const stored = JSON.parse(kv._store['outbound:rotation:hn']);
        expect(stored.index).toBe(4);
    });

    it('wraps around to 0 when reaching pool end', async () => {
        kv._store['outbound:rotation:apollo'] = JSON.stringify({ index: 3 });

        const idx = await getAndAdvanceIndex(kv, 'apollo', 4); // poolSize=4, index=3 → returns 3
        expect(idx).toBe(3);

        // Next index wraps to 0
        const stored = JSON.parse(kv._store['outbound:rotation:apollo']);
        expect(stored.index).toBe(0);
    });

    it('handles index exceeding pool size (stale state)', async () => {
        // Pool was reduced from 10 to 6 but stored index is still 8
        kv._store['outbound:rotation:hn'] = JSON.stringify({ index: 8 });

        const idx = await getAndAdvanceIndex(kv, 'hn', 6);
        // 8 % 6 = 2
        expect(idx).toBe(2);
    });

    it('handles corrupt KV data gracefully', async () => {
        kv._store['outbound:rotation:hn'] = 'not-json!!!';

        const idx = await getAndAdvanceIndex(kv, 'hn', 6);
        expect(idx).toBe(0); // Falls back to 0
    });

    it('returns 0 when kv is null', async () => {
        const idx = await getAndAdvanceIndex(null, 'hn', 6);
        expect(idx).toBe(0);
    });

    it('returns 0 when poolSize is 0', async () => {
        const idx = await getAndAdvanceIndex(kv, 'hn', 0);
        expect(idx).toBe(0);
    });

    it('returns 0 when poolSize is negative', async () => {
        const idx = await getAndAdvanceIndex(kv, 'hn', -1);
        expect(idx).toBe(0);
    });

    it('uses separate keys for different sources', async () => {
        await getAndAdvanceIndex(kv, 'hn', 6);
        await getAndAdvanceIndex(kv, 'reddit', 12);
        await getAndAdvanceIndex(kv, 'apollo', 4);

        expect(JSON.parse(kv._store['outbound:rotation:hn']).index).toBe(1);
        expect(JSON.parse(kv._store['outbound:rotation:reddit']).index).toBe(1);
        expect(JSON.parse(kv._store['outbound:rotation:apollo']).index).toBe(1);
    });

    it('passes expiration TTL to KV put', async () => {
        await getAndAdvanceIndex(kv, 'hn', 6);
        expect(kv.put).toHaveBeenCalledWith(
            'outbound:rotation:hn',
            expect.any(String),
            expect.objectContaining({ expirationTtl: expect.any(Number) })
        );
    });
});

// ═══════════════════════════════════════════════════════════════════════
// getRedditCursor
// ═══════════════════════════════════════════════════════════════════════

describe('getRedditCursor', () => {
    let kv;

    beforeEach(() => { kv = createMockKV(); });

    it('returns null when no cursor is stored', async () => {
        const cursor = await getRedditCursor(kv, 'SaaS');
        expect(cursor).toBeNull();
    });

    it('returns stored cursor', async () => {
        kv._store['outbound:rotation:reddit:cursor:SaaS'] = 't3_abc123';
        const cursor = await getRedditCursor(kv, 'SaaS');
        expect(cursor).toBe('t3_abc123');
    });

    it('returns null when kv is null', async () => {
        const cursor = await getRedditCursor(null, 'SaaS');
        expect(cursor).toBeNull();
    });

    it('uses subreddit-specific keys', async () => {
        kv._store['outbound:rotation:reddit:cursor:startups'] = 't3_xxx';
        kv._store['outbound:rotation:reddit:cursor:webdev'] = 't3_yyy';

        expect(await getRedditCursor(kv, 'startups')).toBe('t3_xxx');
        expect(await getRedditCursor(kv, 'webdev')).toBe('t3_yyy');
    });
});

// ═══════════════════════════════════════════════════════════════════════
// setRedditCursor
// ═══════════════════════════════════════════════════════════════════════

describe('setRedditCursor', () => {
    let kv;

    beforeEach(() => { kv = createMockKV(); });

    it('stores cursor in KV', async () => {
        await setRedditCursor(kv, 'SaaS', 't3_new');
        expect(kv._store['outbound:rotation:reddit:cursor:SaaS']).toBe('t3_new');
    });

    it('passes 7-day TTL', async () => {
        await setRedditCursor(kv, 'SaaS', 't3_new');
        expect(kv.put).toHaveBeenCalledWith(
            'outbound:rotation:reddit:cursor:SaaS',
            't3_new',
            expect.objectContaining({ expirationTtl: 86400 * 7 })
        );
    });

    it('does not throw when kv is null', async () => {
        await expect(setRedditCursor(null, 'SaaS', 't3_new')).resolves.toBeUndefined();
    });

    it('handles null cursor (no-op)', async () => {
        await setRedditCursor(kv, 'SaaS', null);
        // null cursor should not store anything (guard in implementation)
        // The put is only called when cursor is truthy
        expect(kv._store['outbound:rotation:reddit:cursor:SaaS']).toBeUndefined();
    });
});
