/**
 * Phase 0.5-0.6: KV Telemetry Worker
 * 
 * Provides monitoring endpoints for /my path KV operations:
 * - GET /admin/kv-telemetry/summary — Overall telemetry snapshot
 * - GET /admin/kv-telemetry/keys — Per-key family statistics
 * - GET /admin/kv-telemetry/sources — Per-module metrics
 * - GET /admin/kv-telemetry/latency — Latency percentiles
 * - GET /admin/kv-telemetry/errors — Error classification stats
 * 
 * These are internal-only admin endpoints (require ADMIN_TOKEN auth)
 */

import { getTelemetrySnapshot, getKvTelemetry } from '../config/kv-telemetry.mjs';

/**
 * Initialize telemetry worker routes
 * Call this from your main worker to register routes
 */
export function registerKvTelemetryRoutes(router) {
    // GET /admin/kv-telemetry/summary
    router.get('/admin/kv-telemetry/summary', handleTelemetrySummary);

    // GET /admin/kv-telemetry/keys
    router.get('/admin/kv-telemetry/keys', handlePerKeyStats);

    // GET /admin/kv-telemetry/sources
    router.get('/admin/kv-telemetry/sources', handlePerSourceStats);

    // GET /admin/kv-telemetry/latency
    router.get('/admin/kv-telemetry/latency', handleLatencyStats);

    // GET /admin/kv-telemetry/errors
    router.get('/admin/kv-telemetry/errors', handleErrorStats);

    // GET /admin/kv-telemetry/health
    router.get('/admin/kv-telemetry/health', handleHealthCheck);
}

// ============================================================================
// HANDLER: /admin/kv-telemetry/summary
// ============================================================================

async function handleTelemetrySummary(c) {
    try {
        const snapshot = getTelemetrySnapshot();

        return c.json({
            ok: true,
            data: {
                timestamp: snapshot.timestamp,
                uptime: snapshot.uptime,
                bufferedEvents: snapshot.bufferedEvents,
                summary: {
                    totalReads: snapshot.eventsByType.READ || 0,
                    totalWrites: snapshot.eventsByType.WRITE || 0,
                    totalErrors: snapshot.eventsByType.ERROR || 0,
                    hitRatio: (snapshot.hitRatio * 100).toFixed(2) + '%',
                    errorRate: (snapshot.errorRate * 100).toFixed(4) + '%',
                },
                latency: snapshot.latencyStats || {},
                eventsBySource: snapshot.eventsBySource || {},
                eventsByFamily: snapshot.eventsByFamily || {},
            },
        });
    } catch (error) {
        return c.json(
            {
                ok: false,
                error: error.message,
            },
            { status: 500 }
        );
    }
}

// ============================================================================
// HANDLER: /admin/kv-telemetry/keys
// ============================================================================

async function handlePerKeyStats(c) {
    try {
        const snapshot = getTelemetrySnapshot();
        const telemetry = getKvTelemetry();

        // Build per-key-family statistics
        const keyStats = {};

        for (const event of telemetry.buffer) {
            const family = event.keyFamily || 'unknown';

            if (!keyStats[family]) {
                keyStats[family] = {
                    family,
                    readCount: 0,
                    writeCount: 0,
                    hits: 0,
                    misses: 0,
                    errors: 0,
                    avgLatency: 0,
                    minLatency: Infinity,
                    maxLatency: 0,
                    latencies: [],
                };
            }

            const stats = keyStats[family];

            if (event.type === 'READ') {
                stats.readCount++;
                if (event.hit) stats.hits++;
                else stats.misses++;
                stats.latencies.push(event.latencyMs);
            } else if (event.type === 'WRITE') {
                stats.writeCount++;
                stats.latencies.push(event.latencyMs);
            }

            if (event.error) {
                stats.errors++;
            }

            stats.minLatency = Math.min(stats.minLatency, event.latencyMs);
            stats.maxLatency = Math.max(stats.maxLatency, event.latencyMs);
        }

        // Calculate averages
        for (const family in keyStats) {
            const stats = keyStats[family];
            if (stats.latencies.length > 0) {
                stats.avgLatency = Math.round(
                    stats.latencies.reduce((a, b) => a + b, 0) / stats.latencies.length
                );
                stats.p50Latency = calculatePercentile(stats.latencies, 50);
                stats.p95Latency = calculatePercentile(stats.latencies, 95);
                stats.p99Latency = calculatePercentile(stats.latencies, 99);
            }
            delete stats.latencies; // Don't return raw array
        }

        return c.json({
            ok: true,
            data: keyStats,
        });
    } catch (error) {
        return c.json(
            {
                ok: false,
                error: error.message,
            },
            { status: 500 }
        );
    }
}

// ============================================================================
// HANDLER: /admin/kv-telemetry/sources
// ============================================================================

async function handlePerSourceStats(c) {
    try {
        const snapshot = getTelemetrySnapshot();

        const sourceStats = {};

        for (const [source, count] of Object.entries(snapshot.eventsBySource || {})) {
            sourceStats[source] = {
                source,
                eventCount: count,
                percentage: ((count / (snapshot.bufferedEvents || 1)) * 100).toFixed(2) + '%',
            };
        }

        // Sort by count descending
        const sorted = Object.values(sourceStats).sort((a, b) => b.eventCount - a.eventCount);

        return c.json({
            ok: true,
            data: {
                totalSources: sorted.length,
                sources: sorted,
            },
        });
    } catch (error) {
        return c.json(
            {
                ok: false,
                error: error.message,
            },
            { status: 500 }
        );
    }
}

// ============================================================================
// HANDLER: /admin/kv-telemetry/latency
// ============================================================================

async function handleLatencyStats(c) {
    try {
        const snapshot = getTelemetrySnapshot();

        const latencyStats = {
            reads: snapshot.latencyStats?.read || null,
            writes: snapshot.latencyStats?.write || null,
            uptime: {
                seconds: Math.round(snapshot.uptime / 1000),
                minutes: Math.round(snapshot.uptime / 1000 / 60),
            },
        };

        // Add interpretation
        if (latencyStats.reads) {
            const p95 = latencyStats.reads.p95;
            latencyStats.reads.assessment = assessLatency(p95);
        }

        if (latencyStats.writes) {
            const p95 = latencyStats.writes.p95;
            latencyStats.writes.assessment = assessLatency(p95);
        }

        return c.json({
            ok: true,
            data: latencyStats,
        });
    } catch (error) {
        return c.json(
            {
                ok: false,
                error: error.message,
            },
            { status: 500 }
        );
    }
}

// ============================================================================
// HANDLER: /admin/kv-telemetry/errors
// ============================================================================

async function handleErrorStats(c) {
    try {
        const telemetry = getKvTelemetry();
        const errorCounts = {
            missing: 0,
            corrupted: 0,
            schema_mismatch: 0,
            timeout: 0,
            unknown: 0,
        };

        for (const event of telemetry.buffer) {
            if (event.errorType) {
                const type = event.errorType.replace(/-/g, '_');
                if (type in errorCounts) {
                    errorCounts[type]++;
                }
            }
        }

        // Calculate error rate by type
        const totalErrors = Object.values(errorCounts).reduce((a, b) => a + b, 0);

        const errorStats = {};
        for (const [type, count] of Object.entries(errorCounts)) {
            errorStats[type] = {
                count,
                percentage:
                    totalErrors > 0 ? ((count / totalErrors) * 100).toFixed(2) + '%' : '0%',
                severity: assessSeverity(type),
            };
        }

        return c.json({
            ok: true,
            data: {
                totalErrorEvents: totalErrors,
                byType: errorStats,
                healthStatus: totalErrors === 0 ? 'healthy' : totalErrors < 10 ? 'degraded' : 'critical',
            },
        });
    } catch (error) {
        return c.json(
            {
                ok: false,
                error: error.message,
            },
            { status: 500 }
        );
    }
}

// ============================================================================
// HANDLER: /admin/kv-telemetry/health
// ============================================================================

async function handleHealthCheck(c) {
    try {
        const snapshot = getTelemetrySnapshot();

        const health = {
            status: 'healthy',
            checks: {
                telemetry_buffer: snapshot.bufferedEvents > 0 ? 'working' : 'idle',
                hit_ratio: snapshot.hitRatio >= 0.5 ? 'good' : 'needs-review',
                error_rate: snapshot.errorRate < 0.01 ? 'good' : 'elevated',
                latency: snapshot.latencyStats?.read?.p95 < 1000 ? 'acceptable' : 'slow',
            },
        };

        // Determine overall status
        const checks = Object.values(health.checks);
        if (checks.includes('elevated') || checks.includes('slow')) {
            health.status = 'degraded';
        }
        if (checks.includes('critical')) {
            health.status = 'critical';
        }

        return c.json({
            ok: true,
            data: health,
        });
    } catch (error) {
        return c.json(
            {
                ok: false,
                error: error.message,
            },
            { status: 500 }
        );
    }
}

// ============================================================================
// UTILITIES
// ============================================================================

function calculatePercentile(values, percentile) {
    if (!values || values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.ceil((sorted.length * percentile) / 100) - 1;
    return sorted[Math.max(0, index)];
}

function assessLatency(ms) {
    if (ms < 50) return 'excellent';
    if (ms < 200) return 'good';
    if (ms < 500) return 'acceptable';
    if (ms < 1000) return 'slow';
    return 'critical';
}

function assessSeverity(errorType) {
    const severities = {
        missing: 'low', // Normal cache miss
        corrupted: 'high', // Data quality issue
        schema_mismatch: 'medium', // Version issue
        timeout: 'medium', // Operational issue
        unknown: 'high', // Unknown issue
    };
    return severities[errorType] || 'unknown';
}

/**
 * Export telemetry snapshot for external consumption
 * Used by dashboards, alerts, monitoring systems
 */
export function exportTelemetryData() {
    const snapshot = getTelemetrySnapshot();
    return {
        timestamp: snapshot.timestamp,
        metrics: {
            readCount: snapshot.eventsByType.READ || 0,
            writeCount: snapshot.eventsByType.WRITE || 0,
            errorCount: snapshot.eventsByType.ERROR || 0,
            hitRatio: snapshot.hitRatio,
            errorRate: snapshot.errorRate,
        },
        latency: snapshot.latencyStats || {},
        breakdown: {
            bySource: snapshot.eventsBySource || {},
            byFamily: snapshot.eventsByFamily || {},
        },
    };
}

/**
 * Format telemetry data for human-readable dashboard
 */
export function formatForDashboard() {
    const data = exportTelemetryData();

    return {
        summary: {
            'Total Reads': data.metrics.readCount,
            'Total Writes': data.metrics.writeCount,
            'Total Errors': data.metrics.errorCount,
            'Cache Hit Ratio': `${(data.metrics.hitRatio * 100).toFixed(1)}%`,
            'Error Rate': `${(data.metrics.errorRate * 100).toFixed(3)}%`,
        },
        latency: {
            'Read p50': data.latency.read?.p50 ? `${data.latency.read.p50}ms` : 'N/A',
            'Read p95': data.latency.read?.p95 ? `${data.latency.read.p95}ms` : 'N/A',
            'Read p99': data.latency.read?.p99 ? `${data.latency.read.p99}ms` : 'N/A',
            'Write p50': data.latency.write?.p50 ? `${data.latency.write.p50}ms` : 'N/A',
            'Write p95': data.latency.write?.p95 ? `${data.latency.write.p95}ms` : 'N/A',
        },
        topSources: Object.entries(data.breakdown.bySource || {})
            .sort(([, a], [, b]) => b - a)
            .slice(0, 5)
            .map(([source, count]) => `${source}: ${count}`),
        topFamilies: Object.entries(data.breakdown.byFamily || {})
            .sort(([, a], [, b]) => b - a)
            .slice(0, 5)
            .map(([family, count]) => `${family}: ${count}`),
    };
}

export default {
    registerKvTelemetryRoutes,
    exportTelemetryData,
    formatForDashboard,
};
