/**
 * Global tenant mutation rate limiting.
 *
 * Consuming-app layer guard for multi-tenant admin operations where
 * in-isolate counters are insufficient for multi-region consistency.
 *
 * Priority order:
 *   1) Durable Object/service-binding counter (strongest consistency)
 *   2) Shared KV counter (best-effort cross-isolate)
 *   3) In-memory fallback (local-only dev safety)
 */

const MEMORY_COUNTERS = new Map();

function asPositiveInt(value, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) {
        return fallback;
    }
    return Math.floor(num);
}

function normalizeScope(value = '') {
    return String(value || 'default')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9:_-]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 120) || 'default';
}

function normalizeSiteId(value = '') {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9:_-]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 160);
}

function buildKey(siteId, scope, bucketStartMs) {
    return `tenant-quota:v1:${scope}:${siteId}:${bucketStartMs}`;
}

function toResult({
    allowed,
    count,
    limit,
    windowSeconds,
    resetAtMs,
    source,
    key,
}) {
    const remaining = Math.max(0, Number(limit || 0) - Number(count || 0));
    return {
        allowed: Boolean(allowed),
        count: Number(count || 0),
        remaining,
        limit: Number(limit || 0),
        windowSeconds: Number(windowSeconds || 0),
        resetAtMs: Number(resetAtMs || 0),
        retryAfterSeconds: Math.max(1, Math.ceil((Number(resetAtMs || 0) - Date.now()) / 1000)),
        source: String(source || 'unknown'),
        key: String(key || ''),
    };
}

async function tryServiceBindingCounter(env, payload = {}) {
    const binding = env?.TENANT_RATE_LIMIT_COUNTER || env?.TENANT_QUOTA_COUNTER;
    if (!binding?.fetch) {
        return null;
    }

    const request = new Request('https://tenant-rate-limit/consume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });

    const response = await binding.fetch(request);
    if (!response?.ok) {
        throw new Error(`counter_binding_http_${response?.status || 500}`);
    }

    const data = await response.json().catch(() => ({}));
    if (typeof data?.allowed !== 'boolean') {
        throw new Error('counter_binding_invalid_payload');
    }

    return {
        allowed: data.allowed,
        count: Number(data.count || 0),
        source: data.source || 'service-binding',
    };
}

async function tryKvCounter(env, payload = {}) {
    const kv = env?.KV_GLOBAL_COUNTERS || env?.KV_QUOTA || env?.KV_ANALYTICS;
    if (!kv?.get || !kv?.put) {
        return null;
    }

    const existing = await kv.get(payload.key, 'json').catch(() => null);
    const priorCount = Number(existing?.count || 0);
    const nextCount = priorCount + payload.weight;
    const ttl = payload.windowSeconds + 60;

    await kv.put(
        payload.key,
        JSON.stringify({
            count: nextCount,
            updatedAt: new Date(payload.nowMs).toISOString(),
        }),
        { expirationTtl: ttl }
    );

    return {
        allowed: nextCount <= payload.limit,
        count: nextCount,
        source: 'kv',
    };
}

function consumeMemoryCounter(payload = {}) {
    const existing = MEMORY_COUNTERS.get(payload.key);
    const priorCount = existing && existing.expiresAtMs > payload.nowMs ? Number(existing.count || 0) : 0;
    const nextCount = priorCount + payload.weight;

    MEMORY_COUNTERS.set(payload.key, {
        count: nextCount,
        expiresAtMs: payload.resetAtMs + 1000,
    });

    return {
        allowed: nextCount <= payload.limit,
        count: nextCount,
        source: 'memory',
    };
}

export async function consumeGlobalTenantRateLimit(env = {}, options = {}) {
    const siteId = normalizeSiteId(options.siteId || options.tenantId);
    if (!siteId) {
        return toResult({
            allowed: true,
            count: 0,
            limit: 0,
            windowSeconds: 0,
            resetAtMs: Date.now(),
            source: 'bypass',
            key: '',
        });
    }

    const scope = normalizeScope(options.scope || 'tenant-mutation');
    const limit = asPositiveInt(options.limit, 30);
    const windowSeconds = asPositiveInt(options.windowSeconds, 60);
    const weight = asPositiveInt(options.weight, 1);
    const nowMs = asPositiveInt(options.nowMs, Date.now());
    const bucketMs = windowSeconds * 1000;
    const bucketStartMs = Math.floor(nowMs / bucketMs) * bucketMs;
    const resetAtMs = bucketStartMs + bucketMs;
    const key = buildKey(siteId, scope, bucketStartMs);

    const payload = {
        key,
        siteId,
        scope,
        limit,
        windowSeconds,
        weight,
        nowMs,
        resetAtMs,
    };

    try {
        const serviceBindingResult = await tryServiceBindingCounter(env, payload);
        if (serviceBindingResult) {
            return toResult({
                ...serviceBindingResult,
                limit,
                windowSeconds,
                resetAtMs,
                key,
            });
        }
    } catch {
        // Fall through to shared KV fallback.
    }

    try {
        const kvResult = await tryKvCounter(env, payload);
        if (kvResult) {
            return toResult({
                ...kvResult,
                limit,
                windowSeconds,
                resetAtMs,
                key,
            });
        }
    } catch {
        // Fall through to in-memory fallback.
    }

    const memoryResult = consumeMemoryCounter(payload);
    return toResult({
        ...memoryResult,
        limit,
        windowSeconds,
        resetAtMs,
        key,
    });
}

export default {
    consumeGlobalTenantRateLimit,
};
