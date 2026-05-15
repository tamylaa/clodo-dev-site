/**
 * CoreEvent telemetry store.
 *
 * D1 is the durable/queryable layer. KV remains the fast compatibility path for
 * existing event journals and DLQ replay runbooks.
 */

import { CORE_EVENT_SCHEMA_VERSION, normalizeCoreEventInput } from '../contracts/analytics-data.mjs';
import { createLogger } from './logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const log = createLogger({ service: SERVICE_NAMES.CORE, component: 'telemetry-store' });

const TENANT_LOOKUP_TABLES = Object.freeze([
    ['telemetry_tenants', 'tenant_id', 'active = 1'],
    ['outbound_tenant_config', 'site_id', null],
    ['automation_policies', 'site_id', null],
    ['lead_claims', 'site_id', null],
    ['recommendation_outcomes', 'site_id', null],
]);

function _db(env) {
    return env?.DB || null;
}

function _isMissingTableError(err) {
    const message = String(err?.message || '').toLowerCase();
    return message.includes('no such table') || message.includes('no such column');
}

function _safeJson(value) {
    try {
        return JSON.stringify(value ?? {});
    } catch {
        return '{}';
    }
}

function _uuid() {
    return crypto.randomUUID();
}

function _coerceTenantId(value) {
    return typeof value === 'string' ? value.trim() : '';
}

export async function validateTelemetryTenant(env, tenantId) {
    const normalizedTenantId = _coerceTenantId(tenantId);
    if (!normalizedTenantId) {
        return { ok: false, reason: 'missing_tenant_id' };
    }

    const configuredTenants = [env?.SITE_ID, env?.TENANT_ID, env?.DEFAULT_TENANT_ID]
        .map(_coerceTenantId)
        .filter(Boolean);
    if (configuredTenants.includes(normalizedTenantId)) {
        return { ok: true, source: 'env' };
    }

    const db = _db(env);
    if (!db?.prepare) {
        return { ok: true, source: 'no_d1_binding' };
    }

    let checkedAnyTable = false;
    for (const [table, column, predicate] of TENANT_LOOKUP_TABLES) {
        try {
            const where = predicate ? `${column} = ? AND ${predicate}` : `${column} = ?`;
            const row = await db.prepare(`SELECT ${column} AS tenant_id FROM ${table} WHERE ${where} LIMIT 1`)
                .bind(normalizedTenantId)
                .first();
            checkedAnyTable = true;
            if (row?.tenant_id) {
                return { ok: true, source: table };
            }
        } catch (err) {
            if (_isMissingTableError(err)) {
                continue;
            }
            log.warn('[TelemetryStore] Tenant lookup failed:', err.message);
        }
    }

    if (!checkedAnyTable) {
        return { ok: true, source: 'no_tenant_tables' };
    }

    return { ok: false, reason: 'tenant_not_registered' };
}

export async function archiveTelemetryEvent(env, coreEvent, envelope = null) {
    const db = _db(env);
    if (!db?.prepare || !coreEvent?.event_id) {
        return { ok: false, skipped: true, reason: 'no_d1_binding' };
    }

    try {
        await db
            .prepare(
                `INSERT OR REPLACE INTO events (
          event_id, correlation_id, tenant_id, source_worker, timestamp,
          ingestion_timestamp, latency_ms, event_type, channel, schema_version,
          decision_id, action_id, message_id, outcome_id, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
                coreEvent.event_id,
                coreEvent.correlation_id,
                coreEvent.tenant_id,
                coreEvent.source_worker,
                coreEvent.timestamp,
                coreEvent.ingestion_timestamp,
                Number(coreEvent.latency_ms || 0),
                coreEvent.event_type,
                coreEvent.channel,
                coreEvent.schema_version || CORE_EVENT_SCHEMA_VERSION,
                coreEvent.decision_id || null,
                coreEvent.action_id || null,
                coreEvent.message_id || null,
                coreEvent.outcome_id || null,
                _safeJson(envelope || coreEvent.payload || {})
            )
            .run();
        return { ok: true };
    } catch (err) {
        if (!_isMissingTableError(err)) {
            log.warn('[TelemetryStore] Event archive failed:', err.message);
        }
        return { ok: false, skipped: _isMissingTableError(err), reason: err.message };
    }
}

export async function mirrorTelemetryEventToR2(env, coreEvent, envelope = null) {
    if (!env?.R2_ANALYTICS?.put || !coreEvent?.tenant_id || !coreEvent?.event_id) {
        return { ok: false, skipped: true };
    }

    try {
        const day = String(coreEvent.ingestion_timestamp || coreEvent.timestamp || new Date().toISOString())
            .slice(0, 10)
            .replace(/-/g, '/');
        const key = `telemetry/events/${coreEvent.tenant_id}/${day}/${coreEvent.event_id}.json`;
        await env.R2_ANALYTICS.put(
            key,
            _safeJson({ coreEvent, envelope: envelope || coreEvent.payload || {} }),
            { httpMetadata: { contentType: 'application/json' } }
        );
        return { ok: true, key };
    } catch (err) {
        log.warn('[TelemetryStore] R2 mirror failed:', err.message);
        return { ok: false, reason: err.message };
    }
}

export async function recordEventRetry(env, attempt) {
    const db = _db(env);
    if (!db?.prepare || !attempt?.eventId) {
        return { ok: false, skipped: true };
    }

    try {
        await db
            .prepare(
                `INSERT INTO event_retries (
          id, event_id, correlation_id, tenant_id, source_worker, event_type,
          target, attempt, status, next_delay_ms, latency_ms, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
                _uuid(),
                attempt.eventId,
                attempt.correlationId || null,
                attempt.tenantId || 'unknown',
                attempt.sourceWorker || 'visibility-analytics',
                attempt.eventType || 'unknown',
                attempt.target || 'visibility-marketing',
                Number(attempt.attempt || 0),
                attempt.status || 'failed',
                attempt.nextDelayMs ?? null,
                attempt.latencyMs ?? null,
                attempt.errorMessage || null
            )
            .run();
        return { ok: true };
    } catch (err) {
        if (!_isMissingTableError(err)) {
            log.warn('[TelemetryStore] Retry log failed:', err.message);
        }
        return { ok: false, skipped: _isMissingTableError(err), reason: err.message };
    }
}

export async function recordDlqEvent(env, entry) {
    const tenantId = entry?.tenantId || entry?.coreEvent?.tenant_id || 'unknown';
    const eventId = entry?.eventId || entry?.coreEvent?.event_id || null;
    const correlationId = entry?.correlationId || entry?.coreEvent?.correlation_id || null;
    const sourceWorker = entry?.sourceWorker || entry?.coreEvent?.source_worker || 'visibility-analytics';
    const eventType = entry?.eventType || entry?.coreEvent?.event_type || null;
    const channel = entry?.channel || entry?.coreEvent?.channel || 'unknown';
    const dropReason = entry?.dropReason || 'unknown';
    const payloadJson = _safeJson(entry?.payload || entry?.rawEvent || entry?.coreEvent || {});
    const id = entry?.id || _uuid();
    const replayable = entry?.replayable === false ? 0 : 1;

    const db = _db(env);
    if (db?.prepare) {
        try {
            await db
                .prepare(
                    `INSERT OR REPLACE INTO dlq_events (
            id, event_id, correlation_id, tenant_id, source_worker, event_type,
            channel, schema_version, drop_reason, error_message, retry_count,
            replay_status, replayable, payload_json, last_attempt_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`
                )
                .bind(
                    id,
                    eventId,
                    correlationId,
                    tenantId,
                    sourceWorker,
                    eventType,
                    channel,
                    entry?.schemaVersion || entry?.coreEvent?.schema_version || CORE_EVENT_SCHEMA_VERSION,
                    dropReason,
                    entry?.errorMessage || null,
                    Number(entry?.retryCount || 0),
                    entry?.replayStatus || 'pending',
                    replayable,
                    payloadJson,
                    entry?.lastAttemptAt || null
                )
                .run();
        } catch (err) {
            if (!_isMissingTableError(err)) {
                log.warn('[TelemetryStore] D1 DLQ write failed:', err.message);
            }
        }
    }

    if (env?.KV_ANALYTICS?.put) {
        try {
            const key = `dlq:event:${tenantId}:${Date.now()}:${id}`;
            await env.KV_ANALYTICS.put(
                key,
                payloadJson,
                { expirationTtl: Number(entry?.ttlSeconds || 7 * 24 * 3600) }
            );
        } catch (err) {
            log.warn('[TelemetryStore] KV DLQ mirror failed:', err.message);
        }
    }

    return { ok: true, id };
}

export async function listTelemetryDlqEvents(env, { tenantId, limit = 100 } = {}) {
    const db = _db(env);
    if (!db?.prepare) {
        return [];
    }

    try {
        if (tenantId) {
            const result = await db
                .prepare(
                    `SELECT * FROM dlq_events
           WHERE tenant_id = ?
           ORDER BY created_at DESC
           LIMIT ?`
                )
                .bind(tenantId, Math.max(1, Math.min(Number(limit || 100), 200)))
                .all();
            return result?.results || [];
        }
        const result = await db
            .prepare('SELECT * FROM dlq_events ORDER BY created_at DESC LIMIT ?')
            .bind(Math.max(1, Math.min(Number(limit || 100), 200)))
            .all();
        return result?.results || [];
    } catch (err) {
        if (!_isMissingTableError(err)) {
            log.warn('[TelemetryStore] DLQ list failed:', err.message);
        }
        return [];
    }
}

export async function replayTelemetryDlqEvents(env, { limit = 50, dryRun = false } = {}) {
    if (!env?.MARKETING?.fetch) {
        return { replayed: 0, failed: 0, scanned: 0, skipped: 0, reason: 'missing_marketing_binding' };
    }

    const db = _db(env);
    if (!db?.prepare) {
        return { replayed: 0, failed: 0, scanned: 0, skipped: 0, reason: 'missing_d1_binding' };
    }

    let rows = [];
    try {
        const result = await db
            .prepare(
                `SELECT * FROM dlq_events
         WHERE replay_status = 'pending' AND replayable = 1
         ORDER BY created_at ASC
         LIMIT ?`
            )
            .bind(Math.max(1, Math.min(Number(limit || 50), 200)))
            .all();
        rows = result?.results || [];
    } catch (err) {
        if (!_isMissingTableError(err)) {
            log.warn('[TelemetryStore] D1 DLQ replay list failed:', err.message);
        }
        return { replayed: 0, failed: 0, scanned: 0, skipped: 0, reason: err.message };
    }

    let replayed = 0;
    let failed = 0;
    let skipped = 0;
    for (const row of rows) {
        if (dryRun) {
            skipped++;
            continue;
        }
        try {
            const payload = JSON.parse(row.payload_json || '{}');
            const envelope = payload?.event ? payload : payload?.envelope || payload;
            const response = await env.MARKETING.fetch(
                new Request('https://internal/events', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
                        'cf-worker': 'visibility-analytics',
                    },
                    body: JSON.stringify(envelope),
                })
            );
            if (response.ok) {
                replayed++;
                await db.prepare(
                    `UPDATE dlq_events
           SET replay_status = 'replayed', last_attempt_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
               updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
           WHERE id = ?`
                ).bind(row.id).run();
            } else {
                failed++;
                await db.prepare(
                    `UPDATE dlq_events
           SET replay_status = 'failed', retry_count = retry_count + 1,
               last_attempt_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
               updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
           WHERE id = ?`
                ).bind(row.id).run();
            }
        } catch (err) {
            failed++;
            await db.prepare(
                `UPDATE dlq_events
         SET replay_status = 'failed', retry_count = retry_count + 1, error_message = ?,
             last_attempt_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
             updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?`
            ).bind(err.message, row.id).run().catch(() => { });
        }
    }

    return { replayed, failed, scanned: rows.length, skipped };
}

export async function ingestQueuedTelemetryMessage(env, message) {
    const payload = message?.body || message;
    const normalized = normalizeCoreEventInput(payload, {
        allowGeneratedIds: false,
        allowLegacySchemaVersion: true,
        ingestionTimestamp: new Date().toISOString(),
    });
    if (!normalized.ok) {
        await recordDlqEvent(env, {
            rawEvent: payload,
            tenantId: payload?.tenant_id || payload?.tenantId || 'unknown',
            eventType: payload?.event_type || payload?.event || 'unknown',
            sourceWorker: payload?.source_worker || 'unknown',
            dropReason: 'schema_violation',
            errorMessage: normalized.errors.join('; '),
            replayable: false,
        });
        return { ok: false, errors: normalized.errors };
    }

    const tenantCheck = await validateTelemetryTenant(env, normalized.normalized.tenant_id);
    if (!tenantCheck.ok) {
        await recordDlqEvent(env, {
            rawEvent: payload,
            coreEvent: normalized.normalized,
            dropReason: tenantCheck.reason,
            errorMessage: tenantCheck.reason,
            replayable: false,
        });
        return { ok: false, errors: [tenantCheck.reason] };
    }

    await archiveTelemetryEvent(env, normalized.normalized, payload);
    await mirrorTelemetryEventToR2(env, normalized.normalized, payload);
    return { ok: true, eventId: normalized.normalized.event_id };
}

export async function publishTelemetryToQueue(env, coreEvent, envelope = null) {
    const queue = env?.TELEMETRY_EVENTS;
    if (!queue?.send) {
        return { ok: false, skipped: true, reason: 'queue_not_configured' };
    }
    try {
        await queue.send({ ...coreEvent, envelope });
        return { ok: true };
    } catch (err) {
        log.warn('[TelemetryStore] Queue publish failed:', err.message);
        return { ok: false, reason: err.message };
    }
}