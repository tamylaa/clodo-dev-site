-- T3-01: Central automation policy engine
-- Stores tenant policy configuration and execution decisions.

CREATE TABLE IF NOT EXISTS automation_policies (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  quiet_hours_start INTEGER,
  quiet_hours_end INTEGER,
  cooldown_minutes INTEGER NOT NULL DEFAULT 0,
  max_actions_per_day INTEGER,
  manual_pause_until INTEGER,
  manual_pause_reason TEXT,
  created_by TEXT,
  updated_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (enabled IN (0, 1)),
  CHECK (quiet_hours_start IS NULL OR (quiet_hours_start >= 0 AND quiet_hours_start <= 23)),
  CHECK (quiet_hours_end IS NULL OR (quiet_hours_end >= 0 AND quiet_hours_end <= 23)),
  CHECK ((quiet_hours_start IS NULL AND quiet_hours_end IS NULL) OR (quiet_hours_start IS NOT NULL AND quiet_hours_end IS NOT NULL)),
  CHECK (cooldown_minutes >= 0),
  CHECK (max_actions_per_day IS NULL OR max_actions_per_day > 0),
  CHECK (manual_pause_until IS NULL OR manual_pause_until > 0)
);

CREATE INDEX IF NOT EXISTS idx_automation_policies_site
  ON automation_policies(site_id);

CREATE TABLE IF NOT EXISTS policy_decisions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  policy_id TEXT,
  workflow TEXT NOT NULL,
  action_type TEXT NOT NULL,
  allowed INTEGER NOT NULL,
  reason TEXT NOT NULL,
  details_json TEXT,
  decision_date TEXT NOT NULL,
  decided_at INTEGER NOT NULL,
  CHECK (allowed IN (0, 1)),
  FOREIGN KEY (policy_id) REFERENCES automation_policies(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_policy_decisions_site_ts
  ON policy_decisions(site_id, decided_at DESC);

CREATE INDEX IF NOT EXISTS idx_policy_decisions_lookup
  ON policy_decisions(site_id, workflow, action_type, decision_date, allowed);
