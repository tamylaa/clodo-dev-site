-- Migration 0021: site_snapshots
-- Stores periodic distilled site-health snapshots for trend analysis and agent context history.
-- Each row captures a day-bucket snapshot per site (idempotent on (site_id, day_bucket)).

CREATE TABLE IF NOT EXISTS site_snapshots (
  id              TEXT    PRIMARY KEY,
  site_id         TEXT    NOT NULL,
  snapshot_at     INTEGER NOT NULL,
  day_bucket      TEXT    NOT NULL,
  schema_version  INTEGER NOT NULL DEFAULT 1,
  summary         TEXT    NOT NULL,
  top_issues      TEXT,
  quick_wins      TEXT,
  health_score    REAL,
  impressions_28d REAL,
  clicks_28d      REAL,
  top_3_count     INTEGER,
  top_10_count    INTEGER,
  created_at      INTEGER DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_snapshots_site_day
  ON site_snapshots(site_id, day_bucket);

CREATE INDEX IF NOT EXISTS idx_snapshots_site_time
  ON site_snapshots(site_id, snapshot_at DESC);
