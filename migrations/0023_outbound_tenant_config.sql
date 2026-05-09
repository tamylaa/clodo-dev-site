-- Migration 0023: Outbound tenant configuration
--
-- Stores per-tenant outbound pipeline state. Kept intentionally minimal for V1:
-- status (inactive|active|paused) and discovery_mode (default|global_pool|custom).
--
-- V2 additions (not yet): pool_filter_prompt, pool_daily_cadence, pool_last_cursor.
-- V2 global pool additions tracked in: docs/outbound/OUTBOUND_UI_UX_SPEC.md § 3.

CREATE TABLE IF NOT EXISTS outbound_tenant_config (
  site_id        TEXT    NOT NULL PRIMARY KEY,
  status         TEXT    NOT NULL DEFAULT 'inactive'
                         CHECK (status IN ('inactive', 'active', 'paused')),
  discovery_mode TEXT    NOT NULL DEFAULT 'default'
                         CHECK (discovery_mode IN ('default', 'global_pool', 'custom')),
  activated_at   TEXT,   -- ISO-8601 timestamp of first activation
  updated_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_outbound_tenant_config_status
  ON outbound_tenant_config(status);
