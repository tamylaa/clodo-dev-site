/** Tenant-scoped telemetry health and autonomy gates. */

import { createLogger } from './logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const log = createLogger({ service: SERVICE_NAMES.CORE, component: 'telemetry-health' });

const LINEAGE_PHASES = Object.freeze(['signal', 'decision', 'dispatch', 'execution', 'outcome']);

function _emptyLineagePhases() {
    return Object.fromEntries(LINEAGE_PHASES.map((phase) => [phase, { events: 0, observed: false }]));
}

function _emptyLineage() {
    return {
        correlations: 0,
        completeCorrelations: 0,
        phases: _emptyLineagePhases(),
        sourceWorkers: {},
    };
}

const DEFAULT_HEALTH = Object.freeze({
    schemaVersion: 'telemetry-health.v1',
    tenantId: null,
    generatedAt: null,
    windowHours: 24,
    confidenceScore: 0,
    measurementState: 'missing',
    autonomy: {
        recommendedTier: 'observe_only',
        gates: {
            lineageComplete: false,
            dropRateAcceptable: false,
            schemaClean: false,
            latencyAcceptable: false,
        },
    },
    totals: {
        events: 0,
        dlq: 0,
        retries: 0,
        late: 0,
        schemaViolations: 0,
    },
    rates: {
        dropRate: 1,
        lateRate: 1,
        schemaViolationRate: 1,
        lineageCompleteness: 0,
    },
    lineage: _emptyLineage(),
    channels: {},
    caveats: ['telemetry_tables_unavailable'],
});

function _db(env) {
    return env?.DB || null;
}

function _isMissingTableError(err) {
    const message = String(err?.message || '').toLowerCase();
    return message.includes('no such table') || message.includes('no such column');
}

function _since(windowHours) {
    return new Date(Date.now() - Number(windowHours || 24) * 60 * 60 * 1000).toISOString();
}

function _clamp(value, min = 0, max = 100) {
    return Math.max(min, Math.min(max, Number(value) || 0));
}

function _round(value, digits = 4) {
    const factor = 10 ** digits;
    return Math.round((Number(value) || 0) * factor) / factor;
}

function _measurementState(confidenceScore, totals) {
    if (!totals?.events) {
        return 'missing';
    }
    if (confidenceScore >= 90) {
        return 'measured';
    }
    if (confidenceScore >= 60) {
        return 'partial';
    }
    return 'inferred';
}

function _autonomyTier({ confidenceScore, dropRate, schemaViolationRate, lateRate, lineageCompleteness }) {
    if (confidenceScore >= 90 && dropRate <= 0.01 && schemaViolationRate <= 0.005 && lateRate <= 0.05 && lineageCompleteness >= 0.85) {
        return 'closed_loop';
    }
    if (confidenceScore >= 75 && dropRate <= 0.03 && schemaViolationRate <= 0.01 && lineageCompleteness >= 0.65) {
        return 'approval_required';
    }
    if (confidenceScore >= 50 && dropRate <= 0.08) {
        return 'assist_only';
    }
    return 'observe_only';
}

function _phaseFlags(eventType, sourceWorker) {
    const value = `${sourceWorker || ''}:${eventType || ''}`.toLowerCase();
    return {
        signal: value.includes('prospect') || value.includes('lead') || value.includes('signal') || value.includes('insight'),
        decision: value.includes('matrikz') || value.includes('decision') || value.includes('approval'),
        dispatch: value.includes('visibility-marketing') || value.includes('sent') || value.includes('dispatch'),
        execution: value.includes('skrip') || value.includes('opened') || value.includes('clicked') || value.includes('delivered'),
        outcome: value.includes('replied') || value.includes('converted') || value.includes('bounced') || value.includes('complained') || value.includes('outcome'),
    };
}

export function buildDefaultTelemetryHealth(tenantId = null, windowHours = 24) {
    return {
        ...DEFAULT_HEALTH,
        tenantId,
        generatedAt: new Date().toISOString(),
        windowHours,
        totals: { ...DEFAULT_HEALTH.totals },
        rates: { ...DEFAULT_HEALTH.rates },
        autonomy: {
            recommendedTier: DEFAULT_HEALTH.autonomy.recommendedTier,
            gates: { ...DEFAULT_HEALTH.autonomy.gates },
        },
        caveats: [...DEFAULT_HEALTH.caveats],
        lineage: _emptyLineage(),
        channels: {},
    };
}

export async function buildTelemetryHealth(env, { tenantId, windowHours = 24 } = {}) {
    const normalizedTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
    const health = buildDefaultTelemetryHealth(normalizedTenantId || null, windowHours);
    if (!normalizedTenantId) {
        health.caveats = ['missing_tenant_id'];
        return health;
    }

    const db = _db(env);
    if (!db?.prepare) {
        health.caveats = ['d1_binding_unavailable'];
        return health;
    }

    const since = _since(windowHours);

    try {
        const [eventRows, dlqRows, retrySummary, lineageRows] = await Promise.all([
            db.prepare(
                `SELECT channel,
                COUNT(*) AS count,
                SUM(CASE WHEN latency_ms > 300000 THEN 1 ELSE 0 END) AS late_count,
                AVG(latency_ms) AS avg_latency_ms,
                MAX(latency_ms) AS max_latency_ms
         FROM events
         WHERE tenant_id = ? AND ingestion_timestamp >= ?
         GROUP BY channel`
            ).bind(normalizedTenantId, since).all(),
            db.prepare(
                `SELECT channel, drop_reason, source_worker, COUNT(*) AS count
         FROM dlq_events
         WHERE tenant_id = ? AND created_at >= ?
         GROUP BY channel, drop_reason, source_worker`
            ).bind(normalizedTenantId, since).all(),
            db.prepare(
                `SELECT COUNT(*) AS retry_count,
                SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_retries
         FROM event_retries
         WHERE tenant_id = ? AND created_at >= ?`
            ).bind(normalizedTenantId, since).first(),
            db.prepare(
                `SELECT correlation_id, event_type, source_worker
         FROM events
         WHERE tenant_id = ? AND ingestion_timestamp >= ? AND correlation_id IS NOT NULL`
            ).bind(normalizedTenantId, since).all(),
        ]);

        const channelStats = {};
        let eventCount = 0;
        let lateCount = 0;
        for (const row of eventRows?.results || []) {
            const channel = row.channel || 'unknown';
            const count = Number(row.count || 0);
            const late = Number(row.late_count || 0);
            eventCount += count;
            lateCount += late;
            channelStats[channel] = {
                events: count,
                dlq: 0,
                late,
                avgLatencyMs: Math.round(Number(row.avg_latency_ms || 0)),
                maxLatencyMs: Number(row.max_latency_ms || 0),
                schemaViolations: 0,
            };
        }

        let dlqCount = 0;
        let schemaViolations = 0;
        for (const row of dlqRows?.results || []) {
            const channel = row.channel || 'unknown';
            const count = Number(row.count || 0);
            dlqCount += count;
            if (row.drop_reason === 'schema_violation') {
                schemaViolations += count;
            }
            if (!channelStats[channel]) {
                channelStats[channel] = { events: 0, dlq: 0, late: 0, avgLatencyMs: 0, maxLatencyMs: 0, schemaViolations: 0 };
            }
            channelStats[channel].dlq += count;
            if (row.drop_reason === 'schema_violation') {
                channelStats[channel].schemaViolations += count;
            }
        }

        const correlations = new Map();
        const lineagePhaseCounts = _emptyLineagePhases();
        const sourceWorkers = {};
        for (const row of lineageRows?.results || []) {
            const key = row.correlation_id;
            if (!key) {
                continue;
            }
            const sourceWorker = row.source_worker || 'unknown';
            sourceWorkers[sourceWorker] = (sourceWorkers[sourceWorker] || 0) + 1;
            const flags = correlations.get(key) || { signal: false, decision: false, dispatch: false, execution: false, outcome: false };
            const nextFlags = _phaseFlags(row.event_type, row.source_worker);
            for (const phase of LINEAGE_PHASES) {
                if (nextFlags[phase]) {
                    lineagePhaseCounts[phase].events += 1;
                    lineagePhaseCounts[phase].observed = true;
                }
            }
            correlations.set(key, {
                signal: flags.signal || nextFlags.signal,
                decision: flags.decision || nextFlags.decision,
                dispatch: flags.dispatch || nextFlags.dispatch,
                execution: flags.execution || nextFlags.execution,
                outcome: flags.outcome || nextFlags.outcome,
            });
        }

        let completedLineage = 0;
        for (const flags of correlations.values()) {
            const observed = Object.values(flags).filter(Boolean).length;
            if (observed >= 3 && flags.dispatch && (flags.execution || flags.outcome)) {
                completedLineage++;
            }
        }

        const dropRate = dlqCount / Math.max(1, eventCount + dlqCount);
        const lateRate = lateCount / Math.max(1, eventCount);
        const schemaViolationRate = schemaViolations / Math.max(1, eventCount + dlqCount);
        const lineageCompleteness = correlations.size > 0 ? completedLineage / correlations.size : 0;
        const confidenceScore = _clamp(
            100 - dropRate * 45 - lateRate * 20 - schemaViolationRate * 35 - Math.max(0, 0.6 - lineageCompleteness) * 20
        );
        const measurementState = _measurementState(confidenceScore, { events: eventCount });
        const recommendedTier = _autonomyTier({ confidenceScore, dropRate, schemaViolationRate, lateRate, lineageCompleteness });

        const caveats = [];
        if (eventCount === 0) {
            caveats.push('no_events_in_window');
        }
        if (dropRate > 0.03) {
            caveats.push('drop_rate_above_threshold');
        }
        if (schemaViolationRate > 0.01) {
            caveats.push('schema_violations_present');
        }
        if (lateRate > 0.05) {
            caveats.push('late_events_present');
        }
        if (lineageCompleteness < 0.65) {
            caveats.push('lineage_incomplete');
        }

        return {
            ...health,
            confidenceScore: Math.round(confidenceScore),
            measurementState,
            totals: {
                events: eventCount,
                dlq: dlqCount,
                retries: Number(retrySummary?.retry_count || 0),
                late: lateCount,
                schemaViolations,
            },
            rates: {
                dropRate: _round(dropRate),
                lateRate: _round(lateRate),
                schemaViolationRate: _round(schemaViolationRate),
                lineageCompleteness: _round(lineageCompleteness),
            },
            lineage: {
                correlations: correlations.size,
                completeCorrelations: completedLineage,
                phases: lineagePhaseCounts,
                sourceWorkers,
            },
            channels: channelStats,
            autonomy: {
                recommendedTier,
                gates: {
                    lineageComplete: lineageCompleteness >= 0.65,
                    dropRateAcceptable: dropRate <= 0.03,
                    schemaClean: schemaViolationRate <= 0.01,
                    latencyAcceptable: lateRate <= 0.05,
                },
            },
            caveats,
        };
    } catch (err) {
        if (!_isMissingTableError(err)) {
            log.warn('[TelemetryHealth] Query failed:', err.message);
        }
        health.caveats = [_isMissingTableError(err) ? 'telemetry_tables_unavailable' : 'telemetry_health_query_failed'];
        return health;
    }
}

export async function handleTelemetryHealth(request, env, tenantId, options = {}) {
    const url = new URL(request.url);
    const windowHours = Math.max(1, Math.min(Number(url.searchParams.get('windowHours') || options.windowHours || 24), 24 * 30));
    const health = await buildTelemetryHealth(env, { tenantId, windowHours });
    return new Response(JSON.stringify({ ok: true, telemetryHealth: health }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}