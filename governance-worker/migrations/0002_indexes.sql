CREATE INDEX IF NOT EXISTS idx_governance_decisions_ts ON governance_decisions (ts DESC);
CREATE INDEX IF NOT EXISTS idx_governance_decisions_actor ON governance_decisions (actor_tenant_id);
CREATE INDEX IF NOT EXISTS idx_governance_decisions_target ON governance_decisions (target_tenant_id);
CREATE INDEX IF NOT EXISTS idx_governance_decisions_action ON governance_decisions (action_type);
CREATE INDEX IF NOT EXISTS idx_governance_decisions_enforcement ON governance_decisions (enforcement);

CREATE INDEX IF NOT EXISTS idx_governance_policies_tenant_scope_active ON governance_policies (tenant_id, scope, active);

CREATE INDEX IF NOT EXISTS idx_authority_graph_master ON authority_graph (master_tenant_id);
CREATE INDEX IF NOT EXISTS idx_authority_graph_subtenant ON authority_graph (subtenant_id);
