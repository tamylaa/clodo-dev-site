CREATE TABLE IF NOT EXISTS governance_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  mode TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  effective_from TEXT,
  effective_to TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS authority_graph (
  id TEXT PRIMARY KEY,
  master_tenant_id TEXT NOT NULL,
  subtenant_id TEXT NOT NULL,
  relationship_type TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(master_tenant_id, subtenant_id)
);

CREATE TABLE IF NOT EXISTS governance_decisions (
  decision_id TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  action_type TEXT NOT NULL,
  actor_tenant_id TEXT,
  target_tenant_id TEXT,
  authority_mode TEXT,
  policy_version TEXT,
  consent_mode TEXT,
  allowed INTEGER NOT NULL,
  enforcement TEXT NOT NULL,
  reason TEXT,
  validation_errors_json TEXT,
  input_hash TEXT,
  signature_kid TEXT,
  token_jti TEXT,
  source_worker TEXT,
  request_id TEXT
);

CREATE TABLE IF NOT EXISTS policy_audit_log (
  id TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  actor TEXT,
  operation TEXT NOT NULL,
  tenant_id TEXT,
  resource_type TEXT,
  resource_id TEXT,
  before_json TEXT,
  after_json TEXT,
  request_id TEXT
);

CREATE TABLE IF NOT EXISTS replay_jobs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  created_by TEXT,
  filter_json TEXT,
  status TEXT NOT NULL,
  output_json TEXT,
  completed_at TEXT
);
