/**
 * Phase 1.8-1.11: Handler Integration Adapters
 *
 * Provides integration utilities to safely wrap KV operations in handlers
 * with read/write contracts, telemetry, and edge case handling.
 *
 * Wrapper API contract (SafeKvRead/SafeKvWrite):
 *   read()            -> { ok, value?, metadata?, error?, classification?, key, family }
 *   readWithFallback() -> { ok, value?, error?, source?, key, family }
 *   write()           -> { ok, bytesWritten?, error?, key, family }
 *
 * NON-BREAKING -- only adds metrics + contract enforcement.
 */

import { SafeKvRead, READ_ERROR_TYPES } from '../config/kv-read-wrapper.mjs';
import { SafeKvWrite } from '../config/kv-write-wrapper.mjs';
import { getKvTelemetry, getTelemetrySnapshot, KvTelemetryBuffer } from '../config/kv-telemetry.mjs';
import { KV_FAMILIES, buildUserKey, buildVariantKey } from '../config/my-kv-keys.mjs';

// ---------------------------------------------------------------------------
// Phase 1.8-1.9: user-cockpit.mjs
// ---------------------------------------------------------------------------
export class UserCockpitIntegration {
    constructor(env, options = {}) {
        this.env = env;
        this.telemetry = options.telemetry ?? getKvTelemetry();
        this.logger = options.logger ?? { debug: () => { }, warn: () => { }, info: () => { } };
        this._reader = new SafeKvRead(env, { source: 'user-cockpit', telemetry: this.telemetry });
        this._writer = new SafeKvWrite(env, { source: 'user-cockpit', telemetry: this.telemetry });
    }

    async readConsolidated(email) {
        if (!email) throw new Error('email is required');
        return this._reader.read(buildUserKey(email, KV_FAMILIES.CONSOLIDATED), KV_FAMILIES.CONSOLIDATED);
    }

    async writeConsolidated(email, data, ttlSeconds = 604800) {
        if (!email) throw new Error('email is required');
        if (data == null) throw new Error('data is required');
        return this._writer.write(buildUserKey(email, KV_FAMILIES.CONSOLIDATED), data, KV_FAMILIES.CONSOLIDATED, { ttl: ttlSeconds });
    }

    async readAiResult(email) {
        if (!email) throw new Error('email is required');
        return this._reader.read(buildUserKey(email, KV_FAMILIES.AI_RESULT), KV_FAMILIES.AI_RESULT);
    }

    async writeAiResult(email, data, options = {}) {
        if (!email) throw new Error('email is required');
        if (data == null) throw new Error('data is required');
        const writer = options.source
            ? new SafeKvWrite(this.env, { source: options.source, telemetry: this.telemetry })
            : this._writer;
        const result = await writer.write(buildUserKey(email, KV_FAMILIES.AI_RESULT), data, KV_FAMILIES.AI_RESULT);
        if (!result.ok) this.logger.warn('writeAiResult_failed', { email, error: result.error });
        return result;
    }

    async readPrecompute(email, variantHash) {
        if (!email || !variantHash) throw new Error('email and variantHash are required');
        return this._reader.read(
            buildVariantKey(email, KV_FAMILIES.PRECOMPUTE_INSIGHTS, variantHash),
            KV_FAMILIES.PRECOMPUTE_INSIGHTS,
        );
    }

    async writePrecompute(email, variantHash, data) {
        if (!email || !variantHash) throw new Error('email and variantHash are required');
        return this._writer.write(
            buildVariantKey(email, KV_FAMILIES.PRECOMPUTE_INSIGHTS, variantHash),
            data,
            KV_FAMILIES.PRECOMPUTE_INSIGHTS,
            { ttl: 14400 },
        );
    }

    async acquireExtractionLock(email, variant, maxRetries = 6) {
        if (!email || !variant) throw new Error('email and variant are required');
        const key = `user:${email}:gsc-extraction-lock:${variant}`;
        const requestId = Math.random().toString(36).slice(2, 10);
        for (let attempt = 0; attempt < maxRetries; attempt++) {
            const existing = await this._reader.read(key, 'extraction-lock');
            if (!existing.ok) {
                const result = await this._writer.write(
                    key,
                    { requestId, acquiredAt: Date.now(), expiresAt: Date.now() + 45000 },
                    'extraction-lock',
                    { ttl: 45 },
                );
                if (result.ok) return { acquired: true, requestId, key };
            }
            if (attempt < maxRetries - 1) await new Promise(r => setTimeout(r, 500));
        }
        return { acquired: false, requestId: null, error: 'lock held, acquisition timed out' };
    }

    async releaseExtractionLock(key, requestId) {
        if (!key) throw new Error('key is required');
        const kvNs = this.env.KV_ANALYTICS || this.env.KV;
        if (kvNs) await kvNs.delete(key);
        this.logger.debug('extraction_lock_released', { key, requestId });
    }

    getTelemetrySnapshot() { return getTelemetrySnapshot(); }
}

// ---------------------------------------------------------------------------
// Phase 1.10: cockpit-data-api.mjs
// ---------------------------------------------------------------------------
export class CockpitDataApiIntegration {
    constructor(env, options = {}) {
        this.env = env;
        this.telemetry = options.telemetry ?? getKvTelemetry();
        this._reader = new SafeKvRead(env, { source: 'cockpit-data-api', telemetry: this.telemetry });
        this._writer = new SafeKvWrite(env, { source: 'cockpit-data-api', telemetry: this.telemetry });
    }

    async readConsolidated(email) {
        if (!email) throw new Error('email is required');
        return this._reader.read(buildUserKey(email, KV_FAMILIES.CONSOLIDATED), KV_FAMILIES.CONSOLIDATED);
    }

    async readVariantCache(email, variant) {
        if (!email || !variant) throw new Error('email and variant are required');
        return this._reader.read(`user:${email}:variant-cache:${variant}`, 'variant-cache');
    }

    async writeVariantMetadata(email, variant, metadata) {
        if (!email || !variant) throw new Error('email and variant are required');
        return this._writer.write(`user:${email}:variant-metadata:${variant}`, metadata, 'variant-metadata', { ttl: 604800 });
    }

    /** Batch read with per-family fallback.  Partial failures do NOT block other families. */
    async readMultipleWithFallback(keySpecs, fallbackSpecs = []) {
        const results = {};
        const errors = [];
        for (const { family, key } of keySpecs) {
            const primary = await this._reader.read(key, family);
            if (primary.ok) { results[family] = primary; continue; }
            const fb = fallbackSpecs.find(s => s.family === family);
            if (fb) {
                results[family] = await this._reader.read(fb.key, `${family}-fallback`);
            } else {
                errors.push({ family, error: primary.error, classification: primary.classification });
            }
        }
        return { results, errors, partialSuccess: Object.keys(results).length > 0 };
    }
}

// ---------------------------------------------------------------------------
// Phase 1.11: recommendations-api.mjs
// ---------------------------------------------------------------------------
export class RecommendationsApiIntegration {
    constructor(env, options = {}) {
        this.env = env;
        this.telemetry = options.telemetry ?? getKvTelemetry();
        this._reader = new SafeKvRead(env, { source: 'recommendations-api', telemetry: this.telemetry });
        this._writer = new SafeKvWrite(env, { source: 'recommendations-api', telemetry: this.telemetry });
    }

    async readPrecomputed(email, variantHash) {
        if (!email || !variantHash) throw new Error('email and variantHash are required');
        const result = await this._reader.read(
            buildVariantKey(email, KV_FAMILIES.PRECOMPUTE_INSIGHTS, variantHash),
            KV_FAMILIES.PRECOMPUTE_INSIGHTS,
        );
        if (result.ok && result.value?.ranked?.length) {
            return { source: 'precompute', ranked: result.value.ranked };
        }
        return null;
    }

    async readConsolidated(email) {
        if (!email) throw new Error('email is required');
        return this._reader.read(buildUserKey(email, KV_FAMILIES.CONSOLIDATED), KV_FAMILIES.CONSOLIDATED);
    }

    async readAiResult(email) {
        if (!email) throw new Error('email is required');
        return this._reader.read(buildUserKey(email, KV_FAMILIES.AI_RESULT), KV_FAMILIES.AI_RESULT);
    }

    async writeRecommendationCache(email, data) {
        if (!email) throw new Error('email is required');
        return this._writer.write(
            buildUserKey(email, KV_FAMILIES.RANKED_RECOMMENDATIONS),
            data,
            KV_FAMILIES.RANKED_RECOMMENDATIONS,
            { ttl: 300 },
        );
    }

    /** Full fallback chain: precompute -> consolidated+AI -> safe empty. */
    async fallbackChain(email, variant) {
        const precompute = await this.readPrecomputed(email, variant);
        if (precompute) return precompute;

        const [consolidated, ai] = await Promise.all([
            this.readConsolidated(email),
            this.readAiResult(email),
        ]);

        if (consolidated.ok && ai.ok) {
            return { source: 'computed', consolidated: consolidated.value, ai: ai.value };
        }

        return { source: 'none', ranked: [], error: 'no cached recommendations available' };
    }
}

// ---------------------------------------------------------------------------
// Shared edge-case utilities
// ---------------------------------------------------------------------------

/** Timeout + exponential-backoff retry. */
export async function withTimeoutRetry(fn, maxRetries = 3, timeoutMs = 5000) {
    let lastError;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            return await Promise.race([
                fn(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('KV operation timeout')), timeoutMs)),
            ]);
        } catch (err) {
            lastError = err;
            if (attempt < maxRetries - 1) await new Promise(r => setTimeout(r, 100 * Math.pow(2, attempt)));
        }
    }
    throw lastError;
}

/** Recover corrupted / schema-mismatched data with a safe fallback. */
export function handleCorruptedData(error, fallback = null) {
    const t = error?.type || error?.classification;
    if (t === 'corrupted' || t === 'schema-mismatch' || t === READ_ERROR_TYPES?.PARSE_ERROR || t === READ_ERROR_TYPES?.SCHEMA_MISMATCH) {
        console.warn('Corrupted data detected, using fallback', { error });
        return fallback ?? {};
    }
    throw error;
}

/** Guard against cross-tenant data access. */
export function validateEmailOwnership(permitted, requested) {
    if (permitted !== requested) {
        throw new Error(`Unauthorized: cannot access data for ${requested}`);
    }
}

/** Create a shared, configurable telemetry buffer to wire across all adapters. */
export function createSharedTelemetryBuffer(flushIntervalMs = 30000) {
    return new KvTelemetryBuffer(100, flushIntervalMs);
}

export default {
    UserCockpitIntegration,
    CockpitDataApiIntegration,
    RecommendationsApiIntegration,
    withTimeoutRetry,
    handleCorruptedData,
    validateEmailOwnership,
    createSharedTelemetryBuffer,
};
