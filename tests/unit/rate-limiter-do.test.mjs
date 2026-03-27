import { describe, it, expect, vi } from 'vitest';
import { RateLimiterDO } from '../../src/durables/rate-limiter-do.mjs';
import { checkRateLimit } from '../../src/workers/middleware.mjs';

class InMemoryDOStorage {
    constructor() {
        this._data = new Map();
        this._alarmAt = null;
        this._tail = Promise.resolve();
    }

    transaction(callback) {
        const run = this._tail.then(() => callback(this));
        this._tail = Promise.resolve(run).catch(() => { });
        return run;
    }

    get(key) {
        return this._data.has(key) ? this._data.get(key) : undefined;
    }

    put(key, value) {
        this._data.set(key, value);
    }

    async delete(key) {
        this._data.delete(key);
    }

    async deleteAll() {
        this._data.clear();
        this._alarmAt = null;
    }

    async setAlarm(at) {
        this._alarmAt = at;
    }

    async getAlarm() {
        return this._alarmAt;
    }
}

function createRateLimiterDO() {
    const storage = new InMemoryDOStorage();
    const state = { storage };
    const env = {};
    return { instance: new RateLimiterDO(state, env), storage };
}

async function check(instance, limit, windowSeconds) {
    const response = await instance.fetch(new Request('https://rate-limiter/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit, windowSeconds }),
    }));
    return response.json();
}

describe('RateLimiterDO (T5-03)', () => {
    it('TEST A - 100 concurrent increments exact count', async () => {
        const { instance, storage } = createRateLimiterDO();

        const results = await Promise.all(
            Array.from({ length: 100 }, () => check(instance, 10, 60))
        );

        const allowed = results.filter((r) => r.allowed).length;
        const denied = results.filter((r) => !r.allowed).length;

        expect(allowed).toBe(10);
        expect(denied).toBe(90);

        const statsResponse = await instance.fetch(new Request('https://rate-limiter/stats'));
        const stats = await statsResponse.json();
        expect(stats.count).toBe(10);
        expect(storage.get('count')).toBe(10);
    });

    it('TEST B - window expiry resets counter', async () => {
        const { instance } = createRateLimiterDO();

        const firstWindow = await Promise.all(
            Array.from({ length: 5 }, () => check(instance, 5, 1))
        );
        expect(firstWindow.every((r) => r.allowed)).toBe(true);

        await new Promise((resolve) => setTimeout(resolve, 1100));

        const secondWindow = await Promise.all(
            Array.from({ length: 5 }, () => check(instance, 5, 1))
        );
        expect(secondWindow.every((r) => r.allowed)).toBe(true);
    });

    it('TEST C - shadow mismatch logged not thrown', async () => {
        const shadowRows = [];

        const env = {
            FF_DO_RATE_LIMITER_SHADOW: 'true',
            FF_DO_RATE_LIMITER_ENFORCE: 'false',
            KV_ANALYTICS: {
                get: vi.fn(async () => null),
                put: vi.fn(async () => { }),
            },
            RATE_LIMITER: {
                idFromName: vi.fn((name) => name),
                get: vi.fn(() => ({
                    fetch: vi.fn(async () => Response.json({
                        allowed: false,
                        remaining: 0,
                        resetAt: Date.now() + 60000,
                        count: 99,
                        retryAfter: 60,
                    })),
                })),
            },
            DB: {
                prepare: vi.fn((sql) => ({
                    bind: vi.fn((...args) => ({
                        run: vi.fn(async () => {
                            if (sql.toLowerCase().includes('insert into shadow_comparisons')) {
                                shadowRows.push(args);
                            }
                            return { success: true };
                        }),
                    })),
                })),
            },
        };

        const result = await checkRateLimit(env, 'api:test-shop', 10, 60);

        // KV remains authoritative in shadow mode.
        expect(result.allowed).toBe(true);

        expect(shadowRows).toHaveLength(1);
        const row = shadowRows[0];
        expect(row[1]).toBe('rate_limiter_shadow');
        expect(row[6]).toBe(0); // match = false
    });
});
