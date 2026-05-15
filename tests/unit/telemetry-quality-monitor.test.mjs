import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runTelemetryQualityMonitor } from '../../src/platform/telemetry-quality-monitor.mjs';

function makeKV(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        get: vi.fn(async (key, type) => {
            const value = store.get(key);
            if (value == null) {
                return null;
            }
            return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value;
        }),
        put: vi.fn(async (key, value) => {
            store.set(key, value);
        }),
        _store: store,
    };
}

function makeDb({ tenants = ['tenant-a'], eventRows = [], dlqRows = [], retrySummary = {}, lineageRows = [] } = {}) {
    const allForSql = async (sql) => {
        if (sql.includes('SELECT tenant_id FROM telemetry_tenants')) {
            return { results: tenants.map((tenant_id) => ({ tenant_id })) };
        }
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
    };

    const firstForSql = async (sql) => {
        if (sql.includes('FROM event_retries')) {
            return retrySummary;
        }
        return null;
    };

    return {
        prepare(sql) {
            return {
                all: () => allForSql(sql),
                first: () => firstForSql(sql),
                bind() {
                    return {
                        all: () => allForSql(sql),
                        first: () => firstForSql(sql),
                    };
                },
            };
        },
    };
}

describe('telemetry-quality-monitor alerts', () => {
    beforeEach(() => {
        globalThis._originalFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async () => new Response('ok', { status: 200 }));
    });

    afterEach(() => {
        globalThis.fetch = globalThis._originalFetch;
        delete globalThis._originalFetch;
        vi.restoreAllMocks();
    });

    it('sends a webhook alert when tenant telemetry is degraded', async () => {
        const env = {
            DB: makeDb(),
            KV_ANALYTICS: makeKV(),
            TELEMETRY_QUALITY_ALERT_WEBHOOK_URL: 'https://hooks.example.com/telemetry',
            TELEMETRY_QUALITY_ALERT_SECRET: 'secret-token',
        };

        const result = await runTelemetryQualityMonitor(env);

        expect(result.checked).toBe(1);
        expect(result.degraded).toBe(1);
        expect(result.alert.sent).toBe(true);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);

        const [url, options] = globalThis.fetch.mock.calls[0];
        expect(url).toBe('https://hooks.example.com/telemetry');
        expect(options.headers.Authorization).toBe('Bearer secret-token');
        const body = JSON.parse(options.body);
        expect(body.type).toBe('telemetry.quality_degraded');
        expect(body.severity).toBe('critical');
        expect(body.tenants[0].tenantId).toBe('tenant-a');
    });

    it('skips duplicate webhook alerts during cooldown', async () => {
        const env = {
            DB: makeDb(),
            KV_ANALYTICS: makeKV(),
            TELEMETRY_QUALITY_ALERT_WEBHOOK_URL: 'https://hooks.example.com/telemetry',
        };

        const first = await runTelemetryQualityMonitor(env);
        expect(first.alert.sent).toBe(true);
        globalThis.fetch.mockClear();

        const second = await runTelemetryQualityMonitor(env);

        expect(second.alert.sent).toBe(false);
        expect(second.alert.reason).toBe('cooldown_active');
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it('stores quality status without alerting when no webhook is configured', async () => {
        const env = {
            DB: makeDb(),
            KV_ANALYTICS: makeKV(),
        };

        const result = await runTelemetryQualityMonitor(env);

        expect(result.degraded).toBe(1);
        expect(result.alert.reason).toBe('webhook_not_configured');
        expect(globalThis.fetch).not.toHaveBeenCalled();
        expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
            'telemetry:quality:last-run',
            expect.any(String),
            expect.objectContaining({ expirationTtl: expect.any(Number) })
        );
    });

    it('reuses the existing Slack webhook destination when telemetry-specific webhook is absent', async () => {
        const env = {
            DB: makeDb(),
            KV_ANALYTICS: makeKV(),
            SLACK_WEBHOOK_URL: 'https://hooks.example.com/slack',
        };

        const result = await runTelemetryQualityMonitor(env);

        expect(result.alert.sent).toBe(true);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);

        const [url, options] = globalThis.fetch.mock.calls[0];
        expect(url).toBe('https://hooks.example.com/slack');
        const body = JSON.parse(options.body);
        expect(body.text).toContain('Telemetry quality degraded');
        expect(body.blocks[0].text.text).toBe('Telemetry Quality Degraded');
        expect(options.headers.Authorization).toBeUndefined();
    });
});