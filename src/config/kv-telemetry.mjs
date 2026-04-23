/**
 * KV Telemetry Instrumentation
 * Centralized telemetry recording for all KV operations on /my path
 * Enables baseline metrics, parity tracking, and observability
 * 
 * Phases: 0 (baseline), 1+ (all phases)
 */

/**
 * In-memory telemetry buffer before flush to KV
 * Aggregates metrics to reduce KV write pressure
 */
class KvTelemetryBuffer {
    constructor(batchSize = 100, flushIntervalMs = 30000) {
        this.buffer = [];
        this.batchSize = batchSize;
        this.flushIntervalMs = flushIntervalMs;
        this.flushTimer = null;
        this.startTime = Date.now();
    }

    /**
     * Record a KV read operation
     * @param {string} key - KV key accessed
     * @param {any} value - Value returned (or null if missed)
     * @param {number} latencyMs - Time taken for read
     * @param {string} source - Module doing the read (e.g., 'user-cockpit', 'recommendations-api')
     * @param {object} options - Additional context
     */
    recordRead(key, value, latencyMs, source, options = {}) {
        const event = {
            type: 'READ',
            timestamp: Date.now(),
            key,
            hit: value !== null && value !== undefined,
            latencyMs,
            source,
            keyFamily: this.extractKeyFamily(key),
            scope: this.extractScope(key),
            appoxSize: value ? JSON.stringify(value).length : 0,
            error: options.error || null,
            errorType: options.errorType || null,
            ...options.metadata,
        };

        this.buffer.push(event);
        if (this.buffer.length >= this.batchSize) {
            // Schedule flush asynchronously to avoid blocking
            setImmediate(() => this.flush());
        }
    }

    /**
     * Record a KV write operation
     * @param {string} key - KV key written
     * @param {any} value - Value written
     * @param {number} latencyMs - Time taken for write
     * @param {string} source - Module doing the write
     * @param {number} ttlSeconds - TTL for this key (optional)
     * @param {object} options - Additional context
     */
    recordWrite(key, value, latencyMs, source, ttlSeconds = null, options = {}) {
        const event = {
            type: 'WRITE',
            timestamp: Date.now(),
            key,
            latencyMs,
            source,
            keyFamily: this.extractKeyFamily(key),
            scope: this.extractScope(key),
            bytesWritten: JSON.stringify(value).length,
            ttlSeconds,
            previousValue: options.previousValue || null,
            metadata: options.metadata || null,
            error: options.error || null,
            ...options.metadata,
        };

        this.buffer.push(event);
        if (this.buffer.length >= this.batchSize) {
            setImmediate(() => this.flush());
        }
    }

    /**
     * Extract key family from key name
     * Helps aggregate metrics by key type
     */
    extractKeyFamily(key) {
        if (!key) return 'unknown';
        if (key.includes('consolidated')) return 'consolidated';
        if (key.includes('ai-result')) return 'ai-result';
        if (key.includes('precompute')) return 'precompute';
        if (key.includes('available-sites')) return 'available-sites';
        if (key.includes('selected-site')) return 'selected-site';
        if (key.includes('enrichment-state')) return 'enrichment-state';
        if (key.includes('inflight')) return 'inflight';
        if (key.includes('last-good')) return 'last-good';
        if (key.includes(':oauth:')) return 'oauth-tokens';
        return 'other';
    }

    /**
     * Extract scope from key name
     * user, tenant, variant, global
     */
    extractScope(key) {
        if (!key) return 'unknown';
        if (key.startsWith('user:')) return 'user';
        if (key.includes(':_v2:')) return 'migration';
        if (key.startsWith('latest-')) return 'tenant';
        return 'global';
    }

    /**
     * Get aggregated telemetry snapshot
     * Used for dashboard and health checks
     */
    getSnapshot() {
        const now = Date.now();
        const uptime = now - this.startTime;

        // Aggregate stats
        const stats = {
            timestamp: now,
            uptime,
            bufferedEvents: this.buffer.length,
            eventsByType: { READ: 0, WRITE: 0, ERROR: 0 },
            eventsBySource: {},
            eventsByFamily: {},
            latencyByType: { READ: [], WRITE: [] },
            hitRatio: 0,
            errorRate: 0,
        };

        for (const event of this.buffer) {
            stats.eventsByType[event.type] = (stats.eventsByType[event.type] || 0) + 1;
            stats.eventsBySource[event.source] = (stats.eventsBySource[event.source] || 0) + 1;
            stats.eventsByFamily[event.keyFamily] = (stats.eventsByFamily[event.keyFamily] || 0) + 1;

            if (event.type === 'READ') {
                stats.latencyByType.READ.push(event.latencyMs);
                if (event.hit) stats.hitRatio++;
            }
            if (event.type === 'WRITE') {
                stats.latencyByType.WRITE.push(event.latencyMs);
            }
            if (event.error) {
                stats.eventsByType.ERROR = (stats.eventsByType.ERROR || 0) + 1;
            }
        }

        // Calculate percentiles
        if (stats.latencyByType.READ.length > 0) {
            stats.latencyByType.READ.sort((a, b) => a - b);
            stats.latencyStats = {
                read: {
                    min: stats.latencyByType.READ[0],
                    max: stats.latencyByType.READ[stats.latencyByType.READ.length - 1],
                    p50: this.percentile(stats.latencyByType.READ, 50),
                    p95: this.percentile(stats.latencyByType.READ, 95),
                    p99: this.percentile(stats.latencyByType.READ, 99),
                },
            };
        }

        if (stats.latencyByType.WRITE.length > 0) {
            stats.latencyByType.WRITE.sort((a, b) => a - b);
            if (!stats.latencyStats) stats.latencyStats = {};
            stats.latencyStats.write = {
                min: stats.latencyByType.WRITE[0],
                max: stats.latencyByType.WRITE[stats.latencyByType.WRITE.length - 1],
                p50: this.percentile(stats.latencyByType.WRITE, 50),
                p95: this.percentile(stats.latencyByType.WRITE, 95),
                p99: this.percentile(stats.latencyByType.WRITE, 99),
            };
        }

        const totalReads = stats.latencyByType.READ.length;
        stats.hitRatio = totalReads > 0 ? stats.hitRatio / totalReads : 0;
        stats.errorRate = this.buffer.length > 0 ? stats.eventsByType.ERROR / this.buffer.length : 0;

        delete stats.latencyByType;
        return stats;
    }

    /**
     * Flush buffered telemetry to KV store
     * Called periodically or when buffer fills
     */
    async flush() {
        if (this.buffer.length === 0) return;

        // Create snapshot of current buffer
        const eventsToFlush = [...this.buffer];
        this.buffer = [];

        // Would flush to KV in real implementation
        // For now, just log that we flushed
        if (typeof console !== 'undefined') {
            console.log(`[KV Telemetry] Flushed ${eventsToFlush.length} events`);
        }

        return eventsToFlush;
    }

    /**
     * Clear all buffered telemetry (for testing)
     */
    clear() {
        this.buffer = [];
    }

    /**
     * Calculate percentile from sorted array
     */
    percentile(sorted, p) {
        const index = Math.ceil((sorted.length * p) / 100) - 1;
        return sorted[Math.max(0, index)];
    }
}

/**
 * Global telemetry instance
 * Shared across all handlers and modules
 */
let globalTelemetryBuffer = null;

/**
 * Initialize or get the global telemetry buffer
 */
export function getKvTelemetry() {
    if (!globalTelemetryBuffer) {
        globalTelemetryBuffer = new KvTelemetryBuffer();
    }
    return globalTelemetryBuffer;
}

/**
 * Record a KV read operation
 * Call this wrapper around all KV reads to instrument them
 */
export async function recordAndRead(key, value, latencyMs, source, options = {}) {
    const telemetry = getKvTelemetry();
    telemetry.recordRead(key, value, latencyMs, source, options);
}

/**
 * Record a KV write operation
 * Call this wrapper around all KV writes to instrument them
 */
export async function recordAndWrite(key, value, latencyMs, source, ttlSeconds = null, options = {}) {
    const telemetry = getKvTelemetry();
    telemetry.recordWrite(key, value, latencyMs, source, ttlSeconds, options);
}

/**
 * Get telemetry snapshot for dashboard/monitoring
 */
export function getTelemetrySnapshot() {
    const telemetry = getKvTelemetry();
    return telemetry.getSnapshot();
}

/**
 * Clear telemetry buffer (for testing between test cases)
 */
export function clearKvTelemetry() {
    if (globalTelemetryBuffer) {
        globalTelemetryBuffer.clear();
    }
}

/**
 * Flush all pending telemetry to KV
 */
export async function flushKvTelemetry() {
    if (globalTelemetryBuffer) {
        return await globalTelemetryBuffer.flush();
    }
}

export { KvTelemetryBuffer };
