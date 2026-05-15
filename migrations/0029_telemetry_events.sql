-- Migration 0029: CoreEvent telemetry archive, retry audit, and durable DLQ
--
-- These tables make cross-worker visibility telemetry queryable by tenant while
-- preserving the existing KV event journal for replay compatibility.

CREATE TABLE IF NOT EXISTS telemetry_tenants (
  tenant_id  TEXT    NOT NULL PRIMARY KEY,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS events (
  event_id            TEXT    NOT NULL PRIMARY KEY,
  correlation_id      TEXT    NOT NULL,
  tenant_id           TEXT    NOT NULL,
  source_worker       TEXT    NOT NULL CHECK (source_worker IN ('visibility-marketing', 'skrip', 'matrikz', 'visibility-analytics')),
  timestamp           TEXT    NOT NULL,
  ingestion_timestamp TEXT    NOT NULL,
  latency_ms          INTEGER NOT NULL DEFAULT 0,
  event_type          TEXT    NOT NULL,
  channel             TEXT    NOT NULL CHECK (channel IN ('email', 'push', 'whatsapp', 'web', 'system', 'unknown')),
  schema_version      TEXT    NOT NULL DEFAULT 'v1',
  decision_id         TEXT,
  action_id           TEXT,
  message_id          TEXT,
  outcome_id          TEXT,
  payload_json        TEXT    NOT NULL DEFAULT '{}',
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_events_tenant_time
  ON events(tenant_id, ingestion_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_events_tenant_type_time
  ON events(tenant_id, event_type, ingestion_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_events_tenant_channel_time
  ON events(tenant_id, channel, ingestion_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_events_source_time
  ON events(source_worker, ingestion_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_events_correlation
  ON events(tenant_id, correlation_id, ingestion_timestamp DESC);

CREATE TABLE IF NOT EXISTS dlq_events (
  id                  TEXT    NOT NULL PRIMARY KEY,
  event_id            TEXT,
  correlation_id      TEXT,
  tenant_id           TEXT    NOT NULL,
  source_worker       TEXT    NOT NULL,
  event_type          TEXT,
  channel             TEXT    NOT NULL DEFAULT 'unknown',
  schema_version      TEXT    NOT NULL DEFAULT 'v1',
  drop_reason         TEXT    NOT NULL,
  error_message       TEXT,
  retry_count         INTEGER NOT NULL DEFAULT 0,
  replay_status       TEXT    NOT NULL DEFAULT 'pending' CHECK (replay_status IN ('pending', 'replayed', 'failed', 'ignored')),
  replayable          INTEGER NOT NULL DEFAULT 1 CHECK (replayable IN (0, 1)),
  payload_json        TEXT    NOT NULL DEFAULT '{}',
  last_attempt_at     TEXT,
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_dlq_events_tenant_status_time
  ON dlq_events(tenant_id, replay_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dlq_events_reason_time
  ON dlq_events(drop_reason, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dlq_events_event
  ON dlq_events(event_id);

CREATE TABLE IF NOT EXISTS event_retries (
  id                  TEXT    NOT NULL PRIMARY KEY,
  event_id            TEXT    NOT NULL,
  correlation_id      TEXT,
  tenant_id           TEXT    NOT NULL,
  source_worker       TEXT    NOT NULL,
  event_type          TEXT    NOT NULL,
  target              TEXT    NOT NULL DEFAULT 'visibility-marketing',
  attempt             INTEGER NOT NULL,
  status              TEXT    NOT NULL CHECK (status IN ('scheduled', 'success', 'failed')),
  next_delay_ms       INTEGER,
  latency_ms          INTEGER,
  error_message       TEXT,
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_event_retries_event_time
  ON event_retries(event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_retries_tenant_time
  ON event_retries(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_retries_status_time
  ON event_retries(status, created_at DESC);