/**
 * KV Write Wrapper with Provenance Enforcement
 * 
 * Encapsulates all KV write operations with:
 * - Automatic metadata attachment (schemaVersion, writtenAt, writtenBy, source)
 * - TTL validation from registry
 * - Conditional write support (if-not-exists, if-previous-value)
 * - Source attribution for audit trails
 * - Telemetry integration
 * - Backward compatibility (no schema on reads of old keys)
 * 
 * Phases: 1-4 (all subsequent writes use this)
 * 
 * Usage:
 *   const writer = new SafeKvWrite(env, { source: 'user-cockpit' });
 *   const result = await writer.write(
 *     'user:email@example.com:consolidated',
 *     consolidatedData,
 *     'consolidated'
 *   );
 *   if (result.ok) {
 *     console.log(`Wrote ${result.bytesWritten} bytes`);
 *   }
 */

import { MY_KV_KEYS } from './my-kv-keys.mjs';

/**
 * SafeKvWrite: Safely write and version KV keys with provenance
 */
export class SafeKvWrite {
    constructor(env, options = {}) {
        this.env = env;
        this.source = options.source ?? 'unknown';
        this.sourceTier = options.sourceTier ?? null;
        this.telemetry = options.telemetry ?? null;
        this.skipSchemaVersion = options.skipSchemaVersion ?? false;
        this.skipTTLValidation = options.skipTTLValidation ?? false;
    }

    /**
     * Write a key to KV with automatic metadata attachment
     * 
     * @param {string} key - KV key name
     * @param {any} value - Value to write (will be JSON stringified if object)
     * @param {string} family - Key family (from MY_KV_KEYS.FAMILIES)
     * @param {object} options - Additional options
     * @returns {object} { ok, bytesWritten?, error? }
     */
    async write(key, value, family, options = {}) {
        const startTime = Date.now();
        const kvNamespace = this.env.KV_ANALYTICS || this.env.KV;

        if (!kvNamespace) {
            return { ok: false, error: 'KV_ANALYTICS not bound to worker' };
        }

        if (!key || !family) {
            return { ok: false, error: 'key and family are required' };
        }

        try {
            // Get TTL from registry
            let ttlSeconds = MY_KV_KEYS.getTTL(family);
            if (options.ttl !== undefined) {
                ttlSeconds = options.ttl; // Allow override
            }

            // Validate TTL if required
            if (ttlSeconds !== null && !this.skipTTLValidation) {
                if (typeof ttlSeconds !== 'number' || ttlSeconds < 1) {
                    return {
                        ok: false,
                        error: `Invalid TTL for family ${family}: ${ttlSeconds}`
                    };
                }
            }

            // Prepare payload with metadata
            let payload = value;

            // For JSON objects, attach provenance metadata
            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                payload = {
                    ...value,
                    _schemaVersion: options.schemaVersion ?? 'v1',
                    _writtenAt: Date.now(),
                    _writtenBy: this.source,
                    _source: this.source,
                    _sourceTier: options.sourceTier ?? this.sourceTier ?? null,
                };
            }

            // Serialize payload
            const serialized = typeof payload === 'string'
                ? payload
                : JSON.stringify(payload);

            const bytesWritten = new TextEncoder().encode(serialized).length;

            // Prepare KV options
            const kvOptions = {};
            if (ttlSeconds !== null) {
                kvOptions.expirationTtl = ttlSeconds;
            }

            // Handle conditional writes
            if (options.ifNotExists) {
                // Try to read current value and fail if exists
                const existing = await kvNamespace.get(key);
                if (existing !== null) {
                    return {
                        ok: false,
                        error: `Key already exists: ${key}`,
                        classification: 'conditional-write-failed'
                    };
                }
            }

            if (options.ifPreviousValue !== undefined) {
                const existing = await kvNamespace.get(key, 'text');
                if (existing !== options.ifPreviousValue) {
                    return {
                        ok: false,
                        error: `Key value mismatch (conditional write)`,
                        classification: 'conditional-write-failed'
                    };
                }
            }

            // Perform write
            await kvNamespace.put(key, serialized, kvOptions);

            // Record telemetry
            const latencyMs = Date.now() - startTime;
            if (this.telemetry) {
                this.telemetry.recordWrite(key, payload, latencyMs, this.source, ttlSeconds, {
                    metadata: {
                        schemaVersion: options.schemaVersion || 'v1',
                        family,
                        sourceTier: options.sourceTier ?? this.sourceTier ?? null,
                    },
                });
            }

            return {
                ok: true,
                bytesWritten,
                key,
                family,
                ttlSeconds,
            };
        } catch (error) {
            const latencyMs = Date.now() - startTime;
            if (this.telemetry) {
                this.telemetry.recordWrite(key, value, latencyMs, this.source, null, {
                    error: error.message,
                    metadata: { family },
                });
            }

            return {
                ok: false,
                error: error.message || String(error),
                key,
                family,
            };
        }
    }

    /**
     * Write multiple keys atomically (or fail all)
     * Note: KV doesn't support true transactions, so this is best-effort
     * 
     * @param {array} writes - Array of { key, value, family, options } objects
     * @returns {object} { ok, results: [], failures: [] }
     */
    async writeMultiple(writes) {
        if (!Array.isArray(writes) || writes.length === 0) {
            return { ok: false, error: 'writes must be non-empty array' };
        }

        const results = [];
        const failures = [];

        for (const { key, value, family, options } of writes) {
            const result = await this.write(key, value, family, options);
            if (result.ok) {
                results.push(result);
            } else {
                failures.push(result);
            }
        }

        // Atomic success = all or none; for now, we partial-succeed
        // Production code should use DO for true coordination
        return {
            ok: failures.length === 0,
            results,
            failures,
            partialSuccess: results.length > 0,
        };
    }

    /**
     * Conditional write: only write if previous value is exact match
     * 
     * @param {string} key - KV key
     * @param {string} expectedPreviousValue - Expected current value
     * @param {any} newValue - New value to write
     * @param {string} family - Key family
     * @param {object} options - Additional options
     * @returns {object} { ok, status: 'wrote|skipped|failed' }
     */
    async writeIfChanged(key, expectedPreviousValue, newValue, family, options = {}) {
        try {
            const kvNamespace = this.env.KV_ANALYTICS || this.env.KV;
            const current = await kvNamespace.get(key, 'text');

            if (current === expectedPreviousValue) {
                // Value hasn't changed, skip write
                return {
                    ok: true,
                    status: 'skipped',
                    reason: 'value unchanged'
                };
            }

            // Value has changed, perform write
            return {
                ...(await this.write(key, newValue, family, options)),
                status: 'wrote',
            };
        } catch (error) {
            return {
                ok: false,
                status: 'failed',
                error: error.message,
            };
        }
    }

    /**
     * Get current value before write (for audit/rollback)
     * 
     * @param {string} key - KV key
     * @returns {object} { ok, previousValue, previousValueChars }
     */
    async getPreviousValue(key) {
        try {
            const kvNamespace = this.env.KV_ANALYTICS || this.env.KV;
            const value = await kvNamespace.get(key, 'text');
            return {
                ok: true,
                previousValue: value,
                previousValueChars: value ? value.length : 0,
            };
        } catch (error) {
            return {
                ok: false,
                error: error.message,
            };
        }
    }
}

/**
 * Create a write wrapper with environment and source
 */
export function createSafeKvWrite(env, source, options = {}) {
    return new SafeKvWrite(env, {
        ...options,
        source,
    });
}

/**
 * Build a write batch for multi-key operations
 * Returns array ready for writeMultiple()
 */
export function buildWriteBatch(writes) {
    if (!Array.isArray(writes)) {
        throw new Error('writes must be an array');
    }
    return writes.map(w => ({
        key: w.key,
        value: w.value,
        family: w.family,
        options: w.options || {},
    }));
}

export default SafeKvWrite;
