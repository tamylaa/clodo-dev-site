/**
 * KV Read Wrapper with Contract Enforcement
 * 
 * Encapsulates all KV read operations with:
 * - Schema version validation
 * - Error categorization and recovery
 * - Source attribution (which module is reading)
 * - Telemetry integration
 * - Backward compatibility with unversioned keys
 * 
 * Phases: 1-4 (all subsequent code uses this)
 * 
 * Usage:
 *   const reader = new SafeKvRead(env, { strict: false });
 *   const result = await reader.read('user:email@example.com:consolidated', 'consolidated');
 *   if (result.ok) {
 *     console.log(result.value, result.metadata);
 *   } else {
 *     console.error(result.classification, result.error);
 *   }
 */

import { MY_KV_KEYS } from './my-kv-keys.mjs';
import { recordAndRead } from './kv-telemetry.mjs';

/**
 * Classification of read errors for telemetry and recovery
 */
export const READ_ERROR_TYPES = {
    KEY_MISSING: 'missing',             // Key doesn't exist (normal cache miss)
    PARSE_ERROR: 'corrupted',           // JSON parse failed (data corruption)
    SCHEMA_MISMATCH: 'schema-mismatch', // Schema version unknown
    TYPE_ERROR: 'type-mismatch',        // Value is unexpected type
    TIMEOUT: 'timeout',                 // Read operation timed out
    UNKNOWN: 'unknown',                 // Other error
};

/**
 * SafeKvRead: Safely read and parse KV keys with contract enforcement
 */
export class SafeKvRead {
    constructor(env, options = {}) {
        this.env = env;
        this.strict = options.strict ?? false;
        this.requireSchemaVersion = options.requireSchemaVersion ?? false;
        this.telemetry = options.telemetry ?? null;
        this.source = options.source ?? 'unknown';
    }

    /**
     * Read a key from KV with contract enforcement
     * 
     * @param {string} key - KV key name
     * @param {string} family - Key family (from MY_KV_KEYS.FAMILIES)
     * @param {string} parseMode - 'json' or 'text'
     * @param {object} options - Additional options
     * @returns {object} { ok, value?, metadata?, error?, classification? }
     */
    async read(key, family, parseMode = 'json', options = {}) {
        const startTime = Date.now();
        let value = null;
        let error = null;
        let classification = READ_ERROR_TYPES.KEY_MISSING;

        try {
            if (!key) {
                throw new Error('Key is required');
            }

            // Attempt KV read
            const kvNamespace = this.env.KV_ANALYTICS || this.env.KV;
            if (!kvNamespace) {
                throw new Error('KV_ANALYTICS not bound to worker');
            }

            try {
                // Read with appropriate format
                value = parseMode === 'json'
                    ? await kvNamespace.get(key, 'json')
                    : await kvNamespace.get(key, 'text');
            } catch (kvError) {
                // KV itself threw an error (rare, but can happen on timeout)
                throw kvError;
            }

            // Key not found (normal cache miss)
            if (value === null || value === undefined) {
                classification = READ_ERROR_TYPES.KEY_MISSING;
                error = `Key not found: ${key}`;

                // Record miss to telemetry
                await this._recordTelemetry(key, family, null, startTime, classification, null);

                return {
                    ok: false,
                    error,
                    classification,
                    key,
                    family,
                };
            }

            // Parse JSON if needed
            if (parseMode === 'json' && typeof value === 'string') {
                try {
                    value = JSON.parse(value);
                } catch (parseError) {
                    classification = READ_ERROR_TYPES.PARSE_ERROR;
                    error = `JSON parse failed: ${parseError.message}`;

                    await this._recordTelemetry(key, family, null, startTime, classification, error);

                    if (this.strict) {
                        return { ok: false, error, classification, key, family };
                    }
                    // Non-strict: return null but don't error
                    return { ok: false, error, classification, key, family };
                }
            }

            // Extract and validate schema version (if present)
            let schemaVersion = options.expectedSchemaVersion || null;
            let metadata = null;

            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                // Object payload may have metadata
                schemaVersion = value._schemaVersion || value.schemaVersion || schemaVersion;
                const writtenAt = value._writtenAt || value.writtenAt;
                const writtenBy = value._writtenBy || value.writtenBy;

                metadata = {
                    schemaVersion,
                    writtenAt,
                    writtenBy,
                    source: value._source || value.source,
                    keyFamily: family,
                };

                // Validate schema version if provided
                if (options.expectedSchemaVersion && schemaVersion !== options.expectedSchemaVersion) {
                    classification = READ_ERROR_TYPES.SCHEMA_MISMATCH;
                    error = `Schema mismatch: expected ${options.expectedSchemaVersion}, got ${schemaVersion}`;

                    await this._recordTelemetry(key, family, value, startTime, classification, error);

                    if (this.strict && this.requireSchemaVersion) {
                        return { ok: false, error, classification, key, family, value };
                    }
                    // Non-strict: warn but return value
                }
            }

            // Success
            await this._recordTelemetry(key, family, value, startTime, 'hit', null, metadata);

            return {
                ok: true,
                value,
                metadata,
                key,
                family,
            };
        } catch (unknownError) {
            classification = READ_ERROR_TYPES.UNKNOWN;
            error = unknownError.message || String(unknownError);

            await this._recordTelemetry(key, family, null, startTime, classification, error);

            return {
                ok: false,
                error,
                classification,
                key,
                family,
            };
        }
    }

    /**
     * Read with fallback chain: try primary key, then fallback keys
     * Useful for cache miss scenarios with alternate data sources
     * 
     * @param {array} keyChain - Array of { key, family } objects to try in order
     * @param {string} parseMode - 'json' or 'text'
     * @returns {object} { ok, value?, metadata?, source?, error?, classification? }
     */
    async readWithFallback(keyChain, parseMode = 'json') {
        if (!Array.isArray(keyChain) || keyChain.length === 0) {
            return { ok: false, error: 'keyChain must be non-empty array' };
        }

        for (let i = 0; i < keyChain.length; i++) {
            const { key, family } = keyChain[i];
            const result = await this.read(key, family, parseMode);

            if (result.ok) {
                return {
                    ...result,
                    source: `chain[${i}]/${key}`,
                };
            }

            // Continue to next key in chain
        }

        // All keys in chain failed
        return {
            ok: false,
            error: 'All keys in fallback chain missed',
            source: 'fallback-exhausted',
        };
    }

    /**
     * Record read operation to telemetry
     * @private
     */
    async _recordTelemetry(key, family, value, startTime, classification, error, metadata = null) {
        const latencyMs = Date.now() - startTime;

        if (this.telemetry) {
            this.telemetry.recordRead(key, value, latencyMs, this.source, {
                metadata,
                error,
                errorType: classification,
            });
        }
    }
}

/**
 * Helper function: Categorize a KV read error
 * Analyzes the error and returns the classification
 */
export function categorizeKvError(key, error) {
    if (!error) return READ_ERROR_TYPES.KEY_MISSING;

    const message = String(error.message || error).toLowerCase();

    if (message.includes('timeout')) return READ_ERROR_TYPES.TIMEOUT;
    if (message.includes('parse')) return READ_ERROR_TYPES.PARSE_ERROR;
    if (message.includes('schema')) return READ_ERROR_TYPES.SCHEMA_MISMATCH;
    if (message.includes('type')) return READ_ERROR_TYPES.TYPE_ERROR;

    return READ_ERROR_TYPES.UNKNOWN;
}

/**
 * Create a read wrapper with environment and options
 */
export function createSafeKvRead(env, source, options = {}) {
    return new SafeKvRead(env, {
        ...options,
        source,
    });
}

export default SafeKvRead;
