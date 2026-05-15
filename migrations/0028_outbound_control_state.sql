-- Migration 0028: tenant-scoped non-queue control semantics state
--
-- Stores durable semantic meaning for human controls when queue_id is not provided.

CREATE TABLE IF NOT EXISTS outbound_control_state (
  site_id                 TEXT PRIMARY KEY,
  context_text            TEXT,
  context_updated_at      TEXT,
  context_updated_by      TEXT,

  edited_subject          TEXT,
  edited_delay_hours      INTEGER,
  edited_notes            TEXT,
  edited_at               TEXT,
  edited_by               TEXT,

  override_count          INTEGER NOT NULL DEFAULT 0,
  last_override_reason    TEXT,
  last_override_by        TEXT,
  last_override_at        TEXT,

  escalation_count        INTEGER NOT NULL DEFAULT 0,
  last_escalation_reason  TEXT,
  last_escalated_by       TEXT,
  last_escalated_at       TEXT,

  irrelevant_count        INTEGER NOT NULL DEFAULT 0,
  last_irrelevant_reason  TEXT,
  last_irrelevant_by      TEXT,
  last_irrelevant_at      TEXT,

  updated_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_outbound_control_state_updated_at
  ON outbound_control_state(updated_at DESC);
