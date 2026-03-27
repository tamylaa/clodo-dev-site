/**
 * Durable Object: RateLimiterDO
 *
 * Serializes counter updates per key to avoid KV read-modify-write races.
 */

const STORAGE_KEYS = {
    count: 'count',
    windowStart: 'windowStart',
};

function toPositiveInt(value, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) { return fallback; }
    return Math.floor(num);
}

export function normalizeRateLimiterEndpoint(endpoint) {
    const raw = String(endpoint || 'global').split('?')[0].toLowerCase().trim();
    const noSlashes = raw.replace(/^\/+|\/+$/g, '');
    const cleaned = noSlashes.replace(/[^a-z0-9:_/-]+/g, '-').replace(/-+/g, '-');
    const limited = cleaned.slice(0, 64);
    return limited || 'global';
}

function normalizeRateLimiterIdentity(shopId) {
    const raw = String(shopId || 'global').trim().toLowerCase();
    const cleaned = raw.replace(/[^a-z0-9:_./-]+/g, '-').replace(/-+/g, '-');
    const limited = cleaned.slice(0, 64);
    return limited || 'global';
}

export function buildRateLimiterKey(endpoint, shopId) {
    return `ratelimit:${normalizeRateLimiterEndpoint(endpoint)}:${normalizeRateLimiterIdentity(shopId)}`;
}

export function deriveRateLimiterScope(key) {
    const raw = String(key || 'global').split('?')[0].toLowerCase();
    const parts = raw.split(':').filter(Boolean);
    if (parts.length === 0) {
        return { endpoint: 'global', shopId: 'global' };
    }

    return {
        endpoint: normalizeRateLimiterEndpoint(parts[0]),
        shopId: normalizeRateLimiterIdentity(parts.slice(1).join(':') || 'global'),
    };
}

export function getRateLimiterStub(env, endpoint, shopId) {
    if (!env?.RATE_LIMITER) {
        throw new Error('RATE_LIMITER binding is missing');
    }
    const doKey = buildRateLimiterKey(endpoint, shopId);
    const id = env.RATE_LIMITER.idFromName(doKey);
    return env.RATE_LIMITER.get(id);
}

export async function callRateLimiterDO(env, endpoint, shopId, limit, windowSeconds) {
    const stub = getRateLimiterStub(env, endpoint, shopId);
    const response = await stub.fetch('https://rate-limiter/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit, windowSeconds }),
    });

    if (!response.ok) {
        throw new Error(`RateLimiterDO check failed (${response.status})`);
    }

    const data = await response.json();
    const retryAfter = typeof data.retryAfter === 'number'
        ? data.retryAfter
        : Math.max(1, Math.ceil((Number(data.resetAt || Date.now()) - Date.now()) / 1000));

    return {
        allowed: Boolean(data.allowed),
        remaining: toPositiveInt(data.remaining, 0),
        resetAt: Number(data.resetAt || Date.now()),
        count: toPositiveInt(data.count, 0),
        retryAfter,
    };
}

export class RateLimiterDO {
    constructor(state, env) {
        this.state = state;
        this.env = env;
    }

    async fetch(request) {
        const url = new URL(request.url);
        const action = url.pathname.slice(1);

        if (action === 'check') {
            const body = await request.json();
            const limit = toPositiveInt(body?.limit, 1);
            const windowSeconds = toPositiveInt(body?.windowSeconds, 60);
            return Response.json(await this.checkAndIncrement(limit, windowSeconds));
        }

        if (action === 'reset') {
            return Response.json(await this.reset());
        }

        if (action === 'stats') {
            return Response.json(await this.getStats());
        }

        return new Response('Not found', { status: 404 });
    }

    async checkAndIncrement(limit, windowSeconds) {
        const safeLimit = toPositiveInt(limit, 1);
        const safeWindowSeconds = toPositiveInt(windowSeconds, 60);
        const safeWindowMs = safeWindowSeconds * 1000;
        const now = Date.now();

        let shouldSetAlarm = false;
        let alarmAt = null;

        const result = await this.state.storage.transaction((txn) => {
            const currentCountRaw = txn.get(STORAGE_KEYS.count);
            const windowStartRaw = txn.get(STORAGE_KEYS.windowStart);

            const currentCount = Number(currentCountRaw ?? 0);
            const windowStart = typeof windowStartRaw === 'number' ? windowStartRaw : null;
            const windowExpired = !windowStart || now - windowStart >= safeWindowMs;

            if (windowExpired) {
                const nextCount = 1;
                const resetAt = now + safeWindowMs;
                txn.put(STORAGE_KEYS.count, nextCount);
                txn.put(STORAGE_KEYS.windowStart, now);
                shouldSetAlarm = true;
                alarmAt = resetAt;
                return {
                    allowed: true,
                    remaining: Math.max(0, safeLimit - nextCount),
                    resetAt,
                    count: nextCount,
                    retryAfter: safeWindowSeconds,
                };
            }

            const resetAt = windowStart + safeWindowMs;
            if (currentCount < safeLimit) {
                const nextCount = currentCount + 1;
                txn.put(STORAGE_KEYS.count, nextCount);
                return {
                    allowed: true,
                    remaining: Math.max(0, safeLimit - nextCount),
                    resetAt,
                    count: nextCount,
                    retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
                };
            }

            return {
                allowed: false,
                remaining: 0,
                resetAt,
                count: currentCount,
                retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
            };
        });

        if (shouldSetAlarm && alarmAt) {
            await this.state.storage.setAlarm(alarmAt);
        }

        return result;
    }

    async alarm() {
        await Promise.all([
            this.state.storage.delete(STORAGE_KEYS.count),
            this.state.storage.delete(STORAGE_KEYS.windowStart),
        ]);
    }

    async reset() {
        await this.state.storage.deleteAll();
        return { reset: true };
    }

    async getStats() {
        const count = (await this.state.storage.get(STORAGE_KEYS.count)) ?? 0;
        const windowStart = await this.state.storage.get(STORAGE_KEYS.windowStart);
        return { count, windowStart };
    }
}
