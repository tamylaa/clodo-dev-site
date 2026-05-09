-- Migration 0022: governance_decisions
-- Persistent, queryable audit log for authority contract decisions.
-- Complements the KV daily-bucket log (ephemeral, 8-day TTL) with durable D1 storage
-- for long-term operator forensics, compliance reporting, and governance SLO tracking.
-- Run with: wrangler d1 execute visibility-analytics-db --file=migrations/0022_governance_decisions.sql --remote

CREATE TABLE IF NOT EXISTS governance_decisions (
  id              TEXT    PRIMARY KEY,          -- decisionId (UUID from authority contract)
  ts              TEXT    NOT NULL,             -- ISO-8601 timestamp of decision
  source          TEXT    NOT NULL,             -- call site: backfill_sweep | enrichment_emit | tracking_ingress | unknown
  allowed         INTEGER NOT NULL,             -- 1 = allowed, 0 = blocked
  enforcement     TEXT    NOT NULL,             -- passed | observed_violation | blocked | bypassed
  mode            TEXT    NOT NULL,             -- off | observe | enforce
  reason          TEXT,                         -- populated when enforcement != passed
  actor_tenant_id TEXT,                         -- actorTenantId from authority contract
  target_tenant_id TEXT,                        -- targetTenantId from authority contract
  authority_mode  TEXT,                         -- authorityMode from authority contract
  policy_version  TEXT,                         -- policyVersion from authority contract
  consent_mode    TEXT,                         -- consentMode from authority contract
  errors          TEXT,                         -- JSON array of validation error codes
  created_at      INTEGER DEFAULT (unixepoch() * 1000)
);

-- Fast lookup by source + enforcement for SLO dashboards
CREATE INDEX IF NOT EXISTS idx_gov_decisions_source_enforcement
  ON governance_decisions(source, enforcement);

-- Fast lookup by tenant for audit forensics
CREATE INDEX IF NOT EXISTS idx_gov_decisions_actor_tenant
  ON governance_decisions(actor_tenant_id);

-- Fast chronological scan for recent decisions
CREATE INDEX IF NOT EXISTS idx_gov_decisions_ts
  ON governance_decisions(ts DESC);

-- Fast lookup by enforcement outcome for violation triage
CREATE INDEX IF NOT EXISTS idx_gov_decisions_enforcement
  ON governance_decisions(enforcement, ts DESC);
