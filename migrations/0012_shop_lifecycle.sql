-- T3-05: Shop lifecycle state machine for uninstall/reinstall/purge policy.

CREATE TABLE IF NOT EXISTS shop_lifecycle (
  shop_id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'active',
  uninstalled_at INTEGER,
  purge_scheduled_at INTEGER,
  purged_at INTEGER,
  reinstalled_at INTEGER,
  gdpr_received_at INTEGER,
  metadata TEXT,
  CHECK (state IN ('active', 'uninstalled', 'pending_purge', 'purged', 'reinstalled'))
);

CREATE INDEX IF NOT EXISTS idx_shop_lifecycle_state_purge
  ON shop_lifecycle(state, purge_scheduled_at);

CREATE INDEX IF NOT EXISTS idx_shop_lifecycle_gdpr
  ON shop_lifecycle(gdpr_received_at);