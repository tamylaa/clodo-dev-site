-- Migration 0019: Add site_id column for tenant isolation
--
-- Tables audit_leads, lead_sources, and agent_api_keys were created
-- without a tenant‑scoping column. This migration adds site_id TEXT
-- to each table so queries can be filtered per tenant (site).
--
-- Existing rows get site_id = NULL; queries that previously ran
-- cross‑tenant will now include  AND site_id = ?  clauses.

-- ── audit_leads ──────────────────────────────────────────────────────────

ALTER TABLE audit_leads ADD COLUMN site_id TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_leads_site_id
  ON audit_leads(site_id);

CREATE INDEX IF NOT EXISTS idx_audit_leads_site_status
  ON audit_leads(site_id, status, created_at);

-- ── lead_sources ─────────────────────────────────────────────────────────

ALTER TABLE lead_sources ADD COLUMN site_id TEXT;

CREATE INDEX IF NOT EXISTS idx_lead_sources_site_id
  ON lead_sources(site_id);

CREATE INDEX IF NOT EXISTS idx_lead_sources_site_status
  ON lead_sources(site_id, status, created_at);

-- ── agent_api_keys ───────────────────────────────────────────────────────

ALTER TABLE agent_api_keys ADD COLUMN site_id TEXT;

CREATE INDEX IF NOT EXISTS idx_agent_keys_site_id
  ON agent_api_keys(site_id);
