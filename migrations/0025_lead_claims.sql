-- Migration 0025: Lead claims — tenant earmarks on the global prospect pool
--
-- Architecture: lead_sources is the shared global pool (site_id = NULL always).
-- Tenants never own pool records — they earmark them via lead_claims.
-- This gives each tenant a scoped view of the pipeline without data duplication.
--
-- Lifecycle:
--   reserved  → prospect earmarked by tenant, not yet sent
--   sent      → outbound email dispatched to this prospect by this tenant
--   engaged   → prospect opened/clicked (tracking callback received)
--   converted → prospect became a customer
--   rejected  → tenant dismissed this prospect (or suppressed after bounce)
--
-- The outbound_approval_queue (migration 0024) remains a pre-earmark staging
-- area: when require_approval=1, a claim is only created after tenant approves.
-- When require_approval=0, claims are created directly by the backfill sweep.
--
-- Related:
--   src/outbound/outbound-funnel-query.mjs  (funnel counts via this table)
--   src/workers/scheduled-handler.mjs       (_sweepQualifiedUnemitted)
--   src/outbound/outbound-tracking.mjs      (updates claim status on events)

CREATE TABLE IF NOT EXISTS lead_claims (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id     INTEGER NOT NULL,             -- FK → lead_sources.id
  site_id         TEXT    NOT NULL,             -- owning tenant
  status          TEXT    NOT NULL DEFAULT 'reserved'
                          CHECK (status IN ('reserved', 'sent', 'engaged', 'converted', 'rejected')),
  claimed_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  sent_at         TEXT,                         -- set when outbound email dispatched
  engaged_at      TEXT,                         -- set on first open/click event
  converted_at    TEXT,                         -- set on conversion event
  rejected_at     TEXT,                         -- set on rejection
  rejected_reason TEXT,                         -- 'bounced' | 'unsubscribed' | 'tenant_dismissed' | 'low_score'
  emitted_at      TEXT,                         -- set when OUTBOUND_PROSPECT_ENRICHED fired for this tenant
  cadence_day     INTEGER,                      -- which daily pull batch this came from (global_pool mode)
  UNIQUE(prospect_id, site_id)                  -- one claim per tenant per prospect
);

-- Primary tenant funnel query: all claims for a site
CREATE INDEX IF NOT EXISTS idx_lead_claims_site_status
  ON lead_claims(site_id, status);

-- Sweep query: find reserved claims not yet emitted
CREATE INDEX IF NOT EXISTS idx_lead_claims_site_emitted
  ON lead_claims(site_id, emitted_at, status);

-- Competition signal: count claimants per prospect
CREATE INDEX IF NOT EXISTS idx_lead_claims_prospect
  ON lead_claims(prospect_id);
