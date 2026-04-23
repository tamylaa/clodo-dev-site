/**
 * Phase 1.8-1.11: Handler Integration Tests
 * Tests all three adapters + shared utilities, with comprehensive edge cases.
 * Response shape from wrappers: { ok, value, error, classification, key, family }
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    UserCockpitIntegration,
    CockpitDataApiIntegration,
    RecommendationsApiIntegration,
    withTimeoutRetry,
    handleCorruptedData,
    validateEmailOwnership,
    createSharedTelemetryBuffer,
} from '../../src/config/handler-integrations.mjs';

// minimal KV mock that mirrors Cloudflare KV API
class MockKV {
    constructor() { this.store = {}; }
    async get(key, format = 'json') {
        const raw = this.store[key];
        if (raw === undefined) return null;
        if (format === 'text') return typeof raw === 'object' ? JSON.stringify(raw) : raw;
        if (typeof raw === 'object') return raw;
        try { return JSON.parse(raw); } catch { throw new Error(`JSON parse error for ${key}`); }
    }
    async put(key, value, _opts = {}) {
        this.store[key] = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return value; } })() : value;
    }
    async delete(key) { delete this.store[key]; }
}

function makeEnv(kv) { return { KV_ANALYTICS: kv }; }

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1.8-1.9 UserCockpitIntegration
// ─────────────────────────────────────────────────────────────────────────────
describe('UserCockpitIntegration', () => {
    let kv, env, svc;
    beforeEach(() => {
        kv = new MockKV();
        env = makeEnv(kv);
        svc = new UserCockpitIntegration(env);
    });

    describe('readConsolidated', () => {
        it('returns ok+value on cache hit', async () => {
            await kv.put('user:a@b.com:latest-consolidated', { impressions: 1000 });
            const r = await svc.readConsolidated('a@b.com');
            expect(r.ok).toBe(true);
            expect(r.value.impressions).toBe(1000);
        });

        it('returns ok=false + classification on miss', async () => {
            const r = await svc.readConsolidated('nobody@b.com');
            expect(r.ok).toBe(false);
            expect(r.classification).toBeDefined();
        });

        it('throws on missing email', async () => {
            await expect(svc.readConsolidated(null)).rejects.toThrow();
        });
    });

    describe('writeConsolidated', () => {
        it('returns ok=true and persists data', async () => {
            const r = await svc.writeConsolidated('a@b.com', { clicks: 50 });
            expect(r.ok).toBe(true);
            const back = await svc.readConsolidated('a@b.com');
            expect(back.ok).toBe(true);
            expect(back.value.clicks).toBe(50);
        });

        it('throws on missing email', async () => {
            await expect(svc.writeConsolidated(null, {})).rejects.toThrow();
        });

        it('throws on null data', async () => {
            await expect(svc.writeConsolidated('a@b.com', null)).rejects.toThrow();
        });
    });

    describe('readAiResult', () => {
        it('reads user-scoped AI result', async () => {
            await kv.put('user:a@b.com:latest-ai-result', { forecast: 'growth' });
            const r = await svc.readAiResult('a@b.com');
            expect(r.ok).toBe(true);
            expect(r.value.forecast).toBe('growth');
        });

        it('returns ok=false on miss (no tenant fallback)', async () => {
            const r = await svc.readAiResult('nobody@b.com');
            expect(r.ok).toBe(false);
        });

        it('throws on missing email', async () => {
            await expect(svc.readAiResult(null)).rejects.toThrow();
        });
    });

    describe('writeAiResult', () => {
        it('writes to user scope and returns ok', async () => {
            const r = await svc.writeAiResult('a@b.com', { forecast: 'up' });
            expect(r.ok).toBe(true);
            const user = await kv.get('user:a@b.com:latest-ai-result');
            expect(user.forecast).toBe('up');
        });

        it('throws on missing email', async () => {
            await expect(svc.writeAiResult(null, {})).rejects.toThrow();
        });
    });

    describe('acquireExtractionLock', () => {
        it('acquires lock when key is free', async () => {
            const r = await svc.acquireExtractionLock('a@b.com', 'hash1', 1);
            expect(r.acquired).toBe(true);
            expect(r.requestId).toBeDefined();
            expect(r.key).toContain('gsc-extraction-lock');
        });

        it('fails after maxRetries when lock is held', async () => {
            const lockKey = 'user:a@b.com:gsc-extraction-lock:hash1';
            await kv.put(lockKey, { requestId: 'other', acquiredAt: Date.now() });
            const r = await svc.acquireExtractionLock('a@b.com', 'hash1', 1);
            expect(r.acquired).toBe(false);
            expect(r.error).toBeDefined();
        });

        it('throws on missing arguments', async () => {
            await expect(svc.acquireExtractionLock(null, 'hash')).rejects.toThrow();
            await expect(svc.acquireExtractionLock('a@b.com', null)).rejects.toThrow();
        });
    });

    describe('releaseExtractionLock', () => {
        it('removes the lock key', async () => {
            const lockKey = 'user:a@b.com:gsc-extraction-lock:hash1';
            await kv.put(lockKey, { requestId: 'mine' });
            await svc.releaseExtractionLock(lockKey, 'mine');
            const after = await kv.get(lockKey);
            expect(after).toBeNull();
        });
    });

    describe('getTelemetrySnapshot', () => {
        it('returns a snapshot object with timestamp', () => {
            const snap = svc.getTelemetrySnapshot();
            expect(snap).toBeDefined();
            expect(snap.timestamp).toBeDefined();
        });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1.10 CockpitDataApiIntegration
// ─────────────────────────────────────────────────────────────────────────────
describe('CockpitDataApiIntegration', () => {
    let kv, env, svc;
    beforeEach(() => {
        kv = new MockKV();
        env = makeEnv(kv);
        svc = new CockpitDataApiIntegration(env);
    });

    describe('readConsolidated', () => {
        it('reads consolidated data', async () => {
            await kv.put('user:x@y.com:latest-consolidated', { impressions: 200 });
            const r = await svc.readConsolidated('x@y.com');
            expect(r.ok).toBe(true);
            expect(r.value.impressions).toBe(200);
        });
    });

    describe('readVariantCache', () => {
        it('reads variant cache on hit', async () => {
            await kv.put('user:x@y.com:variant-cache:v1', { precomputed: true });
            const r = await svc.readVariantCache('x@y.com', 'v1');
            expect(r.ok).toBe(true);
            expect(r.value.precomputed).toBe(true);
        });

        it('returns ok=false on miss', async () => {
            const r = await svc.readVariantCache('x@y.com', 'missing');
            expect(r.ok).toBe(false);
        });
    });

    describe('writeVariantMetadata', () => {
        it('persists metadata', async () => {
            const r = await svc.writeVariantMetadata('x@y.com', 'v1', { hasRanked: true });
            expect(r.ok).toBe(true);
        });
    });

    describe('readMultipleWithFallback', () => {
        it('reads all keys on full hit', async () => {
            await kv.put('user:x@y.com:latest-consolidated', { score: 1 });
            await kv.put('user:x@y.com:latest-ai-result', { recs: [] });

            const specs = [
                { family: 'latest-consolidated', key: 'user:x@y.com:latest-consolidated' },
                { family: 'latest-ai-result', key: 'user:x@y.com:latest-ai-result' },
            ];
            const { results, errors, partialSuccess } = await svc.readMultipleWithFallback(specs);

            expect(results['latest-consolidated'].ok).toBe(true);
            expect(results['latest-ai-result'].ok).toBe(true);
            expect(errors.length).toBe(0);
            expect(partialSuccess).toBe(true);
        });

        it('partial success when one key misses and has a fallback', async () => {
            await kv.put('tenant:latest-consolidated', { score: 5 });

            const specs = [{ family: 'latest-consolidated', key: 'user:x@y.com:latest-consolidated' }];
            const fallbacks = [{ family: 'latest-consolidated', key: 'tenant:latest-consolidated' }];
            const { results, errors } = await svc.readMultipleWithFallback(specs, fallbacks);

            expect(results['latest-consolidated'].ok).toBe(true);
            expect(results['latest-consolidated'].value.score).toBe(5);
            expect(errors.length).toBe(0);
        });

        it('records error when key misses and has no fallback', async () => {
            const specs = [{ family: 'latest-ai-result', key: 'user:x@y.com:latest-ai-result' }];
            const { results, errors } = await svc.readMultipleWithFallback(specs);
            expect(errors.length).toBe(1);
            expect(errors[0].family).toBe('latest-ai-result');
        });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1.11 RecommendationsApiIntegration
// ─────────────────────────────────────────────────────────────────────────────
describe('RecommendationsApiIntegration', () => {
    let kv, env, svc;
    beforeEach(() => {
        kv = new MockKV();
        env = makeEnv(kv);
        svc = new RecommendationsApiIntegration(env);
    });

    describe('readPrecomputed', () => {
        it('returns ranked array on precompute hit', async () => {
            await kv.put('user:a@b.com:precomputed-insights:h1', {
                ranked: [{ rank: 1, title: 'Fix title' }],
            });
            const r = await svc.readPrecomputed('a@b.com', 'h1');
            expect(r.source).toBe('precompute');
            expect(r.ranked.length).toBe(1);
        });

        it('returns null on miss', async () => {
            const r = await svc.readPrecomputed('a@b.com', 'missing');
            expect(r).toBeNull();
        });

        it('returns null if ranked array is empty', async () => {
            await kv.put('user:a@b.com:precomputed-insights:h1', { ranked: [] });
            const r = await svc.readPrecomputed('a@b.com', 'h1');
            expect(r).toBeNull();
        });
    });

    describe('readConsolidated', () => {
        it('reads consolidated data for user (no tenant fallback)', async () => {
            await kv.put('user:a@b.com:latest-consolidated', { insights: 'direct' });
            const r = await svc.readConsolidated('a@b.com');
            expect(r.ok).toBe(true);
            expect(r.value.insights).toBe('direct');
        });

        it('returns ok=false on miss (no tenant fallback)', async () => {
            const r = await svc.readConsolidated('nobody@b.com');
            expect(r.ok).toBe(false);
        });
    });

    describe('readAiResult', () => {
        it('reads AI result', async () => {
            await kv.put('user:a@b.com:latest-ai-result', { recs: [1, 2, 3] });
            const r = await svc.readAiResult('a@b.com');
            expect(r.ok).toBe(true);
            expect(r.value.recs.length).toBe(3);
        });
    });

    describe('writeRecommendationCache', () => {
        it('writes recommendation cache', async () => {
            const r = await svc.writeRecommendationCache('a@b.com', { ranked: [] });
            expect(r.ok).toBe(true);
        });
    });

    describe('fallbackChain', () => {
        it('returns precompute first when available', async () => {
            await kv.put('user:a@b.com:precomputed-insights:h1', {
                ranked: [{ rank: 1, title: 'precomputed rec' }],
            });
            const r = await svc.fallbackChain('a@b.com', 'h1');
            expect(r.source).toBe('precompute');
        });

        it('returns computed when precompute misses but consolidated+AI present', async () => {
            await kv.put('user:a@b.com:latest-consolidated', { score: 1 });
            await kv.put('user:a@b.com:latest-ai-result', { recs: [] });
            const r = await svc.fallbackChain('a@b.com', 'h1');
            expect(r.source).toBe('computed');
            expect(r.consolidated).toBeDefined();
        });

        it('returns safe empty state when all caches miss', async () => {
            const r = await svc.fallbackChain('nobody@b.com', 'h1');
            expect(r.source).toBe('none');
            expect(Array.isArray(r.ranked)).toBe(true);
            expect(r.error).toBeDefined();
        });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Shared utilities
// ─────────────────────────────────────────────────────────────────────────────
describe('withTimeoutRetry', () => {
    it('succeeds on first attempt', async () => {
        const fn = vi.fn().mockResolvedValue('ok');
        expect(await withTimeoutRetry(fn, 3, 1000)).toBe('ok');
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it('retries and succeeds on 3rd attempt', async () => {
        let calls = 0;
        const fn = vi.fn(async () => {
            if (++calls < 3) throw new Error('transient');
            return 'ok';
        });
        expect(await withTimeoutRetry(fn, 3, 100)).toBe('ok');
        expect(calls).toBe(3);
    });

    it('throws after maxRetries exhausted', async () => {
        const fn = vi.fn(async () => { throw new Error('always fails'); });
        await expect(withTimeoutRetry(fn, 2, 100)).rejects.toThrow('always fails');
    });
});

describe('handleCorruptedData', () => {
    it('returns fallback for corrupted classification', () => {
        expect(handleCorruptedData({ type: 'corrupted' }, { safe: true })).toEqual({ safe: true });
    });
    it('returns {} when no fallback given for schema-mismatch', () => {
        expect(handleCorruptedData({ type: 'schema-mismatch' })).toEqual({});
    });
    it('rethrows unrecognised errors', () => {
        expect(() => handleCorruptedData(new Error('oops'))).toThrow('oops');
    });
});

describe('validateEmailOwnership', () => {
    it('allows matching emails', () => {
        expect(() => validateEmailOwnership('a@b.com', 'a@b.com')).not.toThrow();
    });
    it('throws on mismatch', () => {
        expect(() => validateEmailOwnership('a@b.com', 'x@y.com')).toThrow('Unauthorized');
    });
});

describe('createSharedTelemetryBuffer', () => {
    it('creates a buffer', () => {
        const buf = createSharedTelemetryBuffer();
        expect(buf).toBeDefined();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Edge case integration scenarios
// ─────────────────────────────────────────────────────────────────────────────
describe('Edge cases', () => {
    it('concurrent lock attempts: at least one succeeds, both return well-formed responses', async () => {
        // Note: the in-memory MockKV has no atomic CAS, so both callers may
        // read the key as free in the same tick and both succeed.
        // This test therefore verifies response shape, not exclusion.
        const kv = new MockKV();
        const svc1 = new UserCockpitIntegration(makeEnv(kv));
        const svc2 = new UserCockpitIntegration(makeEnv(kv));
        const [r1, r2] = await Promise.all([
            svc1.acquireExtractionLock('a@b.com', 'hashA', 1),
            svc2.acquireExtractionLock('a@b.com', 'hashA', 1),
        ]);
        // Both responses have a stable shape regardless of outcome
        for (const r of [r1, r2]) {
            expect(typeof r.acquired).toBe('boolean');
        }
        // At least one must succeed
        const successes = [r1.acquired, r2.acquired].filter(Boolean).length;
        expect(successes).toBeGreaterThanOrEqual(1);
    });

    it('cross-tenant isolation: wrong email throws', () => {
        expect(() => validateEmailOwnership('a@b.com', 'evil@b.com')).toThrow();
    });

    it('fallbackChain is safe against total cache miss', async () => {
        const svc = new RecommendationsApiIntegration(makeEnv(new MockKV()));
        const r = await svc.fallbackChain('ghost@b.com', 'h1');
        expect(r.source).toBe('none');
        expect(r.ranked).toHaveLength(0);
    });
});
