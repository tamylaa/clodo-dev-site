import { describe, expect, it } from 'vitest';
import { buildTelemetryHealth } from '../../src/platform/telemetry-health.mjs';

function makeDb({ eventRows = [], dlqRows = [], retrySummary = {}, lineageRows = [] } = {}) {
    return {
        prepare(sql) {
            return {
                bind() {
                    return {
                        async all() {
                            if (sql.includes('FROM events') && sql.includes('GROUP BY channel')) {
                                return { results: eventRows };
                            }
                            if (sql.includes('FROM dlq_events')) {
                                return { results: dlqRows };
                            }
                            if (sql.includes('correlation_id, event_type, source_worker')) {
                                return { results: lineageRows };
                            }
                            return { results: [] };
                        },
                        async first() {
                            if (sql.includes('FROM event_retries')) {
                                return retrySummary;
                            }
                            return null;
                        },
                    };
                },
            };
        },
    };
}

describe('telemetry-health', () => {
    it('returns fail-safe defaults without a tenant id', async () => {
        const health = await buildTelemetryHealth({}, {});
        expect(health.measurementState).toBe('missing');
        expect(health.caveats).toContain('missing_tenant_id');
        expect(health.autonomy.recommendedTier).toBe('observe_only');
    });

    it('computes confidence, rates, and autonomy from tenant-scoped rows', async () => {
        const correlationId = crypto.randomUUID();
        const env = {
            DB: makeDb({
                eventRows: [{ channel: 'email', count: 4, late_count: 0, avg_latency_ms: 120, max_latency_ms: 200 }],
                dlqRows: [],
                retrySummary: { retry_count: 1, failed_retries: 0 },
                lineageRows: [
                    { correlation_id: correlationId, event_type: 'outbound.prospect_enriched', source_worker: 'visibility-analytics' },
                    { correlation_id: correlationId, event_type: 'decision.approved', source_worker: 'matrikz' },
                    { correlation_id: correlationId, event_type: 'outbound.email_sent', source_worker: 'visibility-marketing' },
                    { correlation_id: correlationId, event_type: 'outbound.email_opened', source_worker: 'skrip' },
                ],
            }),
        };

        const health = await buildTelemetryHealth(env, { tenantId: 'tenant-a', windowHours: 24 });
        expect(health.totals.events).toBe(4);
        expect(health.rates.dropRate).toBe(0);
        expect(health.rates.lineageCompleteness).toBe(1);
        expect(health.lineage.correlations).toBe(1);
        expect(health.lineage.completeCorrelations).toBe(1);
        expect(health.lineage.phases.signal).toEqual({ events: 1, observed: true });
        expect(health.lineage.phases.decision).toEqual({ events: 1, observed: true });
        expect(health.lineage.phases.dispatch).toEqual({ events: 1, observed: true });
        expect(health.lineage.phases.execution).toEqual({ events: 1, observed: true });
        expect(health.lineage.sourceWorkers).toEqual({
            'visibility-analytics': 1,
            matrikz: 1,
            'visibility-marketing': 1,
            skrip: 1,
        });
        expect(health.confidenceScore).toBeGreaterThanOrEqual(90);
        expect(health.autonomy.recommendedTier).toBe('closed_loop');
    });
});