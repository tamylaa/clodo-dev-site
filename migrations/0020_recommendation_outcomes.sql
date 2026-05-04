-- Migration 0020: recommendation_outcomes
-- Tracks the before/after impact of acted-upon recommendations,
-- enabling the verification loop (Phase F of agent-native roadmap).

CREATE TABLE IF NOT EXISTS recommendation_outcomes (
  id              TEXT     PRIMARY KEY,
  site_id         TEXT     NOT NULL,
  rec_type        TEXT     NOT NULL,
  rec_key         TEXT     NOT NULL,
  acted_at        INTEGER,
  acted_by        TEXT,
  baseline_snapshot TEXT,
  followup_snapshot TEXT,
  followup_at     INTEGER,
  delta_impressions REAL,
  delta_clicks    REAL,
  delta_position  REAL,
  outcome_label   TEXT,
  created_at      INTEGER  DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_rec_outcomes_site
  ON recommendation_outcomes (site_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rec_outcomes_type
  ON recommendation_outcomes (site_id, rec_type, outcome_label);
