-- Migration 0026: Durable semantic log for loop control actions
--
-- Captures tenant-scoped human steering actions from cockpit loop controls
-- so controls have durable backend meaning beyond navigation telemetry.

CREATE TABLE IF NOT EXISTS outbound_control_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id       TEXT    NOT NULL,
  control       TEXT    NOT NULL,
  status        TEXT    NOT NULL DEFAULT 'triggered',
  detail        TEXT,
  context_text  TEXT,
  queue_id      INTEGER,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_outbound_control_events_site_created
  ON outbound_control_events(site_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_outbound_control_events_site_control
  ON outbound_control_events(site_id, control, created_at DESC);
